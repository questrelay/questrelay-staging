"""Find outdoor quest-item pins without a matching spawn within 120 horizontal yards.

The comparison uses the same entity type, ID and world map. It accepts local
Factoruide providers or a same-name, patch-10 VMaNGOS spawn (including alternate
occupants). Exact external object locations and item evidence have separate
columns. A published map point establishes where the object was seen. Container
contents and recorded item-bearing openings describe different strengths of
loot evidence. None of these establish a respawn time or a long-run drop rate.
Direct quest IDs refer to pins in the quest itself. Catalog quest IDs refer to
quests requiring the item whose source list contains the pin. Route choices can
vary with class, skills, faction and other options.
"""
import argparse
import csv
import json
import math
import sqlite3
from collections import defaultdict
from contextlib import closing
from dataclasses import dataclass, field
from pathlib import Path


SCRIPTS = Path(__file__).resolve().parent
RADIUS = 120
LOCAL_PROVIDERS = {"questie", "player_cache", "collector", "collector_seen", "vmangos", "manual"}
ENTITY_KIND = {"npc": "npc", "vendor": "npc", "pickpocket": "npc", "object": "object", "fishing": "object"}
FIELDS = ("entity_type", "entity_id", "entity", "zone_id", "zone", "x", "y", "item_ids", "quest_ids",
          "direct_quest_ids", "catalog_item_quest_ids", "evidence", "raw_providers_within_120_yards",
          "nearest_raw_yards", "nearest_local_yards", "nearest_classic_yards",
          "object_position_evidence", "object_position_url", "object_loot_evidence", "object_loot_url")
RECORDINGS_URL = ("https://github.com/JIVESCORP/eg-link-output-wowf/blob/"
                  "58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf")


@dataclass
class Uses:
    items: set = field(default_factory=set)
    direct: set = field(default_factory=set)
    catalog: set = field(default_factory=set)


def world(bounds, x, y):
    north = bounds["maxX"] - (bounds["maxX"] - bounds["minX"]) * y / 100
    west = bounds["maxY"] - (bounds["maxY"] - bounds["minY"]) * x / 100
    return bounds["map"], north, west


def collect_pins(quests, items, bounds):
    uses = defaultdict(Uses)
    by_item = defaultdict(set)
    objectives = 0

    def record(point, kind, entity, item, quest_ids, direct):
        zone = point["zone"]
        if kind not in ENTITY_KIND or not entity or zone not in bounds:
            return
        if point.get("instanceEntrance") or point.get("area") not in (None, zone):
            return
        use = uses[ENTITY_KIND[kind], entity, zone, point["x"], point["y"]]
        use.items.add(item)
        (use.direct if direct else use.catalog).update(quest_ids)

    for quest in quests:
        for obj in quest["objectives"]:
            if obj["type"] != "item" or not obj.get("target"):
                continue
            objectives += 1
            by_item[obj["target"]].add(quest["id"])
            for point in obj["locations"]:
                record(point, point.get("source"), point.get("sourceId"), obj["target"], (quest["id"],), True)
    for item, quest_ids in by_item.items():
        for source in items.get(str(item), {}).get("sources", []):
            for point in source["locations"]:
                record(point, source["type"], source["id"], item, quest_ids, False)
    return uses, objectives, len(by_item)


def read_raw(db, bounds):
    result = defaultdict(list)
    for kind, entity, zone, x, y, providers in db.execute("""
        SELECT entity_type,entity_id,zone_id,x,y,sources FROM m_spawn
        WHERE x BETWEEN 0 AND 100 AND y BETWEEN 0 AND 100
    """):
        if zone in bounds:
            map_id, north, west = world(bounds[zone], x, y)
            result[kind, entity, map_id].append((north, west, frozenset((providers or "").split(",")) - {""}))
    return result


def read_classic(db, entities):
    result = defaultdict(list)
    for kind, template, spawn, slots in (
        ("npc", "creature_template", "creature", "id,id2,id3,id4,id5"),
        ("object", "gameobject_template", "gameobject", "id"),
    ):
        # The latest template at patch 10 supplies the name for that version.
        names = dict(db.execute(f"SELECT entry,name FROM {template} WHERE patch<=10 ORDER BY patch"))
        matched = {entity for entity, name in names.items()
                   if name and entities[kind].get(str(entity), {}).get("name") == name}
        for map_id, north, west, *ids in db.execute(f"""
            SELECT map,position_x,position_y,{slots} FROM {spawn} WHERE 10 BETWEEN patch_min AND patch_max
        """):
            for entity in set(ids) & matched:
                result[kind, entity, map_id].append((north, west))
    return result


def read_recordings():
    """These annotations describe checked-in recorder evidence for the exact pin and item."""
    recordings = defaultdict(set)
    for filename, kind, id_field, label in (
        ("forever-ground-pickups.csv", "object", "object", "recorded ground pickup"),
        ("forever-quest-corpse-camps.csv", "npc", "npc", "quest corpse linked to nearby sighting"),
        ("forever-loot-observations.csv", "npc", "npc", "recorded loot position"),
    ):
        with (SCRIPTS / filename).open(encoding="utf-8", newline="") as inp:
            for row in csv.DictReader(inp):
                points = (json.loads(row["locations"] or "[]") if "locations" in row else
                          [(int(row["zone"]), float(row["x"]), float(row["y"]))])
                for zone, x, y in points:
                    recordings[kind, int(row[id_field]), zone, x, y, int(row["item"])].add(label)
    return recordings


def read_object_evidence():
    positions, contents = defaultdict(set), defaultdict(set)
    records = json.loads((SCRIPTS / "forever-object-position-evidence.json").read_bytes())
    for record in records:
        for x, y in record["positions"]:
            key = "object", record["object"], record["zone"], x, y
            positions[key].add((record["positionEvidence"], record["source"]))
            if loot := record.get("loot"):
                contents[(*key, loot["item"])].add((loot["evidence"], loot.get("source", record["source"])))

    with (SCRIPTS / "forever-ground-pickups.csv").open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            key = "object", int(row["object"]), int(row["zone"]), float(row["x"]), float(row["y"])
            url = f"{RECORDINGS_URL}/{row['build']}/loot.json"
            positions[key].add(("recorded solo object pickup", url))
            contents[(*key, int(row["item"]))].add(("item in every recorded opening (solo)", url))
    return positions, contents


def object_evidence_fields(index, key, items):
    positions, contents = index
    location = sorted(positions.get(key, ()))
    loot = sorted((item, label, url) for item in items for label, url in contents.get((*key, item), ()))
    return ("|".join(label for label, _ in location), "|".join(url for _, url in location),
            "|".join(f"{item}: {label}" for item, label, _ in loot), "|".join(url for _, _, url in loot))


def joined(values):
    return "|".join(map(str, sorted(values)))


def yards(distance):
    return f"{distance:.2f}" if math.isfinite(distance) else ""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("factoruide", type=Path, help="Forever Factoruide SQLite database")
    parser.add_argument("vmangos", type=Path, help="reference VMaNGOS world SQLite database")
    parser.add_argument("--catalog", type=Path, default=SCRIPTS.parent / "public/data/forever")
    parser.add_argument("--csv", type=Path, required=True, help="output CSV of unmatched pins")
    args = parser.parse_args()

    def load(name):
        return json.loads((args.catalog / (name + ".json")).read_bytes())

    zones = {z["id"]: z for z in load("zones")}
    bounds = {z: zone["map"]["bounds"] for z, zone in zones.items() if (zone.get("map") or {}).get("bounds")}
    quests = load("quests")
    uses, objectives, item_count = collect_pins(quests, load("items"), bounds)
    entities = {"npc": load("npcs"), "object": load("objects")}
    with closing(sqlite3.connect(args.factoruide.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        raw = read_raw(db, bounds)
    with closing(sqlite3.connect(args.vmangos.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        classic = read_classic(db, entities)
    recordings = read_recordings()
    object_evidence = read_object_evidence()
    raw_matches = classic_matches = unmatched = 0
    with args.csv.open("w", encoding="utf-8", newline="") as output:
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(FIELDS)
        for key, use in sorted(uses.items()):
            kind, entity, zone, x, y = key
            map_id, north, west = world(bounds[zone], x, y)
            source = kind, entity, map_id
            nearest_raw = nearest_local = math.inf
            nearby_providers = set()
            for other_north, other_west, providers in raw.get(source, []):
                distance = math.hypot(north - other_north, west - other_west)
                nearest_raw = min(nearest_raw, distance)
                if providers & LOCAL_PROVIDERS:
                    nearest_local = min(nearest_local, distance)
                if distance <= RADIUS:
                    nearby_providers.update(providers)
            nearest_classic = min((math.hypot(north - n, west - w) for n, w in classic.get(source, [])),
                                  default=math.inf)
            raw_matches += nearest_raw < 3
            classic_matches += nearest_classic <= RADIUS
            if min(nearest_local, nearest_classic) <= RADIUS:
                continue
            unmatched += 1
            evidence = {label for item in use.items for label in recordings.get((*key, item), ())}
            if nearby_providers:
                evidence.add("other provider within 120 yd")
            elif math.isfinite(min(nearest_raw, nearest_classic)):
                evidence.add("only more distant spawn positions")
            else:
                evidence.add("no Factoruide or Classic spawn on this world map")
            writer.writerow((kind, entity, entities[kind].get(str(entity), {}).get("name", ""), zone,
                             zones[zone]["name"], x, y, joined(use.items), joined(use.direct | use.catalog),
                             joined(use.direct), joined(use.catalog), joined(evidence), joined(nearby_providers),
                             yards(nearest_raw), yards(nearest_local), yards(nearest_classic),
                             *object_evidence_fields(object_evidence, key, use.items)))
    print(f"{len(quests)} quests, {objectives} item objectives, {item_count} distinct quest items")
    print(f"{len(uses)} unique direct-map pins, {raw_matches} within 3 yd of a raw position, "
          f"{classic_matches} within {RADIUS} yd of a same-name classic spawn")
    print(f"{len(uses) - unmatched} within {RADIUS} yd of a local or classic spawn, {unmatched} for review")


if __name__ == "__main__":
    main()
