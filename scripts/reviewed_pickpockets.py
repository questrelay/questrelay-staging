"""Separate direct quest-item pocket rolls from reported creature loot.

Rebuild the reviewed rates with a Forever snapshot and a Classic world database.
The ordinary extractor reads the result without requiring the Classic database.
"""
import argparse
import json
import sqlite3
from copy import deepcopy
from pathlib import Path

DATA = Path(__file__).with_name("forever-pickpockets.json")
# The quest/item text or Classic references confirm these are obtained by
# picking pockets. The two explicit corpse exceptions below really exist.
POCKET_ITEMS = {8072, 16885, 17124}
CORPSE_EXCEPTIONS = {(16885, 10987), (17124, 2241)}
# Incidental quest supplies with a direct pocket row and no matching corpse
# loot in the reference world. Leave the same items' other sources alone.
INCIDENTAL = {
    929: {7307, 7310}, 1529: {3983, 4420}, 3421: {8766},
    8932: {7037, 8565, 8892, 8893, 8894, 8896, 8898, 8899, 8900, 8904,
           8913, 10469, 10470, 10471, 10472, 10477, 10505, 10997, 11582, 12178, 12179, 15213},
}


def apply_pickpocket_source(sources, row, source, rates):
    item, npc = row["item_id"], row["from_id"]
    if source["type"] != "npc" or (item not in POCKET_ITEMS and npc not in INCIDENTAL.get(item, ())):
        sources.append(source)
        return
    rate = rates.get(str(item), {}).get(str(npc))
    if rate is not None:
        sources.append({"type": "pickpocket", "id": npc, "chance": rate})
    # Questie's undifferentiated creature reports alone cannot make these
    # items kill loot. Keep observed Forever corpses and actual Classic drops.
    evidence = set((row["sources"] or "").split(","))
    if (item, npc) in CORPSE_EXCEPTIONS or evidence - {"questie", "questie_drops", "pfquest"}:
        sources.append(source)


def quest_variants(quest, imported_ids):
    if quest["id"] not in (6701, 8249, 98529):
        return [quest]
    # The reference repeatables explicitly pay zero XP. A missing XP value
    # in the import otherwise assigns the normal 6,600 XP for a level-60 quest.
    quest["xp"] = 0
    if quest["id"] == 6701:
        return [quest]
    for objective in quest["objectives"]:
        if objective.get("target") == 16885:
            objective["instruction"] = "Keep the boxes unopened for Fahrad. Another player can trade you unopened boxes."
    # Forever also has a Rogue version with changed rewards. A synced quest
    # ID establishes which offer this player actually took. The original ID
    # is still present in Forever and its completed history is independent.
    # https://www.wowhead.com/forever/quest=98529/junkboxes-needed
    if quest["id"] == 8249 and 98529 not in imported_ids:
        observed = deepcopy(quest)
        observed.update(id=98529, classes=8, liveOffer="Confirm Fahrad's version of Junkboxes Needed in your quest log.",
                        rewardItems=[], unavailableWhileActive=8249)
        quest["unavailableWhileActive"] = observed["id"]
        return [quest, observed]
    return [quest]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("forever", type=Path)
    parser.add_argument("world", type=Path)
    parser.add_argument("--out", type=Path, default=DATA)
    args = parser.parse_args()
    with sqlite3.connect(args.forever.resolve().as_uri() + "?mode=ro", uri=True) as forever:
        imported = set(forever.execute("SELECT item_id, from_id FROM m_item_source WHERE from_type='npc'"))
    rates = {}
    with sqlite3.connect(args.world.resolve().as_uri() + "?mode=ro", uri=True) as world:
        corpses = set(world.execute("""
            SELECT p.item, c.entry FROM creature_template c JOIN creature_loot_template p ON p.entry=c.loot_id
            WHERE c.patch=(SELECT max(t.patch) FROM creature_template t WHERE t.entry=c.entry AND t.patch<=10)
              AND 10 BETWEEN p.patch_min AND p.patch_max AND p.mincountOrRef>0 AND p.item IN (8072,16885,17124)
        """))
        references = world.execute("""
            SELECT count(*) FROM reference_loot_template WHERE item IN (8072,16885,17124) AND mincountOrRef>0
              AND 10 BETWEEN patch_min AND patch_max
        """).fetchone()[0]
        if corpses != CORPSE_EXCEPTIONS or references:
            raise ValueError("Recheck normal corpse and reference loot for keys, emblems and junkboxes.")
        for item, npc, percent in world.execute("""
            SELECT p.item, c.entry, abs(p.ChanceOrQuestChance) FROM creature_template c
            JOIN pickpocketing_loot_template p ON p.entry = c.pickpocket_loot_id
            WHERE c.patch = (SELECT max(t.patch) FROM creature_template t WHERE t.entry=c.entry AND t.patch<=10)
              AND 10 BETWEEN p.patch_min AND p.patch_max AND p.groupid=0 AND p.condition_id=0
              AND p.mincountOrRef=1 AND p.maxcount=1 AND abs(p.ChanceOrQuestChance)>0
              AND NOT EXISTS (SELECT 1 FROM pickpocketing_loot_template p2
                WHERE p2.entry=p.entry AND 10 BETWEEN p2.patch_min AND p2.patch_max AND p2.mincountOrRef<0)
              AND (SELECT count(*) FROM pickpocketing_loot_template p2
                WHERE p2.entry=p.entry AND p2.item=p.item AND 10 BETWEEN p2.patch_min AND p2.patch_max)=1
            ORDER BY p.item, c.entry
        """):
            if (item, npc) in imported and (item in POCKET_ITEMS or npc in INCIDENTAL.get(item, ())):
                rates.setdefault(item, {})[npc] = round(percent / 100, 8)
    if any(set(rates[item]) != npcs for item, npcs in INCIDENTAL.items()):
        raise ValueError("The reviewed incidental pocket rolls changed. Recheck corpse and pocket tables.")
    args.out.write_text(json.dumps(rates, indent=2) + "\n", encoding="utf-8")
    print(f"{sum(map(len, rates.values()))} direct single-unit pocket rolls across {len(rates)} quest items")


if __name__ == "__main__":
    main()
