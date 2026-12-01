"""Inspect the exported Forever catalog. Use --csv for the individual records."""
from __future__ import annotations

import argparse
import csv
import json
import sqlite3
from collections import Counter
from pathlib import Path

from reviewed_loot import contradicted_kill_link

DEFAULT_DATA = Path(__file__).resolve().parents[1] / "public" / "data" / "forever"


def mapped(point):
    return bool(point and point.get("zone") and all(
        isinstance(point.get(axis), (int, float)) and 0 <= point[axis] <= 100 for axis in ("x", "y")
    ))


def audit(directory, database):
    def load(name):
        return json.loads((directory / f"{name}.json").read_bytes())

    quests, items = load("quests"), load("items")
    mobs, objects = load("npcs"), load("objects")
    dungeons, repeatables, factions = load("dungeons"), load("repeatables"), load("factions")
    flights, maps, inns, reputation = load("flight"), load("maps"), load("inns"), load("mobReputation")
    contacts = load("dungeonContacts")
    quest_ids = {q["id"] for q in quests}
    faction_ids = {f["id"] for f in factions}
    station_ids = {s["id"] for s in flights["points"]}
    instance_quests = {qid for d in dungeons for qid in d["quests"]}
    reward_items = {reward["id"] for q in quests for reward in q["rewardItems"]}
    issues = []

    def record(issue, entity, identity, name, detail=""):
        issues.append((issue, entity, identity, name or "", detail))

    for q in quests:
        if q.get("routeRestriction"):
            record("known_activity_outside_route", "quest", q["id"], q["name"], q["routeRestriction"])
        for relation in ("preAll", "preAny"):
            for qid in q[relation]:
                if qid not in quest_ids:
                    record("prerequisite_outside_guide_catalog", "quest", q["id"], q["name"], f"{relation} {qid}")
        for requirement in q.get("unresolvedRequirements", []):
            record("unresolved_quest_requirement", "quest", q["id"], q["name"], requirement)
        for role in ("start", "end"):
            ref = q[role]
            if not ref or not (mapped(ref) or any(map(mapped, ref["locations"]))):
                record(f"no_mapped_{role}", "quest", q["id"], q["name"], ref["name"] if ref else "")
        for obj in q["objectives"]:
            target = obj["target"]
            detail = f"{obj['i']}: {obj['type']} {target or ''} {obj['name'] or obj['text'] or ''}".strip()
            item = items.get(str(target), {}) if obj["type"] == "item" else {}
            if obj["type"] == "item" and not item:
                record("missing_objective_item_record", "quest", q["id"], q["name"], detail)
            if obj["type"] == "item":
                mob_evidence = {}
                # A quest-specific transaction or conversion replaces global loot
                # candidates in the planner. Evaluate the same alternatives here.
                sources = [] if obj.get("itemAction") else item.get("sources", [])
                for s in sources:
                    if s["type"] == "npc" and any(map(mapped, s["locations"])):
                        mob_evidence[s["id"]] = bool(s["chance"] or s.get("observedLoot") or s.get("documentedLoot"))
                for pin in obj["locations"]:
                    if pin.get("source") == "npc" and mapped(pin):
                        npc = pin.get("sourceId")
                        mob_evidence[npc] = bool(mob_evidence.get(npc) or pin.get("chance") or pin.get("observedLoot") or pin.get("documentedLoot"))
                converts_sample = (q["id"] == 654 and target in (9438, 9440, 9441)) or (q["id"], target) == (1846, 7134)
                if converts_sample and any(map(mapped, obj["locations"])):
                    record("conversion_yield_unknown", "quest", q["id"], q["name"], detail)
                elif False in mob_evidence.values():
                    issue = "mixed_npc_drop_evidence" if any(mob_evidence.values()) else "unconfirmed_npc_sources_only"
                    record(issue, "quest", q["id"], q["name"], detail)
            if any(map(mapped, obj["locations"])):
                continue
            if obj.get("bagContainer") or obj.get("supplierQuest"):
                continue
            if not obj.get("itemAction") and any(any(map(mapped, s["locations"])) for s in item.get("sources", []) if s["type"] in ("npc", "vendor", "object")):
                continue
            context = []
            if item.get("crafted"):
                context.append("craftable")
            if target in reward_items and obj["type"] == "item":
                context.append("also a quest reward")
            if obj.get("assemblyParts"):
                context.append("assembled from components")
            if q["id"] in instance_quests:
                context.append("instance quest")
            if context:
                detail += " (" + ", ".join(context) + ")"
            record("no_mapped_objective_source", "quest", q["id"], q["name"], detail)

    for item in items.values():
        for s in item["sources"]:
            kind, identity = s["type"], str(s["id"])
            if kind == "item" and s["locations"]:
                record("container_item_has_world_pin", "item", item["id"], item["name"], identity)
            if kind not in ("npc", "object", "vendor"):
                continue
            catalog = objects if kind == "object" else mobs
            if identity not in catalog:
                record("missing_source_entity_record", "item", item["id"], item["name"], f"{kind} {identity}")
            if any(not mapped(p) for p in s["locations"]):
                record("invalid_item_source_position", "item", item["id"], item["name"], f"{kind} {identity}")

    for d in dungeons:
        for qid in d["quests"]:
            if qid not in quest_ids:
                record("missing_dungeon_quest", "dungeon", d["id"], d["name"], qid)
    for qid, roles in contacts["relations"].items():
        for role, keys in roles.items():
            for key in keys:
                if key not in contacts["entities"]:
                    record("missing_dungeon_contact", "quest", qid, "", f"{role} {key}")
    for trip in flights["links"]:
        if any(id_ not in station_ids for id_ in trip[:2]):
            record("missing_taxi_endpoint", "flight", trip[0], "", trip[1])
    for trip in flights["transports"]:
        if trip["from"] not in station_ids or trip["to"] not in station_ids:
            record("missing_transport_endpoint", "transport", trip["from"], trip["kind"], trip["to"])
    for inn in inns:
        if str(inn["id"]) not in mobs or not mapped(inn):
            record("unresolved_inn", "npc", inn["id"], inn["name"])
    for mob in reputation:
        if str(mob["creatureId"]) not in mobs:
            record("missing_reputation_mob", "npc", mob["creatureId"], mob["name"])
        for award in mob["awards"]:
            if award["faction"] not in faction_ids:
                record("unlisted_reputation_recipient", "npc", mob["creatureId"], mob["name"], award["faction"])
    for m in maps:
        if m["file"] and not (directory / "maps" / m["file"]).is_file():
            record("missing_map_image", "map", m["id"], m["name"], m["file"])

    if database:
        with sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True) as connection:
            for qid, name, area, status in connection.execute("""
                SELECT id, name, zone_or_sort, status FROM m_quest
                WHERE COALESCE(hidden,0)=0 AND COALESCE(status,'available') != 'removed'"""):
                if qid not in quest_ids:
                    record("upstream_quest_outside_guide_catalog", "quest", qid, name,
                           f"source area/sort {area}, status {status or 'unspecified'}")
            repeatable_ids = {r["id"] for r in repeatables}
            repeat_flag = {qid for qid, in connection.execute("SELECT id FROM m_quest WHERE special_flags & 1")}
            unmodeled = repeat_flag - repeatable_ids
            for q in quests:
                if q["id"] in unmodeled and any(r["amount"] > 0 for r in q["reputationRewards"]):
                    record("repeat_flag_without_farm_model", "quest", q["id"], q["name"])
            keys = {(it["id"], s["type"], s["id"]) for it in items.values() for s in it["sources"]}
            for iid, kind, sid, origin in connection.execute("SELECT item_id, from_type, from_id, sources FROM m_item_source"):
                item = items.get(str(iid))
                if item and (iid, kind, sid) not in keys:
                    reason = "reviewed_non_drop" if kind == "npc" and contradicted_kill_link(iid, sid) else "upstream_item_link_omitted"
                    record(reason, "item", iid, item["name"], f"{kind} {sid} ({origin})")
    counts = dict(quests=len(quests), objectives=sum(len(q["objectives"]) for q in quests),
                  item_objectives=sum(o["type"] == "item" for q in quests for o in q["objectives"]), items=len(items),
                  item_sources=sum(len(i["sources"]) for i in items.values()), npcs=len(mobs), objects=len(objects),
                  dungeons=len(dungeons), factions=len(factions), repeatables=len(repeatables), inns=len(inns),
                  mob_reputation=len(reputation), flight_links=len(flights["links"]),
                  transport_links=len(flights["transports"]), maps=len(maps))
    return counts, issues


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data", type=Path, default=DEFAULT_DATA)
    p.add_argument("--database", type=Path, help="optional upstream forever.sqlite for source-link comparison")
    p.add_argument("--csv", type=Path, help="write every finding with its quest or item ID")
    args = p.parse_args()
    counts, issues = audit(args.data, args.database)
    print(json.dumps({"coverage": counts, "findings": dict(sorted(Counter(i[0] for i in issues).items()))}, indent=2))
    if args.csv:
        with args.csv.open("w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(("finding", "entity", "id", "name", "detail"))
            writer.writerows(sorted(issues, key=lambda r: (r[0], r[1], int(r[2]), str(r[4]))))


if __name__ == "__main__":
    main()
