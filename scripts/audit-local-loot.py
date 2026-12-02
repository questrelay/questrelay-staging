"""Audit regional loot, shared object tables, and Classic condition IDs for shipped quest items."""
import argparse
import json
import sqlite3
from collections import Counter, defaultdict
from functools import cache
from pathlib import Path


TABLES = ("creature", "gameobject", "reference", "fishing", "skinning", "pickpocketing", "item",
          "disenchant", "mail")


def required_items(quests, repeatables):
    ids = set()
    for q in quests:
        ids.update(q.get(k) for k in ("sourceItem", "itemOnAccept", "requiredParcel", "requiredWrit", "requiredContactItem"))
        ids.update(q.get("alternateStarterItems", []))
        starter = q.get("start") or {}
        if starter.get("type") == "item":
            ids.add(starter["id"])
        if key := starter.get("chestKey"):
            ids.add(key["item"])
        if bundle := q.get("suppliedBundle"):
            ids.update((bundle["id"], bundle.get("item")))
            ids.update(i["id"] for i in bundle.get("contents", []))
        for objective in q["objectives"]:
            if objective["type"] == "item":
                ids.add(objective["target"])
            ids.update(objective.get(k) for k in ("bagContainer", "requiredTool"))
            ids.add(objective.get("exchangeInput", {}).get("id"))
            ids.update(objective.get("farmTool", {}).get("items", []))
            for field in ("assemblyParts", "actionItems", "summonReagents"):
                ids.update(objective.get(field, []))
    for record in repeatables:
        ids.update(i["id"] for i in record["requiredItems"])
        ids.add(record.get("farm", {}).get("item"))
    ids.discard(None)
    return ids


def audit(forever, classic, quests, repeatables):
    required = required_items(quests, repeatables)
    refs = defaultdict(list)
    for entry, item, amount in classic.execute("""
        SELECT entry,item,mincountOrRef FROM reference_loot_template WHERE patch_min<=10 AND patch_max>=10
    """):
        refs[entry].append((item, amount))

    @cache
    def ref_items(entry):
        items, seen, pending = set(), set(), [entry]
        while pending:
            target = pending.pop()
            if target in seen:
                continue
            seen.add(target)
            for item, amount in refs[target]:
                if amount < 0:
                    pending.append(-amount)
                elif item in required:
                    items.add(item)
        return items

    conditions = {row[0]: row[1:] for row in classic.execute(
        "SELECT condition_entry,type,value1,value2,value3,value4,flags FROM conditions")}

    def leaf_conditions(condition):
        kind, *values, _flags = conditions[condition]
        if kind < 0:
            for child in values:
                if child:
                    yield from leaf_conditions(child)
        else:
            yield condition

    direct, inherited = Counter(), Counter()
    gated_items = defaultdict(set)
    for table in TABLES:
        for item, amount, condition in classic.execute(f"""SELECT item,mincountOrRef,condition_id
              FROM {table}_loot_template WHERE condition_id>0 AND patch_min<=10 AND patch_max>=10"""):
            applied = ref_items(-amount) if amount < 0 else {item}.intersection(required)
            if not applied:
                continue
            (inherited if amount < 0 else direct)[table] += 1
            for leaf in leaf_conditions(condition):
                gated_items[(conditions[leaf][0], leaf)].update(applied)

    # Compare object identities only when both have real Classic chest tables
    # and both records also appear in the Forever source list. An unmatched
    # row is a review candidate; a later version can legitimately change loot.
    object_loot = defaultdict(set)
    for entry, item, amount in classic.execute("""SELECT entry,item,mincountOrRef FROM gameobject_loot_template
            WHERE patch_min<=10 AND patch_max>=10"""):
        if amount < 0:
            object_loot[entry].update(ref_items(-amount))
        else:
            object_loot[entry].add(item)
    templates = {entry: (name.casefold(), loot) for entry, name, loot in classic.execute(
        "SELECT entry,name,data1 FROM gameobject_template WHERE type=3 AND patch<=10 ORDER BY patch")}
    names = {i: name.casefold() for i, name in forever.execute("SELECT id,name FROM m_object WHERE name IS NOT NULL")}
    object_sources = defaultdict(list)
    for item, source, inputs in forever.execute("SELECT item_id,from_id,sources FROM m_item_source WHERE from_type='object'"):
        if item in required and source in templates and templates[source][0] == names.get(source):
            object_sources[item].append((source, inputs))
    aliases = []
    for item, sources in sorted(object_sources.items()):
        matches = defaultdict(list)
        for source, _ in sources:
            name, loot = templates[source]
            if item in object_loot[loot]:
                matches[name].append(source)
        for source, inputs in sources:
            name, loot = templates[source]
            if (matches[name] and object_loot[loot] and item not in object_loot[loot]
                    and set(inputs.split(",")) <= {"pfquest", "questie", "questie_drops"}):
                aliases.append((item, source, sorted(matches[name])))
    return {"questItems": len(required), "directRows": dict(sorted(direct.items())),
            "conditionedReferences": dict(sorted(inherited.items())),
            "conditions": [{"type": kind, "conditionId": leaf, "values": list(conditions[leaf][1:5]),
                            "items": sorted(items)} for (kind, leaf), items in sorted(gated_items.items())],
            "historicalSameNameMismatches": aliases}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("forever", type=Path)
    parser.add_argument("vmangos", type=Path)
    parser.add_argument("--quests", type=Path, default=Path(__file__).resolve().parents[1] / "public/data/forever/quests.json")
    parser.add_argument("--repeatables", type=Path, help="Default: repeatables.json alongside the quests file")
    args = parser.parse_args()
    with sqlite3.connect(args.forever.resolve().as_uri() + "?mode=ro", uri=True) as forever, \
            sqlite3.connect(args.vmangos.resolve().as_uri() + "?mode=ro", uri=True) as classic:
        repeatables = args.repeatables or args.quests.with_name("repeatables.json")
        print(json.dumps(audit(forever, classic, json.loads(args.quests.read_bytes()),
                               json.loads(repeatables.read_bytes())), indent=2))
