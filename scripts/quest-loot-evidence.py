"""Summarize direct solo corpse loot missing from Factoruide's quest-item sources.

Run with a local EG Link checkout and the Forever SQLite file. See NOTICE.md
for the revision used by the shipped snapshot. Normal data builds run offline.
"""
import argparse
import csv
import json
import re
import sqlite3
import statistics
from collections import Counter, defaultdict
from pathlib import Path


def confirmed_drops(item):
    return item.get("drops", 0) if item.get("quantity", 0) > 0 and not item.get("shared") else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("eg_link", type=Path, help="Root of the EG Link output repository")
    parser.add_argument("database", type=Path, help="Factoruide forever.sqlite")
    parser.add_argument("--quests", type=Path, default=Path(__file__).resolve().parents[1] / "public/data/forever/quests.json",
                        help="Shipped catalog, including objectives restored from the Forever client")
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("forever-loot-observations.csv"))
    args = parser.parse_args()
    with sqlite3.connect(args.database.resolve().as_uri() + "?mode=ro", uri=True) as db:
        quests = defaultdict(set)
        for quest, item in db.execute("""
                SELECT q.id, o.target_id FROM m_quest q JOIN m_quest_objective o ON o.quest_id=q.id
                WHERE o.type='item' AND COALESCE(q.hidden,0)=0 AND COALESCE(q.status,'available') != 'removed'"""):
            quests[item].add(quest)
        # Some Forever quests have no objective rows in the imported database.
        # Their reviewed client quest packets still identify the requested item.
        for quest in json.loads(args.quests.read_bytes()):
            for objective in quest["objectives"]:
                if objective["type"] == "item" and objective.get("target"):
                    quests[objective["target"]].add(quest["id"])
        existing = {(item, npc) for item, npc, rate, sources in db.execute(
            "SELECT item_id,from_id,chance,sources FROM m_item_source WHERE from_type='npc'")
            if (rate or 0) > 0 or "collector" in (sources or "").split(",")}
        npcs = {row[0] for row in db.execute("SELECT id FROM m_npc")}
        located = {r[0] for r in db.execute("""SELECT DISTINCT entity_id FROM m_spawn WHERE entity_type='npc'
                                               AND x BETWEEN 0 AND 100 AND y BETWEEN 0 AND 100""")}
        map_index = json.loads(db.execute("SELECT value FROM app_meta WHERE key='map_index'").fetchone()[0])
        maps = {m["id"]: m for m in map_index if m.get("kind") == 3 and m.get("area") and m.get("bounds")}

    totals = Counter()
    positions = defaultdict(lambda: defaultdict(set))
    files = sorted((args.eg_link / "data/wowf").glob("*/loot.json"))
    if not files:
        raise ValueError("No Forever loot files found")
    for path in files:
        data = json.loads(path.read_bytes())
        if data["format"] != 3 or data["meta"]["product"] != "wowf":
            raise ValueError(f"Unexpected loot format: {path}")
        for key, window in data["sources"].items():
            corpse = re.fullmatch(r"npc:(\d+)(\|quest)?", key)
            if not corpse:
                continue  # Exclude group rolls, skinning, pickpocketing and other special conditions.
            npc = int(corpse[1])
            if npc not in npcs:
                continue
            here = defaultdict(set)
            if npc not in located:
                for p in window.get("positions", []):
                    zone = maps.get(p.get("uiMap"))
                    if not zone or zone["bounds"]["map"] != p.get("instance"):
                        continue
                    x, y = p.get("mapX"), p.get("mapY")
                    if x is None or y is None or not (0 <= x <= 1 and 0 <= y <= 1):
                        continue
                    b = zone["bounds"]
                    world_x = b["max_x"] - y * (b["max_x"] - b["min_x"])
                    world_y = b["max_y"] - x * (b["max_y"] - b["min_y"])
                    # Compare independent coordinate fields before using a
                    # looting position as a waypoint near this creature.
                    if abs(world_x - p.get("worldX", float("inf"))) <= 3 and abs(world_y - p.get("worldY", float("inf"))) <= 3:
                        point = (round(x * 100, 2), round(y * 100, 2))
                        here[zone["area"]].add(point)
            for item_key, entry in window.get("items", {}).items():
                item = int(item_key)
                drops = confirmed_drops(entry)
                if item not in quests or (item, npc) in existing or not drops:
                    continue
                if not corpse[2] and not entry.get("quest"):
                    totals[0, item, npc] += drops
                    if drops == window.get("windows"):
                        for zone, points in here.items():
                            positions[0, item, npc][zone].update(points)
                elif corpse[2]:
                    tagged = entry.get("quest")
                    for quest in quests[item]:
                        bucket = window.get("quests", {}).get(str(quest), {})
                        observation = bucket.get("items", {}).get(item_key)
                        if observation is not None:
                            totals[quest, item, npc] += confirmed_drops(observation)
                            # The recorder attaches positions to the whole window bucket.
                            # Locate the item only when every window contained it
                            # and every position identifies the same outdoor map.
                            maps_seen = {p.get("uiMap") for p in window.get("positions", [])}
                            if (confirmed_drops(observation) == bucket.get("windows") == window.get("windows")
                                    and len(here) == len(maps_seen) == 1):
                                for zone, points in here.items():
                                    positions[quest, item, npc][zone].update(points)
                        elif type(tagged) is int and tagged == quest:
                            totals[quest, item, npc] += drops

    with args.out.open("w", encoding="utf-8", newline="") as dest:
        writer = csv.writer(dest, lineterminator="\n")
        writer.writerow(("quest", "item", "npc", "drops", "locations"))
        for (quest, item, npc), drops in sorted(totals.items()):
            if not drops or (not quest and drops < 2) or (quest and totals[0, item, npc] >= 2):
                continue
            locations = []
            for zone, points in sorted(positions[quest, item, npc].items()):
                center = tuple(statistics.median(axis) for axis in zip(*points))
                x, y = min(sorted(points), key=lambda p: (p[0]-center[0])**2 + (p[1]-center[1])**2)
                locations.append([zone, x, y])
            writer.writerow((quest, item, npc, drops, json.dumps(locations, separators=(",", ":")) if locations else ""))


if __name__ == "__main__":
    main()
