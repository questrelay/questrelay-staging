"""Find additional quest farm sites witnessed by Forever players near a mapped spawn."""
import argparse
import csv
import json
import math
import re
import sqlite3
from collections import defaultdict
from pathlib import Path
from reviewed_local_loot import CORPSE_WAYPOINTS, corpse_locations


def main():
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recordings", type=Path)
    parser.add_argument("database", type=Path)
    parser.add_argument("--catalog", type=Path, default=root / "public/data/forever")
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("forever-quest-corpse-camps.csv"))
    args = parser.parse_args()
    def read(name):
        return json.loads((args.catalog / (name + ".json")).read_bytes())

    quests, items, npcs = read("quests"), read("items"), read("npcs")
    maps = {z["map"]["id"]: z for z in read("zones") if (z.get("map") or {}).get("bounds")}
    eligible = defaultdict(set)
    for quest in quests:
        for objective in quest["objectives"]:
            if objective["type"] != "item" or any(objective.get(k) for k in
                    ("itemAction", "manualAction", "instanceArea", "summonQuest", "bagContainer", "supplierQuest")):
                continue
            eligible[quest["id"], objective["target"]].update(
                p["sourceId"] for p in objective["locations"] if p.get("source") == "npc" and not p.get("skinningSkill"))
    mapped = defaultdict(set)
    with sqlite3.connect(args.database.resolve().as_uri() + "?mode=ro", uri=True) as db:
        for npc, zone, x, y, z in db.execute("""SELECT entity_id,zone_id,x,y,z FROM m_spawn
                WHERE entity_type='npc' AND instr(','||sources||',', ',questie,') > 0
                AND x BETWEEN 0 AND 100 AND y BETWEEN 0 AND 100"""):
            mapped[npc, zone].add((round(x, 2), round(y, 2), z))
    sources = {(int(item), s["id"]): s for item, data in items.items() for s in data["sources"]
               if s["type"] == "npc" and not s.get("skinningSkill") and
               (s["chance"] or s.get("observedLoot") or s.get("documentedLoot"))}
    candidates = defaultdict(list)
    zone_scales = {}
    quest_drops, witnessed = set(), 0
    files = sorted((args.recordings / "data/wowf").glob("*/loot.json"))
    if not files:
        raise ValueError("No Forever loot recordings")
    for path in files:
        data = json.loads(path.read_bytes())
        if data["format"] != 3 or data["meta"]["product"] != "wowf":
            raise ValueError(f"Unexpected loot format in {path}")
        for key, window in data["sources"].items():
            match = re.fullmatch(r"npc:(\d+)\|quest", key)
            if not match:
                continue
            npc = int(match[1])
            for quest, bucket in window.get("quests", {}).items():
                for item, drop in bucket.get("items", {}).items():
                    qid, iid = int(quest), int(item)
                    if (qid, iid) not in eligible or not drop.get("drops") or not drop.get("quantity") or drop.get("shared"):
                        continue
                    if window.get("items", {}).get(item, {}).get("shared"):
                        continue
                    quest_drops.add((qid, iid, npc))
                    # Positions belong to the entire source bucket. If even one
                    # window lacked this quest or this drop, we cannot locate it.
                    if bucket["windows"] != window["windows"] or drop["drops"] != window["windows"]:
                        continue
                    for pos in window.get("positions", []):
                        zone = maps.get(pos.get("uiMap"))
                        if not zone:
                            continue
                        b, zid = zone["map"]["bounds"], zone["id"]
                        x, y = pos.get("mapX"), pos.get("mapY")
                        if (b["map"] != pos.get("instance") or x is None or y is None or
                                not (0 <= x <= 1 and 0 <= y <= 1)):
                            continue
                        width, height = b["maxY"] - b["minY"], b["maxX"] - b["minX"]
                        if math.hypot(b["maxX"] - height*y - pos.get("worldX", math.inf),
                                      b["maxY"] - width*x - pos.get("worldY", math.inf)) > 1:
                            continue
                        witnessed += 1
                        record, source = npcs.get(str(npc), {}), sources.get((iid, npc))
                        if (npc not in eligible[qid, iid] or record.get("rank") not in (0, 1) or
                                record.get("requiresSummon") or record.get("eventControlledRespawn")):
                            continue
                        # A quest-only drop can have a witnessed source without a global loot table.
                        # Base NPC pins carry a sighting count. Excluding appended corpse alternatives
                        # keeps the result reproducible when run against an already enriched catalog.
                        if source:
                            pins = source["locations"]
                        else:
                            pins = [p for p in record["locations"] if p.get("count")]
                            if (iid, npc) in CORPSE_WAYPOINTS:
                                pins += corpse_locations(CORPSE_WAYPOINTS[iid, npc])
                        existing = [p for p in pins if p["zone"] == zid and p.get("area", zid) == zid]
                        if not existing or not mapped[npc, zid]:
                            continue
                        lx, ly = round(x*100, 2), round(y*100, 2)
                        def distance(px, py):
                            return math.hypot((px-lx)*width/100, (py-ly)*height/100)
                        sx, sy, sz = min(mapped[npc, zid], key=lambda p: (distance(*p[:2]), p[:2], p[2] or 0))
                        error = distance(sx, sy)
                        if error > 40 or any(math.hypot((sx-p["x"])*width/100, (sy-p["y"])*height/100) <= 250 for p in existing):
                            continue
                        # Keep height only if this point identifies a single floor.
                        heights = {p[2] for p in mapped[npc, zid] if p[:2] == (sx, sy)}
                        zone_scales[zid] = (width/100, height/100)
                        candidates[qid, iid, npc, zid].append((error, path.parent.name, lx, ly, sx, sy,
                                                               sz if len(heights) == 1 else None))
    rows = []
    for key, observations in sorted(candidates.items()):
        dx, dy = zone_scales[key[3]]
        selected = []
        for _, build, lx, ly, x, y, z in sorted(observations, key=lambda p: p[:6]):
            if any(math.hypot((x-a)*dx, (y-b)*dy) <= 175 for a, b in selected):
                continue
            selected.append((x, y))
            rows.append((*key, x, y, z, build, lx, ly))
    with args.out.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(("quest", "item", "npc", "zone", "x", "y", "z", "build", "loot_x", "loot_y"))
        writer.writerows(rows)
    print(f"{len(quests)} quests screened across {len(files)} builds, {len(quest_drops)} recorded quest/item/NPC "
          f"combinations, {witnessed} position samples from item-bearing windows, {len(rows)} additional sites for "
          f"{len({r[0] for r in rows})} quests")


if __name__ == "__main__":
    main()
