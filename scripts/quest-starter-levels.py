"""Export quest-starting items and matching level, class, race, profession and standing requirements from two Forever clients."""
import argparse
import csv
import json
from pathlib import Path


def read_starters(path, quests, races):
    records = {}
    with path.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            quest = int(row["StartQuestID"])
            if quest not in quests:
                continue
            record = [quest, int(row["RequiredLevel"])]
            gates = {}
            classes = int(row["AllowableClass"])
            if classes not in (-1, 32767):
                gates["classes"] = classes
            low, high = (int(row[f"AllowableRace_{word}"]) & 0xffffffff for word in (0, 1))
            if low != 0xffffffff or high != 0xffffffff:
                mask = low | high << 32
                gates["races"] = [race for race, bit in races.items() if mask & (1 << bit)]
            if skill := int(row["RequiredSkill"]):
                gates["skill"] = [skill, int(row["RequiredSkillRank"])]
            if faction := int(row["MinFactionID"]):
                minimums = [-42000, -6000, -3000, 0, 3000, 9000, 21000, 42000]
                gates["standing"] = [faction, minimums[int(row["MinReputation"])]]
            if gates:
                record.append(gates)
            records[int(row["ID"])] = record
    return records


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("earlier", type=Path, help="Earlier ItemSparse CSV from the Forever client")
    parser.add_argument("later", type=Path, help="Later ItemSparse CSV from the Forever client")
    parser.add_argument("--quests", type=Path, default=root / "public/data/forever/quests.json")
    parser.add_argument("--out", type=Path, default=root / "src/core/questStarterLevels.json")
    args = parser.parse_args()
    quests = {q["id"] for q in json.loads(args.quests.read_bytes())}
    meta = json.loads(args.quests.with_name("meta.json").read_bytes())
    # The two Skyborne factions use PlayableRaceBit 32 and 33 in the client.
    races = {race["id"]: {95: 32, 96: 33}.get(race["id"], race["id"] - 1) for race in meta["races"]}
    first, last = (read_starters(path, quests, races) for path in (args.earlier, args.later))
    matched = {item: value for item, value in last.items() if first.get(item) == value}
    rows = [f'  "{item}": {json.dumps(value)}' for item, value in sorted(matched.items())]
    args.out.write_bytes(("{\n" + ",\n".join(rows) + "\n}\n").encode())
    print(f"{len(matched)} matching items. {len(first.keys() | last.keys()) - len(matched)} differences withheld.")
