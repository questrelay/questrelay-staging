"""Export local capacity and respawn estimates for depleted outdoor quest chests.

Match the shipped waypoint to a patch-10 VMaNGOS placement, then use the
planner terrain and the actual pool caps. A normal catalog build only needs
the checked-in compact export. --catalog may point at a private data build.
"""
import argparse
import csv
import json
import math
import sqlite3
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIELDS = ("object", "zone", "x", "y", "slots", "seconds", "pooled")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("--catalog", type=Path, default=ROOT / "public/data/forever")
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("forever-object-camps.csv"))
    args = parser.parse_args()
    read = lambda name: json.loads((args.catalog / name).read_bytes())
    zones = read("zones.json")
    bounds = {z["id"]: z["map"]["bounds"] for z in zones if z.get("map")}
    objects = read("objects.json")
    points = defaultdict(dict)
    for item in read("items.json").values():
        for source in item["sources"]:
            if source["type"] == "object":
                for p in source.get("locations", []):
                    points[source["id"]][p["zone"], p["x"], p["y"]] = p
    with sqlite3.connect(args.database.resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.row_factory = sqlite3.Row
        # The chest loot handler deactivates ordinary chests after an open.
        # Veins have multiple opens; non-consumable chests may restock in place.
        one_use = {t["entry"]: t["name"] for t in db.execute("""
            SELECT * FROM gameobject_template t WHERE type=3 AND data3=1 AND data4<=1 AND data5<=1
              AND patch=(SELECT MAX(patch) FROM gameobject_template WHERE entry=t.entry AND patch<=10)""")}
        limits = dict(db.execute("SELECT entry,max_limit FROM pool_template WHERE 10 BETWEEN patch_min AND patch_max"))
        # Template pools and nested/mixed pools have additional constraints.
        # A direct pool must contain ordinary placements of just this object.
        complicated = {p for row in db.execute("SELECT pool_id,mother_pool FROM pool_pool") for p in row}
        for table in ("pool_creature", "pool_creature_template", "pool_gameobject_template"):
            complicated.update(p for p, in db.execute(f"SELECT DISTINCT pool_entry FROM {table} WHERE 10 BETWEEN patch_min AND patch_max"))
        complicated.update(p for p, in db.execute("""
            SELECT p.pool_entry FROM pool_gameobject p JOIN gameobject g USING(guid)
            WHERE 10 BETWEEN p.patch_min AND p.patch_max AND 10 BETWEEN g.patch_min AND g.patch_max
            GROUP BY p.pool_entry HAVING COUNT(DISTINCT g.id)>1 OR MAX(p.chance)>0 OR MAX(p.flags)>0"""))
        template_pooled = {k for k, in db.execute("SELECT id FROM pool_gameobject_template WHERE 10 BETWEEN patch_min AND patch_max")}
        entries = defaultdict(list)
        for g in db.execute("""
            SELECT g.*, p.pool_entry AS pool FROM gameobject g
            LEFT JOIN pool_gameobject p ON p.guid=g.guid AND 10 BETWEEN p.patch_min AND p.patch_max
            WHERE g.map IN (0,1) AND 10 BETWEEN g.patch_min AND g.patch_max AND g.spawn_flags=0
              AND g.spawntimesecsmin>0 AND g.spawntimesecsmax>=g.spawntimesecsmin
              AND g.guid NOT IN (SELECT guid FROM game_event_gameobject)
              AND g.guid NOT IN (SELECT guid FROM gameobject_requirement) ORDER BY g.guid"""):
            key = g["id"]
            if (key in points and key not in template_pooled and key in one_use and
                    one_use[key] == objects.get(str(key), {}).get("name") and
                    not objects[str(key)].get("gathering")):
                entries[key, g["map"]].append(g)
    groups, candidates = [], []
    for key, pins in sorted(points.items()):
        for (zone, x, y), pin in sorted(pins.items()):
            b = bounds.get(zone)
            if not b or b["map"] not in (0, 1) or pin.get("instanceEntrance"):
                continue
            width, height = b["maxY"] - b["minY"], b["maxX"] - b["minX"]
            north, west = b["maxX"] - height*y/100, b["maxY"] - width*x/100
            nearby = [(math.hypot(g["position_x"] - north, g["position_y"] - west), g)
                      for g in entries[key, b["map"]]]
            nearby = [(dist, g) for dist, g in nearby if dist <= 175 and
                      (pin.get("z") is None or abs(g["position_z"] - pin["z"]) <= 175)]
            anchors = [g for dist, g in nearby if dist <= 3 and
                       (pin.get("z") is None or abs(g["position_z"] - pin["z"]) <= 3)]
            if len(anchors) != 1:
                continue
            anchor = anchors[0]
            slots = []
            for _, g in nearby:
                exact = g["guid"] == anchor["guid"]
                slots.append({"guid": g["guid"], "zone": zone, "z": g["position_z"],
                              "x": x if exact else 100 * (b["maxY"] - g["position_y"])/width,
                              "y": y if exact else 100 * (b["maxX"] - g["position_x"])/height})
            groups.append({"origin": {**pin, "z": anchor["position_z"]}, "slots": slots, "returnReachable": True})
            candidates.append((key, zone, x, y, {g["guid"]: g for _, g in nearby}))
    encoded = json.dumps({"zones": zones, "groups": groups}).encode()
    result = subprocess.run(["node", str(ROOT / "scripts/loot-camps.mjs"), str(args.catalog / "terrain.bin")],
                            input=encoded, stdout=subprocess.PIPE, check=True)
    count = 0
    with args.out.open("w", encoding="utf-8", newline="") as out:
        writer = csv.writer(out, lineterminator="\n")
        writer.writerow(FIELDS)
        for (key, zone, x, y, rows), guids in zip(candidates, json.loads(result.stdout), strict=True):
            reached = [rows[k] for k in guids]
            timers = {(g["spawntimesecsmin"], g["spawntimesecsmax"]) for g in reached}
            pools = Counter(g["pool"] for g in reached)
            fixed = pools.pop(None, 0)
            if len(timers) != 1 or any(p in complicated or not limits.get(p) for p in pools):
                continue
            slots = fixed + sum(min(n, limits[p]) for p, n in pools.items())
            # Pool caps are optimistic local capacity. The live box may be at
            # another position in the same pool; these are never guaranteed pins.
            lo, hi = timers.pop()
            writer.writerow((key, zone, x, y, slots, (lo + hi)/2, int(bool(pools))))
            count += 1
    print(f"Wrote {count} mapped one-use chest camps to {args.out}")


if __name__ == "__main__":
    main()
