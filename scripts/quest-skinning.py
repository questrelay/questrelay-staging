"""Identify quest material sources that require skinning in the reference world.

Only label an existing Forever link. A genuine normal corpse drop takes
precedence even when the creature can also be skinned for the same item.
"""
import argparse
import csv
import json
import sqlite3
from collections import defaultdict
from functools import lru_cache
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("forever", type=Path)
    parser.add_argument("classic", type=Path)
    parser.add_argument("--catalog", type=Path, default=Path(__file__).resolve().parents[1] / "public/data/forever")
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("forever-skinning.csv"))
    args = parser.parse_args()
    quests = json.loads((args.catalog / "quests.json").read_bytes())
    required = {o["target"] for q in quests for o in q["objectives"] if o["type"] == "item"}
    required.update(q["sourceItem"] for q in quests)
    required.update(i for q in quests for o in q["objectives"] for i in o.get("assemblyParts", []))
    with sqlite3.connect(args.forever.resolve().as_uri() + "?mode=ro", uri=True) as db:
        # A new collector observation or a source with additional evidence calls
        # for a fresh channel check instead of assuming Classic is definitive.
        candidates = db.execute("""SELECT s.item_id,s.from_id,s.sources,n.name,i.name
                FROM m_item_source s JOIN m_npc n ON n.id=s.from_id JOIN m_item i ON i.id=s.item_id
                WHERE s.from_type='npc' AND s.sources IN ('questie','questie_drops')""").fetchall()
    with sqlite3.connect(args.classic.resolve().as_uri() + "?mode=ro", uri=True) as db:
        npc = {i: (name, corpse, skin) for i, name, corpse, skin in db.execute("""
                SELECT entry,name,loot_id,skinning_loot_id FROM creature_template WHERE patch <= 10 ORDER BY patch""")}
        item_names = dict(db.execute("SELECT entry,name FROM item_template WHERE patch <= 10 ORDER BY patch"))
        corpse_tables = {}
        for table in ("creature", "reference"):
            entries = defaultdict(list)
            for key, item, count in db.execute(f"SELECT entry,item,mincountOrRef FROM {table}_loot_template"):
                entries[key].append((item, count))
            corpse_tables[table] = entries
        skin_rows = defaultdict(dict)
        group_rates = defaultdict(float)
        for key, item, rate, group, low, high, condition in db.execute("""
                SELECT entry,item,ChanceOrQuestChance,groupid,mincountOrRef,maxcount,condition_id
                FROM skinning_loot_template WHERE patch_min <= 10 AND patch_max >= 10"""):
            if group:
                group_rates[key, group] += abs(rate)
            if low > 0 and condition == 0 and rate > 0:
                skin_rows[key][item] = (rate, group, low, high)

    @lru_cache(None)
    def corpse_items(key):
        pending = [("creature", key)]
        seen, items = set(), set()
        while pending:
            table = pending.pop()
            if table in seen:
                continue
            seen.add(table)
            for item, count in corpse_tables[table[0]][table[1]]:
                if count > 0:
                    items.add(item)
                elif count < 0:
                    pending.append(("reference", -count))
        return items

    records = []
    for item, source, evidence, name, item_name in candidates:
        if item not in required or source not in npc:
            continue
        reference_name, corpse, skin = npc[source]
        if reference_name.casefold() != name.casefold() or item_names.get(item, "").casefold() != item_name.casefold():
            continue
        roll = skin_rows[skin].get(item)
        if not roll or item in corpse_items(corpse):
            continue
        rate, group, low, high = roll
        # An overweight group can clip later rolls. Leave its yield unknown.
        mean = "" if group and group_rates[skin, group] > 100.01 else round(rate / 100 * (low + high) / 2, 6)
        records.append((item, source, evidence, mean))
    with args.out.open("w", encoding="utf-8", newline="") as dest:
        writer = csv.writer(dest, lineterminator="\n")
        writer.writerow(("item", "npc", "sources", "mean_per_skin"))
        writer.writerows(sorted(records))
    print(f"{len(records)} skinning-only links across {len({r[0] for r in records})} quest items")


if __name__ == "__main__":
    main()
