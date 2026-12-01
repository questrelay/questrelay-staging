"""Forever loot corrections from the item, quest and map reviews in docs/wowhead-*.csv."""

import csv
from pathlib import Path

# The first relic starts the quest and is delivered. Each follow-up supplies
# a different item with the same name. Blizzard's October 8 Forever notes
# (forum topic 2360696) and the Provided objectives on quests 98823/98824
# confirm the handoff after Excavation Site: Wetlands.
TITAN_RELIC_STARTERS = {95664: 270866, 95810: 270865}
TITAN_RELIC_DELIVERIES = {98823: 287958, 98824: 287959}


# For these items a plain NPC link describes an interaction, a merchant, a
# quest handoff or a container. Keep any independently witnessed corpse loot.
NON_KILL_ITEMS = {
    2686, 2894, 3372, 8523, 4808, 11751, 11752, 11753, 15924,
    3913, 6435, 7134, 7867, 9284, 9330, 9365, 9438, 9440, 9441,
    9593, 9594, 9595, 9596, 9597, 11230, 11522, 11947, 11949,
    11954, 12648, 12649, 12847, 7675, 7737, 4904, 6993, 7083,
    11243, 12293, 13546, 16742, 21158, 21160, 21161, 286200,
    286201, 286202, *range(19813, 19822),
}
CONTRADICTED_MOBS = {
    209778: {334, 435, 436, 615, 4065, 4462, 4464, 214519},  # Blackrock Summoners
    277917: {216854},  # Freewind Post Wyvern, outside Stonetalon
    254378: {251247},  # manticores are not shrieklings
    264693: {250287, 259433},  # Tarnished instead of Scarlet Crusaders
}


def contradicted_kill_link(item, npc):
    return item in NON_KILL_ITEMS or npc in CONTRADICTED_MOBS.get(item, ())


def apply_reviewed_loot(item_sources, items, item_names):
    for item in NON_KILL_ITEMS | CONTRADICTED_MOBS.keys():
        item_sources[item] = [s for s in item_sources[item] if s["type"] != "npc" or s["chance"]
                              or s.get("observedLoot") or not contradicted_kill_link(item, s["id"])]

    # Punctured Voodoo Dolls are class-specific random finds from these two
    # Jinxed Hoodoo Pile loot tables, both mapped inside Zul'Gurub.
    for item in range(19813, 19822):
        for pile in (180228, 180229):
            source = next((s for s in item_sources[item] if s["type"] == "object" and s["id"] == pile), None)
            if source is None:
                item_sources[item].append({"type": "object", "id": pile, "chance": 0, "randomLoot": True})
            elif not source["chance"]:
                source["randomLoot"] = True

    with Path(__file__).with_name("forever-reviewed-drops.csv").open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            item, npc = int(row["item"]), int(row["npc"])
            if item not in items:
                items[item] = {"id": item, "name": row["item_name"], "item_level": int(row["item_level"] or 0) or None,
                               "required_level": int(row["required_level"] or 0) or None, "class": None,
                               "subclass": None, "start_quest": None}
                item_names[item] = row["item_name"]
            source = next((s for s in item_sources[item] if s["type"] == "npc" and s["id"] == npc), None)
            if source is None:
                source = {"type": "npc", "id": npc, "chance": 0}
                item_sources[item].append(source)
            source["documentedLoot"] = True
            if row["sampled"]:
                reported = int(row["looted"]) / int(row["sampled"])
            elif row["displayed_percent"]:
                reported = float(row["displayed_percent"]) / 100
            else:
                continue
            source["reportedChance"] = round(reported, 8)
            # The table denominator includes kills without the quest and may
            # include progressive loot. It cannot predict eligible quest kills.
            if row["quest_item"] == "no" and not source["chance"]:
                source["chance"] = source["reportedChance"]
