"""Check quest-provided tools against Classic spell effects and the shipped Forever pins."""
import argparse
import json
import math
import sqlite3
from collections import defaultdict
from pathlib import Path


def rows_by_id(db, table, fields, version, limit):
    return {r["entry"]: r for r in db.execute(
        f"SELECT entry, {', '.join(fields)} FROM {table} WHERE {version} <= ? ORDER BY {version}", (limit,))}


def cast_distance(point, bounds, spawn):
    if not bounds or bounds["map"] != spawn["map"]:
        return math.inf
    x = bounds["maxX"] - point["y"] / 100 * (bounds["maxX"] - bounds["minX"])
    y = bounds["maxY"] - point["x"] / 100 * (bounds["maxY"] - bounds["minY"])
    z = point.get("z", spawn["position_z"])
    return math.dist((x, y, z), (spawn["position_x"], spawn["position_y"], spawn["position_z"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("forever", type=Path, help="Factoruide forever.sqlite")
    parser.add_argument("classic", type=Path, help="VMaNGOS world as SQLite")
    parser.add_argument("--data", type=Path, default=Path(__file__).resolve().parents[1] / "public/data/forever")
    args = parser.parse_args()
    quests = json.loads((args.data / "quests.json").read_bytes())
    maps = {m["area"]: m["bounds"] for m in json.loads((args.data / "maps.json").read_bytes())
            if m.get("area") and m.get("bounds") and m["kind"] == 3}
    with sqlite3.connect(args.forever.resolve().as_uri() + "?mode=ro", uri=True) as db:
        supplied = dict(db.execute("SELECT id, source_item_id FROM m_quest WHERE source_item_id > 0"))
    with sqlite3.connect(args.classic.resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.row_factory = sqlite3.Row
        items = rows_by_id(db, "item_template", [f"spellid_{s}" for s in range(1, 6)], "patch", 10)
        effects = [f"{field}{s}" for s in range(1, 4) for field in ("effect", "effectItemType")]
        reagents = [f"{field}{s}" for s in range(1, 9) for field in ("reagent", "reagentCount")]
        spells = rows_by_id(db, "spell_template", ["requiresSpellFocus", *effects, *reagents], "build", 5875)
        objects = rows_by_id(db, "gameobject_template", ["type", "data0", "data1"], "patch", 10)
        focuses = defaultdict(list)
        for spawn in db.execute("SELECT * FROM gameobject WHERE patch_min <= 10 AND patch_max >= 10"):
            obj = objects.get(spawn["id"])
            if obj and obj["type"] == 8:
                focuses[obj["data0"]].append((spawn, obj["data1"]))
        contents = defaultdict(set)
        for row in db.execute("""SELECT entry, item FROM item_loot_template
                WHERE ChanceOrQuestChance = 100 AND mincountOrRef > 0 AND condition_id = 0
                  AND patch_min <= 10 AND patch_max >= 10"""):
            contents[row["entry"]].add(row["item"])

    count = outdoor = inside = 0
    issues = []
    for q in quests:
        kit = supplied.get(q["id"])
        for tool in ({kit} | contents.get(kit, set())):
            if tool not in items:
                continue
            for slot in range(1, 6):
                spell = spells.get(items[tool][f"spellid_{slot}"])
                if not spell or not spell["requiresSpellFocus"]:
                    continue
                products = {spell[f"effectItemType{s}"] for s in range(1, 4) if spell[f"effect{s}"] == 24}
                for obj in q["objectives"]:
                    if obj.get("target") not in products or obj["type"] != "item":
                        continue
                    count += 1
                    label = f"{q['id']} {q['name']} / {obj['target']} (spell {spell['entry']})"
                    if not (obj.get("itemAction") or obj.get("actionTitle") or obj.get("instruction")):
                        issues.append(f"{label}: missing use instruction")
                    if obj.get("instanceArea") and not obj["locations"]:
                        inside += 1
                        continue
                    for p in obj["locations"]:
                        matches = focuses[spell["requiresSpellFocus"]]
                        # World coordinates are rounded and map pins retain two decimals.
                        if not any(cast_distance(p, maps.get(p["zone"]), spawn) <= radius + 1 for spawn, radius in matches):
                            issues.append(f"{label}: no matching focus in range of {p['zone']} {p['x']}, {p['y']}")
                        outdoor += 1
                    if not obj["locations"]:
                        issues.append(f"{label}: missing cast location")
                    inputs = obj.get("assemblyParts", [])
                    for i in range(1, 9):
                        reagent, needed = spell[f"reagent{i}"], spell[f"reagentCount{i}"]
                        if reagent > 0 and inputs.count(reagent) < needed:
                            issues.append(f"{label}: missing {needed} of reagent {reagent}")
    print(f"{len(quests):,} quests screened, {count} matching item objectives, {outdoor} map pins, "
          f"{inside} instance-only directions, {len(issues)} discrepancies")
    for issue in issues:
        print(issue)
    raise SystemExit(bool(issues))


if __name__ == "__main__":
    main()
