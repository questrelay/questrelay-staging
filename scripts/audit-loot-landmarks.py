"""Compare named quest landmarks with outdoor item-source pins on Forever maps.

Map overlays delimit an exploration-label hit box, not a boundary on where an
item can drop. Output rows are leads for manual review, never automatic fixes.
"""
import argparse
import csv
import json
import math
import re
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("database", type=Path, help="Factoruide forever.sqlite")
    args.add_argument("packets", type=Path, help="EG Link folder containing build/quests.enUS.json files")
    args.add_argument("--data", type=Path, default=Path(__file__).resolve().parents[1] / "public/data/forever")
    args.add_argument("--csv", type=Path, required=True)
    options = args.parse_args()
    db = sqlite3.connect(options.database.resolve().as_uri() + "?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    maps = {m["id"]: m for m in json.loads((options.data / "maps.json").read_bytes()) if m.get("bounds") and m["kind"] == 3}
    landmarks = defaultdict(list)
    for row in db.execute("""
        SELECT DISTINCT X.UiMapID, A.AreaName_lang, O.HitRectLeft, O.HitRectTop, O.HitRectRight, O.HitRectBottom
        FROM client_worldmapoverlay O JOIN client_uimapxmapart X ON X.UiMapArtID=O.UiMapArtID
        JOIN client_areatable A ON A.ID IN (O.AreaID_0,O.AreaID_1,O.AreaID_2,O.AreaID_3)
        WHERE A.ParentAreaID > 0 AND O.HitRectRight > O.HitRectLeft AND O.HitRectBottom > O.HitRectTop
    """):
        map_id, name, left, top, right, bottom = row
        if map_id in maps and name:
            landmarks[name.casefold()].append((maps[map_id], left, top, right, bottom))
    names = re.compile(r"\b(?:" + "|".join(re.escape(n) for n in sorted(landmarks, key=len, reverse=True)) + r")\b", re.I)
    packets = {}
    for file in sorted(options.packets.glob("*/quests.enUS.json")):
        packets.update(json.loads(file.read_bytes())["quests"])
    if not packets:
        raise SystemExit("No enUS quest packets found at " + str(options.packets))
    instructions = dict(db.execute("SELECT id,objectives_text FROM m_quest"))
    counts = Counter()
    reviews = []
    for quest in json.loads((options.data / "quests.json").read_bytes()):
        counts["quests"] += 1
        quest_id = quest["id"]
        packet = packets.get(str(quest_id), {})
        prose = " ".join(filter(None, (packet.get("objectivesText") or instructions.get(quest_id), packet.get("description"))))
        places = {m[0].casefold() for m in names.finditer(prose)}
        for obj in quest["objectives"]:
            if obj["type"] != "item":
                continue
            counts["item objectives"] += 1
            pins = [p for p in obj["locations"] if p.get("source") in ("npc", "object", "pickpocket")]
            if not pins or not places:
                continue
            counts["item objectives with named landmarks and source pins"] += 1
            for name in sorted(places):
                boxes = landmarks[name]
                # A named place shared by maps can be meant on either map.
                distances = []
                for m, left, top, right, bottom in boxes:
                    bounds = m["bounds"]
                    for pin in pins:
                        if m["area"] != pin["zone"]:
                            continue
                        px, py = pin["x"] * m["width"] / 100, pin["y"] * m["height"] / 100
                        dx = max(0, px - right, left - px) * (bounds["maxY"] - bounds["minY"]) / m["width"]
                        dy = max(0, py - bottom, top - py) * (bounds["maxX"] - bounds["minX"]) / m["height"]
                        distances.append(math.hypot(dx, dy))
                if distances and min(distances) < 200:
                    continue
                # Require language describing the work near the named landmark.
                # A quest giver frequently mentions their own home or the recipient.
                sentences = [s.strip() for s in re.split(r"[.!?\r\n]", prose) if name in s.casefold() and
                             re.search(r"\b(?:collect|gather|steal|retrieve|search|loot|mine|hunt|slay|kill|find|drop|drops)\b", s, re.I)]
                if not distances:
                    # A cross-zone match is especially ambiguous. Require an
                    # explicit acquisition at the place before any return clause.
                    source_place = re.compile(r"\b(?:at|in|inside|within|around|throughout|from)\s+(?:the\s+)?" +
                                              re.escape(name) + r"\b", re.I)
                    sentences = [s for s in sentences if source_place.search(
                        re.split(r"\b(?:return|deliver|take (?:it|them)|bring (?:it|them)|for|wants you)\b", s, maxsplit=1, flags=re.I)[0])]
                if sentences:
                    reviews.append((quest_id, quest["name"], obj["target"], obj["name"], name,
                                    round(min(distances)) if distances else "different map", " / ".join(sentences)))
    with options.csv.open("w", encoding="utf-8", newline="") as out:
        writer = csv.writer(out)
        writer.writerow(("quest", "title", "item", "item_name", "landmark", "nearest_pin_yards", "quest_text"))
        writer.writerows(sorted(reviews))
    print(dict(counts), len(reviews), "outliers for review")


if __name__ == "__main__":
    main()
