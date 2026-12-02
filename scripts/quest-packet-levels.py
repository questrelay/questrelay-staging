"""Recover missing quest levels for item objectives from agreeing Forever client packets."""
import argparse
import csv
import json
import sqlite3
from collections import defaultdict
from pathlib import Path


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packets", type=Path, help="Directory containing BUILD/quests.enUS.json")
    parser.add_argument("database", type=Path)
    parser.add_argument("--quests", type=Path, default=root / "public/data/forever/quests.json")
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("forever-loot-quest-levels.csv"))
    args = parser.parse_args()
    required = {q["id"] for q in json.loads(args.quests.read_bytes()) if any(o["type"] == "item" for o in q["objectives"])}
    with sqlite3.connect(args.database.resolve().as_uri() + "?mode=ro", uri=True) as db:
        missing = {i: (name, minimum) for i, name, minimum in db.execute(
            "SELECT id,name,min_level FROM m_quest WHERE level IS NULL AND min_level > 0") if i in required}
    observations = defaultdict(lambda: defaultdict(set))
    files = sorted(args.packets.glob("*/quests.enUS.json"))
    if not files:
        raise ValueError("No English Forever quest packets")
    for file in files:
        for key, packet in json.loads(file.read_bytes())["quests"].items():
            quest = int(key)
            if quest in missing and packet.get("title") == missing[quest][0] and packet.get("level") is not None:
                observations[quest][packet.get("minLevel"), packet["level"]].add(file.parent.name)
    with args.out.open("w", newline="", encoding="utf-8") as output:
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(("quest", "minimum", "level", "build"))
        for quest, values in sorted(observations.items()):
            if len(values) != 1:
                continue
            ((minimum, level), builds), = values.items()
            if len(builds) >= 2 and minimum == missing[quest][1] and minimum < level <= 60:
                writer.writerow((quest, minimum, level, max(builds)))
