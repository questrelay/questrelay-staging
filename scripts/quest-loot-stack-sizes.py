"""Record single-unit quest drops from a patch-10 Classic VMaNGOS SQLite world.

Regenerate against the shipped Forever catalog after updating the reference world.
Missing pairs leave the quantity distribution unknown. Source fractions still come
from Forever. This reference only supplies the maximum number in each successful roll.
"""
import argparse
import json
import sqlite3
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("--out", type=Path, default=ROOT / "src/core/questUnitDrops.json")
    args = parser.parse_args()
    data = ROOT / "public/data/forever"
    quests = json.loads((data / "quests.json").read_text(encoding="utf-8"))
    items = json.loads((data / "items.json").read_text(encoding="utf-8"))
    required = {o["target"] for q in quests for o in q["objectives"] if o["type"] == "item" and o.get("target")}
    required.update(q["sourceItem"] for q in quests if q.get("sourceItem"))
    pairs = {(i, s["id"]) for i in required for s in items.get(str(i), {}).get("sources", [])
             if s["type"] == "npc" and 0 < s["chance"] <= 1 and s.get("locations") and not s.get("skinningSkill")}
    with sqlite3.connect(args.database.resolve().as_uri() + "?mode=ro", uri=True) as db:
        # Exclude reference-table items conservatively: a separate referenced
        # roll could add a second unit to the same corpse.
        rows = db.execute("""
            WITH singles AS (
                SELECT entry, item FROM creature_loot_template
                WHERE 10 BETWEEN patch_min AND patch_max
                    AND item NOT IN (SELECT item FROM reference_loot_template WHERE 10 BETWEEN patch_min AND patch_max)
                GROUP BY entry, item
                HAVING count(*) = 1 AND min(mincountOrRef) = 1 AND max(maxcount) = 1
            ), latest AS (
                SELECT entry, max(patch) AS patch FROM creature_template WHERE patch <= 10 GROUP BY entry
            )
            SELECT s.item, c.entry FROM singles s JOIN creature_template c ON c.loot_id = s.entry
                JOIN latest l ON c.entry = l.entry AND c.patch = l.patch
        """)
        verified = defaultdict(set)
        for item, npc in rows:
            if (item, npc) in pairs:
                verified[item].add(npc)
    lines = [f'  "{i}": ' + json.dumps(sorted(npcs), separators=(",", ":"))
             for i, npcs in sorted(verified.items())]
    args.out.write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8")
    print(f"{sum(map(len, verified.values()))} NPC/item pairs across {len(verified)} quest items")


if __name__ == "__main__":
    main()
