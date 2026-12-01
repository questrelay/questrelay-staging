"""Check Forever item-source IDs against VMaNGOS reference-loot pointers.

python scripts/loot_reference_aliases.py FOREVER_SQLITE VMANGOS_SQLITE

The reviewed signatures let ordinary builds work from Forever alone. Rerun
the cross-check after updating either database to find new or retired cases.
"""
import argparse
import math
import sqlite3
from collections import defaultdict
from functools import lru_cache
from pathlib import Path


# (actual item ID, source kind, source ID, imported fraction). A negative
# mincountOrRef makes this a roll on another table. The imported fraction
# belongs to that roll. A new observation or a changed rate stays reviewable.
ALIASES = {
    (1016, "object", 180662, .1), (1017, "object", 180685, .1),
    (1018, "object", 180751, .1), (1018, "object", 180901, .1),  # Floating Wreckage variants
    (2043, "npc", 10819, .2),  # Baron Bloodbane: reference 2043, not Ring of Forlorn Spirits
    (12000, "object", 179703, 1.),  # Cache of the Firelord: reference 12000, not Limb Cleaver
}


def is_reference_alias(row):
    return row["sources"] == "pfquest" and (row["item_id"], row["from_type"], row["from_id"], row["chance"]) in ALIASES


def inspect_aliases(forever, world):
    def loot(table):
        entries = defaultdict(list)
        for key, item, count, chance in world.execute(
            f"SELECT entry, item, mincountOrRef, ChanceOrQuestChance FROM {table}"
        ):
            entries[key].append((item, count, abs(chance) / 100))
        return entries

    tables = {kind: loot(kind + "_loot_template") for kind in
              ("creature", "skinning", "pickpocketing", "gameobject", "reference")}
    pointer_ids = {item for table in tables.values() for entries in table.values() for item, count, _ in entries if count < 0}
    links = defaultdict(set)
    # Check every historical variant. If any version can legitimately yield
    # the item directly, through a reference, or via skinning/pickpocketing,
    # this audit has insufficient evidence to remove the source.
    for npc, corpse, skin, theft in world.execute("SELECT entry, loot_id, skinning_loot_id, pickpocket_loot_id FROM creature_template"):
        links["npc", npc].update((kind, key) for kind, key in
                                 (("creature", corpse), ("skinning", skin), ("pickpocketing", theft)) if key)
    for obj, key in world.execute("SELECT entry, data1 FROM gameobject_template WHERE type IN (3, 25) AND data1 > 0"):
        links["object", obj].add(("gameobject", key))

    @lru_cache(None)
    def item_rolls(kind, key, item):
        pending = [(kind, key)]
        visited = set()
        alias_rates = set()
        while pending:
            table = pending.pop()
            if table in visited:
                continue
            visited.add(table)
            for label, count, rate in tables[table[0]].get(table[1], ()):
                if label == item and count > 0:
                    return True, set()
                if count < 0:
                    pending.append(("reference", -count))
                    if label == item:
                        alias_rates.add(rate)
        return False, alias_rates

    checked = 0
    implicated = set()
    needs_review = []
    for item, kind, source, chance, evidence in forever.execute("""
            SELECT item_id, from_type, from_id, chance, sources FROM m_item_source WHERE from_type IN ('npc', 'object')"""):
        checked += 1
        if item not in pointer_ids:
            continue
        rates = set()
        for table, key in links.get((kind, source), ()):
            real, pointers = item_rolls(table, key, item)
            if real:
                break
            rates.update(pointers)
        else:
            if not rates:
                continue
            signature = (item, kind, source, chance)
            if evidence == "pfquest" and chance is not None and any(math.isclose(chance, r) for r in rates):
                implicated.add(signature)
            else:
                needs_review.append((signature, evidence, sorted(rates)))
    return checked, implicated, needs_review


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("forever", type=Path)
    parser.add_argument("world", type=Path)
    args = parser.parse_args()
    with sqlite3.connect(args.forever.resolve().as_uri() + "?mode=ro", uri=True) as forever, \
         sqlite3.connect(args.world.resolve().as_uri() + "?mode=ro", uri=True) as world:
        checked, implicated, needs_review = inspect_aliases(forever, world)
    print(f"{checked} creature/object sources checked; {len(implicated)} reference-ID aliases")
    if implicated != ALIASES or needs_review:
        raise SystemExit(f"New: {sorted(implicated - ALIASES)}; retired: {sorted(ALIASES - implicated)}; additional evidence: {needs_review}")


if __name__ == "__main__":
    main()
