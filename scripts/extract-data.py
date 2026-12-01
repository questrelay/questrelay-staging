#!/usr/bin/env python3
"""Build Wayfarer's Forever dataset from Factoruide's quest database.

The database itself is not copied. We extract the quests, NPCs, objects, items,
zones, dungeons, maps and class requirements we need into compact JSON files that
both the browser app and the desktop app can read.

Usage:
    python scripts/extract-data.py [--source PATH] [--out PATH]

The source defaults to ../factoruide/data/forever.sqlite relative to this repo,
or FG_DATA_DIR/forever.sqlite.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import sqlite3
import statistics
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DEFAULT_SOURCE = Path(os.environ.get("FG_DATA_DIR", r"E:\git\extern\factoruide\data"))
DEFAULT_OUT = ROOT / "public" / "data" / "forever"

# Classic 1-60 XP required to reach the next level (index 1 = level 1).
XP_TABLE = [
    0, 400, 900, 1400, 2100, 2800, 3600, 4500, 5400, 6500,
    7600, 8800, 10100, 11400, 12900, 14400, 16000, 17700, 19400, 21300,
    23200, 25200, 27300, 29400, 31700, 34000, 36400, 38900, 41400, 44300,
    47400, 50800, 54500, 58600, 62800, 67100, 71600, 76100, 80800, 85700,
    90700, 95800, 101000, 106300, 111800, 117500, 123200, 129100, 135100, 141200,
    147500, 153900, 160400, 167100, 173900, 180800, 187900, 195000, 202300, 209800,
    0,
]

RACES = {
    1: ("Human", "Alliance", 12),
    2: ("Orc", "Horde", 14),
    3: ("Dwarf", "Alliance", 1),
    4: ("Night Elf", "Alliance", 141),
    5: ("Undead", "Horde", 85),
    6: ("Tauren", "Horde", 215),
    7: ("Gnome", "Alliance", 1),
    8: ("Troll", "Horde", 14),
}

CLASSES = {
    1: ("Warrior", "#C79C6E"),
    2: ("Paladin", "#F58CBA"),
    3: ("Hunter", "#ABD473"),
    4: ("Rogue", "#FFF569"),
    5: ("Priest", "#FFFFFF"),
    7: ("Shaman", "#0070DE"),
    8: ("Mage", "#69CCF0"),
    9: ("Warlock", "#9482C9"),
    11: ("Druid", "#FF7D0A"),
}

PROFESSIONS = {
    171: "Alchemy",
    164: "Blacksmithing",
    333: "Enchanting",
    202: "Engineering",
    182: "Herbalism",
    773: "Inscription",
    755: "Jewelcrafting",
    165: "Leatherworking",
    186: "Mining",
    393: "Skinning",
    197: "Tailoring",
    185: "Cooking",
    356: "Fishing",
    129: "First Aid",
}

# Areas used for the starting zones above, and a few well-known cities.
CITY_ZONES = {1519, 1537, 1657, 1637, 1638, 1497}

# Battlegrounds and PvP instances are not leveling dungeons.
BATTLEGROUND_AREAS = {2597, 3277, 3358}

# Quest flags that make a quest unsuitable for a normal leveling route.
# 0x40 (64) is often a "raid" flag; hidden quests are filtered by `hidden`.
SKIP_FLAGS = 0


def open_db(path: Path) -> sqlite3.Connection:
    if not path.is_file():
        sys.exit(f"Quest database not found: {path}")
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    return con


def rows(con: sqlite3.Connection, sql: str, args: tuple = ()) -> list[sqlite3.Row]:
    return list(con.execute(sql, args))


def median(values: list[float]) -> float:
    if not values:
        return 50.0
    return float(statistics.median(values))


def load_maps(con: sqlite3.Connection, maps_dir: Path) -> list[dict]:
    meta = dict(rows(con, "SELECT key, value FROM app_meta"))
    raw = json.loads(meta.get("map_index", "[]"))
    files = {p.name for p in maps_dir.glob("*.webp")} if maps_dir.is_dir() else set()
    maps = []
    for entry in raw:
        file = entry.get("file")
        if not file or (files and file not in files):
            continue
        bounds = entry.get("bounds")
        if not bounds:
            continue
        maps.append(
            {
                "id": entry.get("id"),
                "name": entry.get("name"),
                "file": file,
                "kind": entry.get("kind"),
                "parent": entry.get("parent") or 0,
                "area": entry.get("area"),
                "width": entry.get("width", 1002),
                "height": entry.get("height", 668),
                "bounds": {
                    "map": bounds.get("map", 0),
                    "minX": bounds.get("min_x"),
                    "maxX": bounds.get("max_x"),
                    "minY": bounds.get("min_y"),
                    "maxY": bounds.get("max_y"),
                },
                "shape": entry.get("shape"),
                "highlight": entry.get("highlight"),
            }
        )
    return maps


def load_spawns(con: sqlite3.Connection) -> tuple[dict, dict]:
    """Return representative {entity_type: {id: [locations]}} and zone centers."""
    spawn_rows = rows(con, "SELECT entity_type, entity_id, zone_id, x, y FROM m_spawn")
    grouped: dict[tuple[str, int], dict[int, list[tuple[float, float]]]] = defaultdict(lambda: defaultdict(list))
    zone_points: dict[int, list[tuple[float, float]]] = defaultdict(list)
    for r in spawn_rows:
        z = r["zone_id"]
        if z is None or r["x"] is None or r["y"] is None:
            continue
        x, y = float(r["x"]), float(r["y"])
        if not (0 <= x <= 100 and 0 <= y <= 100):
            continue
        grouped[(r["entity_type"], r["entity_id"])][int(z)].append((x, y))
        zone_points[int(z)].append((x, y))

    def locations(key: tuple[str, int]) -> list[dict]:
        by_zone = grouped.get(key, {})
        out = []
        for z, pts in sorted(by_zone.items(), key=lambda kv: -len(kv[1])):
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            out.append({"zone": z, "x": round(median(xs), 2), "y": round(median(ys), 2), "count": len(pts)})
        return out

    entities = {key: locations(key) for key in grouped}
    centers = {}
    for z, pts in zone_points.items():
        centers[z] = {
            "x": round(median([p[0] for p in pts]), 2),
            "y": round(median([p[1] for p in pts]), 2),
            "count": len(pts),
        }
    return entities, centers


def loc(locations: list[dict], prefer_zone: int | None = None) -> dict | None:
    if not locations:
        return None
    if prefer_zone is not None:
        for entry in locations:
            if entry["zone"] == prefer_zone:
                return entry
    return locations[0]


def make_ref(kind: str, entity_id: int, names: dict, spawns: dict, prefer_zone: int | None = None) -> dict:
    key = (kind, entity_id)
    locations = spawns.get(key, [])
    chosen = loc(locations, prefer_zone)
    return {
        "type": kind,
        "id": entity_id,
        "name": names.get(entity_id, f"{kind} {entity_id}"),
        "zone": chosen["zone"] if chosen else None,
        "area": chosen.get("area") if chosen else None,
        "x": chosen["x"] if chosen else None,
        "y": chosen["y"] if chosen else None,
        "locations": locations[:8],
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()

    db_path = args.source / "forever.sqlite"
    maps_dir = args.source / "maps" / "forever"
    out: Path = args.out
    out.mkdir(parents=True, exist_ok=True)
    (out / "maps").mkdir(parents=True, exist_ok=True)

    con = open_db(db_path)
    maps = load_maps(con, maps_dir)
    map_by_area = {m["area"]: m for m in maps if m["area"] and m["kind"] == 3}
    continent_maps = {m["id"]: m for m in maps if m["kind"] == 2}
    world_map = next((m for m in maps if m["kind"] == 1), None)

    zone_rows = rows(
        con,
        'SELECT "ID", "AreaName_lang", "ZoneName", "ContinentID", "ParentAreaID", "ExplorationLevel" '
        'FROM client_areatable',
    )
    zones_raw = {r["ID"]: dict(r) for r in zone_rows}
    parent_of = {r["ID"]: int(r["ParentAreaID"] or 0) for r in zone_rows}

    def map_zone(area: int | None) -> int | None:
        """Walk up from a sub-zone (Northshire) to the zone that has a map (Elwynn)."""
        seen = set()
        z = area
        while z and z not in seen:
            seen.add(z)
            if z in map_by_area:
                return z
            z = parent_of.get(z, 0)
        return area if area in zones_raw else None

    spawns, zone_centers = load_spawns(con)
    # Normalize every spawn location to the zone whose map we can draw.
    normalized_centers: dict[int, list[tuple[float, float]]] = defaultdict(list)
    for locs in spawns.values():
        for entry in locs:
            entry["area"] = entry["zone"]
            entry["zone"] = map_zone(entry["zone"]) or 0
            if entry["zone"]:
                normalized_centers[entry["zone"]].append((entry["x"], entry["y"]))
    if normalized_centers:
        zone_centers = {
            z: {"x": round(median([p[0] for p in pts]), 2), "y": round(median([p[1] for p in pts]), 2), "count": len(pts)}
            for z, pts in normalized_centers.items()
        }

    faction_names = {
        int(r["ID"]): str(r["Name_lang"])
        for r in rows(con, 'SELECT "ID","Name_lang" FROM client_faction')
        if r["Name_lang"]
    }

    # Which playable races can ever gain reputation with a faction. The client stores
    # four reputation groups per faction, each with a 64-bit race mask plus the base and
    # maximum standing for those races. A race whose maximum equals its base (the enemy
    # capitals sit at -42000/-42000) can never move, so it is not worth offering.
    def faction_race_mask(row: dict) -> int:
        def u32(value: int) -> int:
            return int(value) & 0xFFFFFFFF

        groups = []
        for group in range(4):
            mask = u32(row[f"ReputationRaceMasks{group}_0"]) | (u32(row[f"ReputationRaceMasks{group}_1"]) << 32)
            groups.append((mask, int(row[f"ReputationBase_{group}"]), int(row[f"ReputationMax_{group}"])))
        mask = 0
        for race in range(1, 9):
            bit = 1 << (race - 1)
            found = next(((base, top) for group_mask, base, top in groups if group_mask & bit), None)
            if found is None or found[1] > found[0]:
                mask |= bit
        return mask

    faction_rows = rows(con, "SELECT * FROM client_faction")
    faction_races = {int(r["ID"]): faction_race_mask(dict(r)) for r in faction_rows}
    reputation_bases = {
        int(r["ID"]): [
            {"races": int(r[f"ReputationRaceMasks{k}_0"]) & 0xff,
             "classes": int(r[f"ReputationClassMask_{k}"]), "points": int(r[f"ReputationBase_{k}"])}
            for k in range(4) if int(r[f"ReputationRaceMasks{k}_0"]) & 0xff
        ] for r in faction_rows if r["ReputationIndex"] >= 0
    }
    faction_parents = {
        int(r["ID"]): int(r["ParentFactionID"] or 0)
        for r in rows(con, 'SELECT "ID","ParentFactionID" FROM client_faction')
    }

    npc_rows = rows(con, "SELECT id, name, subname, min_level, max_level, rank, zone_id, faction_id, friendly_to, npc_flags FROM m_npc")
    npcs = {r["id"]: dict(r) for r in npc_rows}
    npc_names = {r["id"]: r["name"] for r in npc_rows}

    object_rows = rows(con, "SELECT id, name, zone_id FROM m_object")
    objects = {r["id"]: dict(r) for r in object_rows}
    object_names = {r["id"]: r["name"] for r in object_rows}

    item_rows = rows(con, "SELECT id, name, item_level, required_level, class, subclass FROM m_item")
    items = {r["id"]: dict(r) for r in item_rows}
    item_names = {r["id"]: r["name"] for r in item_rows}
    # Profession create-item spells usually carry the crafted item's exact name.
    # That is the only craftability signal in the client-derived data.
    craft_names = {
        str(r["Name_lang"]).strip().lower()
        for r in rows(con, 'SELECT "Name_lang" FROM client_spellname')
        if r["Name_lang"]
    }

    quest_rewards: dict[int, list[dict]] = defaultdict(list)
    for r in rows(con, "SELECT quest_id, item_id, count, choice FROM m_quest_reward"):
        quest_rewards[int(r["quest_id"])].append(
            {"id": int(r["item_id"]), "count": int(r["count"] or 1), "choice": bool(r["choice"])}
        )

    item_sources_raw = rows(con, "SELECT item_id, from_type, from_id, chance FROM m_item_source")
    item_sources: dict[int, list[dict]] = defaultdict(list)
    for r in item_sources_raw:
        item_sources[r["item_id"]].append(
            {"type": r["from_type"], "id": r["from_id"], "chance": float(r["chance"] or 0)}
        )

    quest_rows = rows(
        con,
        "SELECT * FROM m_quest WHERE COALESCE(hidden, 0) = 0 AND COALESCE(status, 'available') != 'removed'",
    )
    quest_ids = {r["id"] for r in quest_rows}

    # XP fallback: the game's quest XP table at "same level" difficulty.
    questxp = {
        r["ID"]: [r[f"Difficulty_{i}"] for i in range(10)]
        for r in rows(con, "SELECT * FROM client_questxp")
    }

    links: dict[int, dict[str, list[int]]] = defaultdict(lambda: defaultdict(list))
    for r in rows(con, "SELECT quest_id, kind, other_id FROM m_quest_link"):
        if r["quest_id"] in quest_ids and r["other_id"] is not None:
            links[r["quest_id"]][r["kind"]].append(int(r["other_id"]))

    relations: dict[int, dict[str, list[tuple[str, int]]]] = defaultdict(lambda: defaultdict(list))
    for r in rows(con, "SELECT quest_id, role, entity_type, entity_id FROM m_quest_relation"):
        if r["quest_id"] in quest_ids:
            relations[r["quest_id"]][r["role"]].append((r["entity_type"], int(r["entity_id"])))

    objectives: dict[int, list[dict]] = defaultdict(list)
    for r in rows(
        con,
        "SELECT quest_id, idx, type, target_id, amount, text, extra FROM m_quest_objective ORDER BY quest_id, idx",
    ):
        if r["quest_id"] in quest_ids:
            objectives[r["quest_id"]].append(dict(r))

    triggers = {
        r["ID"]: (float(r["Pos_0"]), float(r["Pos_1"]), r["ContinentID"])
        for r in rows(con, 'SELECT "ID","Pos_0","Pos_1","ContinentID" FROM client_areatrigger')
    }

    class_req_quests: dict[int, list[dict]] = defaultdict(list)
    for r in rows(con, "SELECT requirement_id, quest_id FROM m_class_requirement_quest"):
        class_req_quests[r["quest_id"]].append({"requirement": r["requirement_id"]})

    req_rows = {r["id"]: dict(r) for r in rows(con, "SELECT * FROM m_class_requirement")}
    for qid, entries in class_req_quests.items():
        for e in entries:
            req = req_rows.get(e["requirement"])
            if req:
                e["name"] = req["name"]
                e["classId"] = req["class_id"]
                e["minLevel"] = req["min_level"]
                e["spellId"] = req["spell_id"]

    # Quests that live inside a dungeon, for dungeon guides and level ranges.
    dungeon_rows = rows(con, """
        SELECT d.*, cm.MapName_lang AS client_name
        FROM dungeon d
        LEFT JOIN dungeon_map dm ON dm.area = d.area
        LEFT JOIN client_areatable a ON a.ID = d.area
        LEFT JOIN client_map cm ON cm.ID = COALESCE(dm.map, a.ContinentID)
            AND cm.InstanceType IN (1, 2)
    """)
    dungeon_areas: dict[int, set[int]] = {}
    dungeon_entrance_by_area: dict[int, int | None] = {}
    for r in dungeon_rows:
        areas = {int(r["area"])}
        try:
            alt = json.loads(r["alt_areas"]) if r["alt_areas"] and r["alt_areas"] != "null" else []
            areas.update(int(a) for a in alt)
        except (TypeError, ValueError):
            pass
        dungeon_areas[int(r["area"])] = areas
        entrance_zone = int(r["entrance_zone"]) if r["entrance_zone"] is not None else None
        for area in areas:
            dungeon_entrance_by_area[area] = entrance_zone

    def item_locations(item_id: int, prefer_zone: int | None) -> list[dict]:
        found = []
        for src in sorted(item_sources.get(item_id, []), key=lambda s: -s["chance"]):
            kind = src["type"]
            if kind == "npc":
                locs = spawns.get(("npc", src["id"]), [])
            elif kind == "object":
                locs = spawns.get(("object", src["id"]), [])
            elif kind == "vendor":
                locs = spawns.get(("npc", src["id"]), [])
            else:
                continue
            for entry in locs:
                found.append({**entry, "source": kind, "sourceId": src["id"], "chance": src["chance"]})
        if prefer_zone is not None:
            preferred = [e for e in found if e["zone"] == prefer_zone]
            if preferred:
                found = preferred + [e for e in found if e["zone"] != prefer_zone]
        # De-duplicate by zone/position, keep the best few.
        seen = set()
        unique = []
        for e in found:
            key = (e["zone"], round(e["x"] / 3), round(e["y"] / 3))
            if key in seen:
                continue
            seen.add(key)
            unique.append(e)
            if len(unique) >= 8:
                break
        return unique

    def objective_locations(obj: dict, prefer_zone: int | None) -> list[dict]:
        kind = obj["type"]
        target = obj["target_id"]
        if target is None:
            return []
        if kind in ("creature", "killcredit", "spell", "talk"):
            return spawns.get(("npc", int(target)), [])[:8]
        if kind == "object":
            return spawns.get(("object", int(target)), [])[:8]
        if kind == "item":
            return item_locations(int(target), prefer_zone)
        if kind == "trigger":
            t = triggers.get(int(target))
            if t:
                return [{"zone": None, "x": t[0], "y": t[1], "source": "trigger"}]
        return []

    def choose_entity(entries: list[tuple[str, int]], prefer_zone: int | None) -> dict | None:
        refs = []
        for kind, eid in entries:
            if kind == "npc":
                ref = make_ref("npc", eid, npc_names, spawns, prefer_zone)
            elif kind == "object":
                ref = make_ref("object", eid, object_names, spawns, prefer_zone)
            elif kind == "item":
                locs = item_locations(eid, prefer_zone)
                chosen = loc(locs, prefer_zone)
                ref = {
                    "type": "item",
                    "id": eid,
                    "name": item_names.get(eid, f"item {eid}"),
                    "zone": chosen["zone"] if chosen else None,
                    "area": chosen.get("area") if chosen else None,
                    "x": chosen["x"] if chosen else None,
                    "y": chosen["y"] if chosen else None,
                    "locations": locs,
                }
            else:
                continue
            refs.append(ref)
        refs = [r for r in refs if r.get("locations")]
        if not refs:
            return None
        # Keep the first with a known position, preferring the quest's zone.
        refs.sort(key=lambda r: (r["zone"] != prefer_zone, r["zone"] is None))
        return refs[0]

    quests = []
    reputation_dir = args.source / "reputation"
    forever_rep = reputation_dir / "forever.json"
    rep_catalog = json.loads(forever_rep.read_text(encoding="utf-8")) if forever_rep.is_file() else {}
    corrections = {entry["quest"]: entry["reward"] for entry in rep_catalog.get("source_corrections", [])}
    zone_levels: dict[int, list[int]] = defaultdict(list)
    zone_quest_count: Counter[int] = Counter()

    for r in quest_rows:
        qid = int(r["id"])
        if r["name"] is None or not str(r["name"]).strip():
            continue
        raw_zone = r["zone_or_sort"]
        area = int(raw_zone) if raw_zone is not None and int(raw_zone) > 0 else None
        if area in BATTLEGROUND_AREAS:
            continue
        zone = map_zone(area)
        start_refs = relations.get(qid, {}).get("start", [])
        end_refs = relations.get(qid, {}).get("end", [])
        start = choose_entity(start_refs, zone)
        end = choose_entity(end_refs, zone)
        if start is None and end is not None:
            start = end
        if end is None and start is not None:
            end = start
        if zone is None:
            zone = (start or end or {}).get("zone")
        if zone is None or zone not in map_by_area:
            # Dungeon quests can live in an area with no own map; route them
            # from the dungeon entrance zone instead of calling them unknown.
            zone = map_zone(dungeon_entrance_by_area.get(area))
        if zone is None or zone not in map_by_area:
            zone = map_zone((start or end or {}).get("zone"))
        if zone is None or zone not in map_by_area:
            # A quest with no drawable zone cannot be routed. Keep it out of
            # the dataset instead of showing an "Unknown zone" step.
            continue

        qlevel = r["level"]
        if qlevel is None or int(qlevel) <= 0:
            qlevel = r["min_level"] or 1
        qlevel = int(qlevel)
        min_level = int(r["min_level"] or 1)
        max_level = int(r["max_level"]) if r["max_level"] is not None else None
        xp = int(r["xp"] or 0)
        if xp <= 0:
            table = questxp.get(qlevel)
            if table:
                xp = int(table[5] or table[6] or 0)

        race_mask = int(r["races_mask"] or 0)
        class_mask = int(r["classes_mask"] or 0)
        flags = int(r["quest_flags"] or 0)
        if flags & SKIP_FLAGS:
            continue

        objs = []
        rep_objectives = []
        for o in objectives.get(qid, []):
            if o["type"] == "reputation":
                if o["target_id"]:
                    rep_objectives.append([o["target_id"], o["amount"]])
                continue
            locs = objective_locations(o, zone)
            objs.append(
                {
                    "i": int(o["idx"] or 0),
                    "type": o["type"],
                    "target": int(o["target_id"]) if o["target_id"] is not None else None,
                    "name": (
                        npc_names.get(int(o["target_id"]))
                        if o["type"] in ("creature", "killcredit", "spell", "talk") and o["target_id"] is not None
                        else object_names.get(int(o["target_id"]))
                        if o["type"] == "object" and o["target_id"] is not None
                        else item_names.get(int(o["target_id"]))
                        if o["type"] == "item" and o["target_id"] is not None
                        else None
                    ),
                    "amount": int(o["amount"] or 1),
                    "text": o["text"],
                    "locations": locs[:8],
                }
            )
        if not objs and start and end and start["type"] != "npc":
            # A pure delivery quest: its only step is the turn-in.
            pass

        rep_rewards = []
        raw_reputation = r["reputation_reward"]
        if raw_reputation or qid in corrections:
            try:
                vector = corrections[qid] if qid in corrections else json.loads(raw_reputation)
                for faction_id, amount in vector:
                    if amount:
                        rep_rewards.append({"faction": int(faction_id), "amount": float(amount)})
            except (TypeError, ValueError, json.JSONDecodeError):
                pass

        link = links.get(qid, {})
        cls_reqs = class_req_quests.get(qid, [])
        q = {
            "id": qid,
            "name": str(r["name"]),
            "level": qlevel,
            "minLevel": min_level,
            "maxLevel": max_level,
            "races": race_mask,
            "classes": class_mask,
            "zone": zone,
            "area": area,
            "xp": xp,
            "flags": flags,
            "objectives": objs,
            "start": start,
            "end": end,
            "preAll": [int(x) for x in link.get("pre_all", []) if int(x) in quest_ids],
            "preAny": [int(x) for x in link.get("pre_any", []) if int(x) in quest_ids],
            "exclusive": [int(x) for x in link.get("exclusive", []) if int(x) in quest_ids],
            "inGroup": [int(x) for x in link.get("in_group", []) if int(x) in quest_ids],
            "breadcrumb": [int(x) for x in link.get("breadcrumb", []) if int(x) in quest_ids],
            "classReqs": cls_reqs,
            "requiredSkill": int(r["required_skill_id"]) if r["required_skill_id"] else None,
            "requiredSkillValue": int(r["required_skill_value"]) if r["required_skill_value"] else None,
            "requiredSpell": int(r["required_spell"]) if r["required_spell"] else None,
            "timeLimit": int(r["time_limit"]) if r["time_limit"] else None,
            "rewardSpell": int(r["reward_spell"]) if r["reward_spell"] else None,
            "rewardMoney": int(r["reward_money"] or 0),
            "rewardItems": quest_rewards.get(qid, []),
            "sourceItem": int(r["source_item_id"]) if r["source_item_id"] else None,
            "objectivesText": r["objectives_text"],
            "reputationRewards": rep_rewards,
        }
        for bound, field in (("min", "minRepGate"), ("max", "maxRepGate")):
            faction = r[f"required_{bound}_rep_faction"]
            if faction:
                q[field] = [faction, r[f"required_{bound}_rep_value"]]
        if rep_objectives:
            q["repObjectives"] = rep_objectives
        if q["preAny"] and not q["preAll"]:
            # A chain branch: mark quests that are alternatives so the planner can
            # keep the sibling closed once one is taken.
            pass
        quests.append(q)
        if zone and zone in zones_raw and min_level <= qlevel <= 62:
            zone_levels[zone].append(qlevel)
            zone_quest_count[zone] += 1

    quest_by_id = {q["id"]: q for q in quests}

    # Build the zone list from the map index plus any zone that has quests.
    used_zones = {q["zone"] for q in quests if q["zone"] in zones_raw}
    used_zones.update({z for z in zone_levels if z in zones_raw})
    zones = []
    for zid in sorted(used_zones):
        raw = zones_raw[zid]
        levels = sorted(zone_levels.get(zid, []))
        if levels:
            lo = levels[max(0, int(len(levels) * 0.08))]
            hi = levels[min(len(levels) - 1, int(len(levels) * 0.92))]
        else:
            lo = hi = int(raw.get("ExplorationLevel") or 0)
        map_entry = map_by_area.get(zid)
        center = zone_centers.get(zid)
        center = center or {"x": 50.0, "y": 50.0}
        zones.append(
            {
                "id": zid,
                "name": raw["AreaName_lang"],
                "internal": raw["ZoneName"],
                "continent": int(raw["ContinentID"] or 0),
                "parent": int(raw["ParentAreaID"] or 0),
                "levelMin": max(1, int(lo)),
                "levelMax": max(1, int(hi)),
                "quests": zone_quest_count.get(zid, 0),
                "centerX": center["x"],
                "centerY": center["y"],
                "map": (
                    {
                        "file": map_entry["file"],
                        "width": map_entry["width"],
                        "height": map_entry["height"],
                        "bounds": map_entry["bounds"],
                        "shape": map_entry["shape"],
                        "parent": map_entry["parent"],
                        "id": map_entry["id"],
                    }
                    if map_entry
                    else None
                ),
            }
        )
    zone_by_id = {z["id"]: z for z in zones}

    # Flight masters: the client's taxi network. Each point is placed in the smallest zone
    # whose map bounds contain it, then converted to that zone's map percentages so the
    # planner can treat "fly to the next zone" as a normal step.
    def zone_by_label(label: str) -> dict | None:
        label = (label or "").strip().lower()
        if not label:
            return None
        for z in zones:
            if z["name"].lower() == label:
                return z
        for z in zones:
            n = z["name"].lower()
            if n.startswith(label) or label.startswith(n):
                return z
        for z in zones:
            if label in z["name"].lower():
                return z
        return None

    def zone_for_world(north: float, west: float, continent: int) -> dict | None:
        best, best_area = None, None
        for z in zones:
            if z["continent"] != continent:
                continue
            m = z.get("map")
            if not m:
                continue
            b = m["bounds"]
            if b["minX"] <= north <= b["maxX"] and b["minY"] <= west <= b["maxY"]:
                area = (b["maxX"] - b["minX"]) * (b["maxY"] - b["minY"])
                if best_area is None or area < best_area:
                    best, best_area = z, area
        return best

    flight_points = []
    flight_ids = set()
    for r in rows(con, "SELECT ID, Name_lang, Pos_0, Pos_1, ContinentID, Flags FROM client_taxinodes"):
        name = r["Name_lang"]
        if not name or "Programmer" in name or name.startswith("Test"):
            continue
        north, west = float(r["Pos_0"] or 0), float(r["Pos_1"] or 0)
        continent = int(r["ContinentID"] or 0)
        # "Thunder Bluff, Mulgore" names the zone after the comma; that is far more
        # reliable than map bounds, which overlap between neighbouring zones.
        label = name.split(",", 1)[1] if "," in name else name
        zone = zone_by_label(label) or zone_for_world(north, west, continent)
        if not zone:
            continue
        b = zone["map"]["bounds"]
        width = b["maxY"] - b["minY"]
        height = b["maxX"] - b["minX"]
        if not width or not height:
            continue
        x = (b["maxY"] - west) / width * 100
        y = (b["maxX"] - north) / height * 100
        if not (0 <= x <= 100 and 0 <= y <= 100):
            continue
        flight_ids.add(int(r["ID"]))
        flight_points.append(
            {
                "id": int(r["ID"]),
                "name": name,
                "factionMask": int(r["Flags"] or 0) & 3,
                "zone": zone["id"],
                "x": round(x, 2),
                "y": round(y, 2),
            }
        )

    flight_links = []
    for r in rows(con, "SELECT FromTaxiNode, ToTaxiNode, Cost FROM client_taxipath"):
        frm, to = int(r["FromTaxiNode"]), int(r["ToTaxiNode"])
        if frm in flight_ids and to in flight_ids:
            flight_links.append([frm, to, int(r["Cost"] or 0)])

    # Boats, zeppelins and the tram. The client's taxi table only holds the animation
    # paths for these, so the passenger routes are listed here, between the flight
    # masters at each end.
    def nodes_named(label: str):
        return [p for p in flight_points if p["factionMask"] and
                p["name"].split(",")[0].strip().lower() == label.lower()]

    transports = []
    for a, b, minutes, kind in (
        ("Booty Bay", "Ratchet", 4, "boat"),
        ("Menethil Harbor", "Theramore", 4, "boat"),
        ("Auberdine", "Menethil Harbor", 4, "boat"),
        ("Auberdine", "Rut'theran Village", 3, "boat"),
        ("Orgrimmar", "Undercity", 4, "zeppelin"),
        ("Orgrimmar", "Grom'gol", 4, "zeppelin"),
        ("Ironforge", "Stormwind", 2, "tram"),
    ):
        for start in nodes_named(a):
            for end in nodes_named(b):
                if start["factionMask"] & end["factionMask"]:
                    frm, to = start["id"], end["id"]
                    transports.append({"from": frm, "to": to, "minutes": minutes, "kind": kind})
                    transports.append({"from": to, "to": frm, "minutes": minutes, "kind": kind})

    flight = {"points": flight_points, "links": flight_links, "transports": transports}

    # Inns: where a hearthstone can be bound. The first spawn of each innkeeper is enough.
    inns = []
    for r in rows(con, "SELECT id, name, zone_id, friendly_to FROM m_npc WHERE subname LIKE '%Innkeeper%'"):
        nid = int(r["id"])
        locations = spawns.get(("npc", nid)) or []
        if not locations:
            continue
        entry = locations[0]
        zone = zone_by_id.get(entry["zone"])
        if not zone:
            continue
        inns.append(
            {
                "id": nid,
                "name": r["name"].replace("Innkeeper ", "").strip() or r["name"],
                "friendly": r["friendly_to"],
                "zone": entry["zone"],
                "x": entry["x"],
                "y": entry["y"],
            }
        )

    # Dungeons that have quests in this database and are relevant to Forever.
    dungeons = []
    for r in dungeon_rows:
        area = int(r["area"])
        if area in BATTLEGROUND_AREAS:
            continue
        areas = dungeon_areas.get(area, {area})
        dq = []
        for q in quests:
            if q.get("area") in areas:
                dq.append(q)
            elif q["start"] and q["start"].get("area") in areas:
                dq.append(q)
            elif q["end"] and q["end"].get("area") in areas:
                dq.append(q)
        if not dq:
            continue
        levels = sorted(q["level"] for q in dq)
        if not levels or min(levels) > 60:
            continue
        if len(levels) >= 5:
            lo = levels[max(0, int(len(levels) * 0.1))]
            hi = levels[min(len(levels) - 1, int(len(levels) * 0.9))]
        else:
            lo, hi = levels[0], levels[-1]
        entrance = {
            "zone": int(r["entrance_zone"]) if r["entrance_zone"] is not None else None,
            "x": float(r["entrance_x"]) if r["entrance_x"] is not None else None,
            "y": float(r["entrance_y"]) if r["entrance_y"] is not None else None,
        }
        dungeon = {
            "id": area,
            "name": r["name"],
            "areas": sorted(areas),
            "levelMin": max(1, int(lo)),
            "levelMax": min(60, int(hi)),
            "quests": sorted({q["id"] for q in dq}),
            "entrance": entrance,
            "map": map_by_area.get(area),
        }
        client_name = (r["client_name"] or "").strip()
        if client_name and client_name.casefold() != r["name"].strip().casefold():
            dungeon["aliases"] = [client_name]
        dungeons.append(dungeon)
    dungeons.sort(key=lambda d: (d["levelMin"], d["name"]))

    # Class requirements as a map for the app.
    class_reqs = []
    for req in req_rows.values():
        qids = [qid for qid, entries in class_req_quests.items() if any(e["requirement"] == req["id"] for e in entries)]
        if not qids:
            continue
        class_reqs.append(
            {
                "id": req["id"],
                "classId": req["class_id"],
                "name": req["name"],
                "spellId": req["spell_id"],
                "minLevel": req["min_level"],
                "maxLevel": req["max_level"],
                "byDefault": bool(req["by_default"]),
                "quests": sorted(qids),
            }
        )
    class_reqs.sort(key=lambda r: (r["classId"], r["minLevel"] or 0, r["name"]))

    faction_ids = set()
    for q in quests:
        for reward in q["reputationRewards"]:
            if reward["amount"] > 0:
                faction_ids.add(reward["faction"])

    # Reputation pairs/specs a character cannot pursue together. Some are hard-coded
    # game hostility (centaur clans, Bloodsail vs. Steamwheedle, battlegrounds); the
    # profession specialisations are one-choice-per-character.
    #
    # The Steamwheedle ports are one allied group, not rivals: Bloodsail opposes each
    # of them, but Booty Bay and Gadgetzan can be raised together.
    steamwheedle = [
        fid
        for fid in [169, *[fid for fid, parent in faction_parents.items() if parent == 169]]
        if fid in faction_ids
    ]
    faction_exclusive: dict[int, set[int]] = defaultdict(set)
    if 87 in faction_ids:
        faction_exclusive[87].update(steamwheedle)
    for fid in steamwheedle:
        if 87 in faction_ids:
            faction_exclusive[fid].add(87)

    exclusive_groups = [
        [92, 93],  # Gelkis / Magram
        [729, 730],  # Frostwolf / Stormpike
        [889, 890],  # Warsong / Silverwing
        [510, 509],  # Defilers / League of Arathor
        [2798, 2799],  # Darkspear Raiders / Theramore
        [2586, 2587],  # Azeroth Commerce Authority / Durotar Supply
        [550, 551],  # Goblin / Gnomish engineering
        [83, 86, 549],  # Elemental / Dragonscale / Tribal leatherworking
    ]
    for group in exclusive_groups:
        present = [fid for fid in group if fid in faction_ids]
        for fid in present:
            faction_exclusive[fid].update(other for other in present if other != fid)

    factions = [
        {
            "id": fid,
            "name": faction_names.get(fid, f"Faction {fid}"),
            "races": faction_races.get(fid, 0xFF) or 0xFF,
            "exclusiveWith": sorted(faction_exclusive.get(fid, [])),
        }
        for fid in sorted(faction_ids)
    ]

    # Repeatable/daily reputation turn-ins, and mob-kill reputation rules from
    # Factoruide's reputation catalogs. These are only used by the optional
    # post-60 reputation phase.
    repeatables = []
    if rep_catalog:
        seen_repeatables = set()
        for group, default_schedule, default_turns in (
            ("daily_records", "daily", 1),
            ("imported_repeatables", "repeatable", None),
            ("one_time_records", "once", 1),
        ):
            for record in rep_catalog.get(group, []):
                qid = int(record.get("quest") or 0)
                if not qid or qid in seen_repeatables:
                    continue
                quest = quest_by_id.get(qid)
                if not quest:
                    continue
                rewards = [
                    {"faction": int(faction_id), "amount": float(amount)}
                    for faction_id, amount in record.get("reward") or [] if amount
                ]
                if group == "imported_repeatables" and quest["reputationRewards"]:
                    rewards = quest["reputationRewards"]
                if not rewards:
                    continue
                seen_repeatables.add(qid)
                required_items = [
                    {
                        "id": int(item["item"]),
                        "name": item_names.get(int(item["item"]), f"Item {item['item']}"),
                        "amount": int(item.get("amount") or 1),
                    }
                    for item in record.get("required_items") or []
                ]
                repeatables.append(
                    {
                        "id": qid,
                        "name": quest["name"],
                        "minLevel": int(record.get("min_level") or quest["minLevel"] or 1),
                        "schedule": record.get("schedule") or default_schedule,
                        "maxTurnInsPerReset": record.get("max_turn_ins_per_reset", default_turns),
                        **({"minRepGate": record["min_rep_gate"]} if record.get("min_rep_gate") else {}),
                        **({"maxRepGate": record["max_rep_gate"]} if record.get("max_rep_gate") else {}),
                        "preAll": record.get("prerequisites", {}).get("all", []),
                        "preAny": record.get("prerequisites", {}).get("any", []),
                        "readyOnly": bool(record.get("acquisition_conditions")) or not required_items,
                        "requiredItems": required_items,
                        "rewards": rewards,
                        "start": quest["start"],
                        # A generic quest can fall back to its giver when no end is recorded.
                        # Reputation farming requires an actual current-edition ender.
                        "end": choose_entity(relations.get(qid, {}).get("end", []), quest["zone"]),
                    }
                )
    repeatables.sort(key=lambda r: (r["name"], r["id"]))

    mob_reputation = []
    classic_rep = reputation_dir / "classic.json"
    if classic_rep.is_file():
        classic_catalog = json.loads(classic_rep.read_text(encoding="utf-8"))
        spillovers = {t["faction"]: [
            {"faction": e["faction"], "rate": e["rate"], "maxRank": e["max_standing_rank_inclusive"]}
            for e in t["effects"]
        ] for t in classic_catalog.get("spillover_templates", [])}
        parents = {f["faction"]: f["parent"] for f in classic_catalog.get("faction_metadata", [])}
        for record in classic_catalog.get("kill_records", []):
            creature_id = int(record.get("creature_id") or 0)
            if not creature_id:
                continue
            locations = spawns.get(("npc", creature_id), [])
            if not locations:
                continue
            awards = []
            for award in record.get("awards") or []:
                amount = int(award.get("base_value") or 0)
                if amount:
                    faction = int(award["faction"])
                    rule = {"faction": faction, "amount": amount, "maxRank": award["max_standing_rank_inclusive"]}
                    side = award.get("side")
                    if record.get("team_dependent"):
                        side = "Alliance" if award["slot"] == 1 else "Horde"
                    if side:
                        rule["side"] = side
                    if faction in spillovers:
                        rule["spillover"] = spillovers[faction]
                    if award.get("is_team_award") and parents.get(faction):
                        rule["teamParent"] = parents[faction]
                    awards.append(rule)
            if not awards:
                continue
            npc = npcs.get(creature_id, {})
            mob_reputation.append(
                {
                    "creatureId": creature_id,
                    "name": npc.get("name") or f"Creature {creature_id}",
                    "minLevel": npc.get("min_level"),
                    "locations": locations[:8],
                    "awards": awards,
                    "outdoor": bool(record.get("outdoor_farming_candidate") and npc.get("rank") == 0
                                    and not npc.get("npc_flags") and not npc.get("friendly_to")),
                }
            )
    mob_reputation.sort(key=lambda r: (r["name"], r["creatureId"]))

    meta = {
        "reputationBases": reputation_bases,
        "edition": "forever",
        "editionName": "WoW Forever",
        "builtAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataVersion": "forever-1",
        "source": "Factoruide quest data (GPL-3.0). See NOTICE.md.",
        "xpTable": XP_TABLE,
        "races": [
            {
                "id": rid,
                "name": name,
                "faction": faction,
                "startZone": start,
                "classes": [cid for cid in CLASSES if class_allowed(cid, rid)],
            }
            for rid, (name, faction, start) in RACES.items()
        ],
        "classes": [{"id": cid, "name": name, "color": color} for cid, (name, color) in CLASSES.items()],
        "professions": [{"id": pid, "name": name} for pid, name in PROFESSIONS.items()],
        "startZones": {str(rid): start for rid, (_, _, start) in RACES.items()},
        "classRequirements": class_reqs,
        "continents": [
            {
                "id": cid,
                "name": m["name"],
                "file": m["file"],
                "width": m["width"],
                "height": m["height"],
                "bounds": m["bounds"],
            }
            for cid, m in continent_maps.items()
        ],
        "worldMap": (
            {
                "id": world_map["id"],
                "name": world_map["name"],
                "file": world_map["file"],
                "width": world_map["width"],
                "height": world_map["height"],
                "bounds": world_map["bounds"],
            }
            if world_map
            else None
        ),
        "counts": {
            "quests": len(quests),
            "zones": len(zones),
            "dungeons": len(dungeons),
            "factions": len(factions),
            "repeatables": len(repeatables),
            "mobReputation": len(mob_reputation),
            "flightPoints": len(flight_points),
            "npcs": sum(1 for k in spawns if k[0] == "npc"),
            "objects": sum(1 for k in spawns if k[0] == "object"),
        },
    }

    # Only keep NPC/object/item records referenced by the chosen route data, so the
    # bundle stays small and the app does not need to load all 14k NPCs.
    npc_ids = set()
    object_ids = set()
    item_ids = set()
    objective_item_ids = set()
    for q in quests:
        for ref in (q["start"], q["end"]):
            if ref and ref["type"] == "npc":
                npc_ids.add(ref["id"])
            elif ref and ref["type"] == "object":
                object_ids.add(ref["id"])
            elif ref and ref["type"] == "item":
                item_ids.add(ref["id"])
        for o in q["objectives"]:
            if o["target"] is None:
                continue
            if o["type"] in ("creature", "killcredit", "spell", "talk"):
                npc_ids.add(o["target"])
            elif o["type"] == "object":
                object_ids.add(o["target"])
            elif o["type"] == "item":
                item_ids.add(o["target"])
                objective_item_ids.add(o["target"])
        if q["sourceItem"]:
            item_ids.add(q["sourceItem"])
        for reward in q["rewardItems"]:
            item_ids.add(reward["id"])

    # The planner checks each merchant's faction and routes to their actual spawn.
    for iid in objective_item_ids:
        npc_ids.update(s["id"] for s in item_sources.get(iid, []) if s["type"] == "vendor")
    limited_stock = {
        (r["item_id"], r["npc_id"]): r["max_count"]
        for r in rows(con, "SELECT item_id, npc_id, max_count FROM m_vendor_stock WHERE max_count > 0")
        if r["item_id"] in objective_item_ids
    }

    npc_out = {}
    for nid in sorted(npc_ids):
        n = npcs.get(nid)
        if not n:
            continue
        npc_out[str(nid)] = {
            "id": nid,
            "name": n["name"],
            "subname": n["subname"],
            "level": n["min_level"],
            "rank": n["rank"],
            "zone": n["zone_id"],
            "friendly": n["friendly_to"],
            "locations": spawns.get(("npc", nid), [])[:8],
        }
    object_out = {}
    for oid in sorted(object_ids):
        o = objects.get(oid)
        if not o:
            continue
        object_out[str(oid)] = {
            "id": oid,
            "name": o["name"],
            "zone": o["zone_id"],
            "locations": spawns.get(("object", oid), [])[:8],
        }
    item_out = {}
    for iid in sorted(item_ids):
        it = items.get(iid)
        if not it:
            continue
        ranked_sources = sorted(item_sources.get(iid, []), key=lambda s: -s["chance"])
        sources = ranked_sources[:12]
        if iid in objective_item_ids:
            # Vendor rows have no drop chance, so even the closest usable shop
            # can fall outside the usual loot shortlist.
            sources.extend(s for s in ranked_sources[12:] if s["type"] == "vendor")
        exported_sources = []
        for source in sources:
            kind, source_id = source["type"], source["id"]
            spawn_type = "npc" if kind in ("npc", "vendor") else "object"
            entry = {**source, "locations": spawns.get((spawn_type, source_id), [])[:4]}
            if kind == "vendor" and (iid, source_id) in limited_stock:
                entry["maxCount"] = limited_stock[(iid, source_id)]
            exported_sources.append(entry)
        item_out[str(iid)] = {
            "id": iid,
            "name": it["name"],
            "itemLevel": it["item_level"],
            "requiredLevel": it["required_level"],
            "crafted": str(it["name"]).strip().lower() in craft_names,
            "sources": exported_sources,
        }

    write_json(out / "meta.json", meta)
    write_json(out / "zones.json", zones)
    write_json(out / "quests.json", quests)
    write_json(out / "dungeons.json", dungeons)
    write_json(out / "factions.json", factions)
    write_json(out / "repeatables.json", repeatables)
    write_json(out / "mobReputation.json", mob_reputation)
    write_json(out / "npcs.json", npc_out)
    write_json(out / "objects.json", object_out)
    write_json(out / "items.json", item_out)
    write_json(out / "maps.json", maps)
    write_json(out / "flight.json", flight)
    write_json(out / "inns.json", inns)

    # Copy the map images once. They are static art shipped with the data.
    copied = 0
    if maps_dir.is_dir():
        for f in maps_dir.glob("*.webp"):
            target = out / "maps" / f.name
            if not target.exists() or target.stat().st_mtime < f.stat().st_mtime:
                shutil.copy2(f, target)
                copied += 1

    # Attribution/license travels with the data.
    source_license = args.source / "LICENSE"
    if source_license.is_file():
        shutil.copy2(source_license, out / "LICENSE")

    print(f"Wrote {out}")
    print(
        f"  {len(quests)} quests, {len(zones)} zones, {len(dungeons)} dungeons, "
        f"{len(npc_out)} NPCs, {len(object_out)} objects, {len(item_out)} items, {len(maps)} maps"
    )
    print(f"  {copied} map images copied")


def class_allowed(class_id: int, race_id: int) -> bool:
    allowed = {
        1: {1, 2, 3, 4, 5, 6, 7, 8},
        2: {1, 3, 4},
        3: {1, 2, 3, 4, 5, 6, 7, 8},
        4: {1, 2, 3, 4, 5, 6, 7, 8},
        5: {1, 3, 4, 5, 6},
        7: {2, 6, 8},
        8: {1, 5, 7, 8},
        9: {1, 2, 5, 7},
        11: {4, 6},
    }
    return race_id in allowed.get(class_id, set())


def write_json(path: Path, value) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
