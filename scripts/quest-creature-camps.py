"""Match ordinary shared Classic creature slots to existing Forever quest-loot camps."""
import argparse
import csv
import json
import math
import sqlite3
import subprocess
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def build(classic, forever, catalog, output):
    def read(name):
        return json.loads((catalog / name).read_bytes())

    zones, npcs = read("zones.json"), read("npcs.json")
    bounds = {z["id"]: z["map"]["bounds"] for z in zones if z.get("map")}
    quest_mobs = {s["id"] for item in read("items.json").values() for s in item["sources"] if s["type"] == "npc"}
    timers = dict(forever.execute("SELECT entity_id,seconds FROM m_respawn WHERE entity_type='npc' AND seconds>0"))
    observed = defaultdict(list)
    for npc, zone, x, y in forever.execute("""
            SELECT entity_id,zone_id,x,y FROM m_spawn WHERE entity_type='npc'
            AND instr(','||sources||',', ',questie,') > 0 AND x BETWEEN 0 AND 100 AND y BETWEEN 0 AND 100"""):
        b = bounds.get(zone)
        if b and b["map"] in (0, 1):
            observed[npc, zone].append((b["maxX"] - y*(b["maxX"] - b["minX"])/100,
                                        b["maxY"] - x*(b["maxY"] - b["minY"])/100))

    # Group AI may impose a composition limit. Event, linked, pooled, patrol
    # and visibility-controlled spawns likewise do not follow the ordinary rule.
    blocked = set()
    for table, col in (("pool_creature", "guid"), ("creature_groups", "leader_guid"), ("creature_groups", "member_guid"),
                       ("game_event_creature", "guid"), ("game_event_creature_data", "guid"),
                       ("creature_linking", "master_guid"), ("creature_linking", "guid")):
        blocked.update(row[0] for row in classic.execute(f"SELECT {col} FROM {table}"))
    special = {row[0] for row in classic.execute("SELECT id FROM pool_creature_template "
                                                  "UNION SELECT entry FROM creature_linking_template "
                                                  "UNION SELECT master_entry FROM creature_linking_template")}
    creature_info = {r[0]: r[1:] for r in forever.execute("SELECT id,name,rank,faction_id FROM m_npc")}
    classic_names = dict(classic.execute("SELECT entry,name FROM creature_template t "
                                         "WHERE patch=(SELECT MAX(patch) FROM creature_template WHERE entry=t.entry AND patch<=10)"))
    by_npc = defaultdict(list)
    for guid, *fields in classic.execute("""
            SELECT guid,id,id2,id3,id4,id5,map,position_x,position_y,position_z,spawntimesecsmin,spawntimesecsmax
            FROM creature WHERE map IN (0,1) AND 10 BETWEEN patch_min AND patch_max
            AND movement_type IN (0,1) AND spawn_flags=0 AND spawntimesecsmin>0
            AND spawntimesecsmax>=spawntimesecsmin AND spawntimesecsmax<86400"""):
        entries = fields[:5]
        entries = tuple(entries[:entries.index(0)] if 0 in entries else entries)
        if not entries or guid in blocked or special.intersection(entries):
            continue
        # Reject unverified template identities, elites and mixed-faction groups.
        if any(n not in creature_info or creature_info[n][:2] != (classic_names.get(n), 0) for n in entries):
            continue
        if len({creature_info[n][2] for n in entries}) != 1:
            continue
        m, north, west, z, lo, hi = fields[5:]
        timer = (lo + hi)/2
        if timers.get(entries[0]) != timer:
            continue
        for n in set(entries).intersection(quest_mobs):
            by_npc[n, m].append((guid, north, west, z, entries, timer))

    groups, candidates = [], []
    for key, creature in npcs.items():
        n = int(key)
        if creature.get("requiresSummon") or creature.get("eventControlledRespawn"):
            continue
        for pin in creature["locations"]:
            zone, x, y = pin["zone"], pin["x"], pin["y"]
            b = bounds.get(zone)
            if not b or pin.get("instanceEntrance") or pin.get("area", zone) != zone:
                continue
            width, height = b["maxY"]-b["minY"], b["maxX"]-b["minX"]
            center = (b["maxX"]-y*height/100, b["maxY"]-x*width/100)
            near = [g for g in by_npc[n, b["map"]] if math.dist(center, g[1:3]) <= 175]
            if not any(len(g[4]) > 1 for g in near):
                continue
            # All counted GUIDs need a corresponding Forever spawn-map point.
            # One near the existing waypoint must be observed as the target itself.
            close = [g for g in near if math.dist(center, g[1:3]) <= 12 and
                     (pin.get("z") is None or abs(g[3]-pin["z"]) <= 7)]
            target_matches = [g for g in near if any(math.dist(p, g[1:3]) <= 4 for p in observed[n, zone])]
            # The waypoint can be a moving mob's position several yards from
            # the official spawn. Require two further close matches in its camp.
            exact_origin = any(math.dist(center, p) <= 2 for p in observed[n, zone])
            if not close or not (any(g in close for g in target_matches) or (exact_origin and len(target_matches) >= 2)):
                continue
            matched = {g[0]: g for g in near if any(math.dist(p, g[1:3]) <= 4 for entry in g[4]
                                                      for p in observed[entry, zone])}
            slots = [{"guid": guid, "zone": zone, "x": (b["maxY"]-g[2])*100/width,
                      "y": (b["maxX"]-g[1])*100/height, "z": g[3]} for guid, g in matched.items()]
            groups.append({"origin": pin, "slots": slots, "returnReachable": True})
            candidates.append((n, zone, x, y, matched))
    reply = subprocess.run(["node", str(ROOT/"scripts/loot-camps.mjs"), str(catalog/"terrain.bin")],
                           input=json.dumps({"zones": zones, "groups": groups}).encode(), stdout=subprocess.PIPE, check=True)
    rows = []
    for (n, zone, x, y, matched), ids in zip(candidates, json.loads(reply.stdout), strict=True):
        reached = [matched[i] for i in set(ids)]
        shapes = {(g[4], g[5]) for g in reached}
        if len(shapes) != 1:
            continue
        entries, seconds = shapes.pop()
        if len(set(entries)) <= 1 or timers.get(n, seconds) != seconds:
            continue
        # Every possible occupant needs its own local Forever position, even
        # if different recordings observed different forms of a physical slot.
        if any(not any(math.dist(p, g[1:3]) <= 4 for g in reached for p in observed[e, zone]) for e in entries):
            continue
        rows.append((n, zone, x, y, len(reached), seconds, "|".join(map(str, entries))))
    with output.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(("npc", "zone", "x", "y", "slots", "seconds", "entries"))
        writer.writerows(sorted(rows))
    print(f"{len(rows)} camp estimates for {len({r[0] for r in rows})} distinct NPCs")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("classic", type=Path)
    parser.add_argument("forever", type=Path)
    parser.add_argument("--catalog", type=Path, default=ROOT/"public/data/forever")
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("forever-creature-camps.csv"))
    args = parser.parse_args()
    with sqlite3.connect(args.classic.resolve().as_uri()+"?mode=ro", uri=True) as c, \
            sqlite3.connect(args.forever.resolve().as_uri()+"?mode=ro", uri=True) as f:
        build(c, f, args.catalog, args.out)
