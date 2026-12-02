"""Quest loot tied to particular gathering templates or individual placed chests."""

import csv
from pathlib import Path

from object_loot import material_locations


# Every solo corpse window for the specified NPC and build recorded the
# quest item for the same quest. Each selected map position matches its
# independently recorded world position within one yard.
# Other loot from that NPC cannot inherit an item-specific condition here.
# (item, NPC): (zone, representative witnessed corpse positions)
CORPSE_WAYPOINTS = {
    (280375, 1924): (130, [(58.83, 41.86)]),                 # 98298, 70862
    (274047, 4654): (405, [(36.54, 61.23)]),                # 79361, 70888
    (252670, 251245): (16593, [(40.14, 45.81)]),             # 92515, 70959
}


def corpse_locations(record):
    zone, points = record
    return [{"zone": zone, "area": zone, "x": x, "y": y} for x, y in points]


def add_recorded_quest_camps(quests, npcs):
    """Add corroborated alternative sites to the quest on which the item dropped."""
    quest_by_id = {q["id"]: q for q in quests}
    with Path(__file__).with_name("forever-quest-corpse-camps.csv").open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            qid, item, npc, zone = (int(row[k]) for k in ("quest", "item", "npc", "zone"))
            record = npcs.get(str(npc))
            if not record or record.get("requiresSummon") or record.get("eventControlledRespawn"):
                continue
            for objective in quest_by_id.get(qid, {}).get("objectives", []):
                if objective["type"] != "item" or objective["target"] != item or any(objective.get(k) for k in
                        ("itemAction", "manualAction", "instanceArea", "summonQuest", "bagContainer", "supplierQuest")):
                    continue
                source = next((p for p in objective["locations"] if p.get("source") == "npc" and p["sourceId"] == npc
                               and p["zone"] == zone and p.get("area", zone) == zone and not p.get("skinningSkill")), None)
                if source is None:
                    continue
                point = {"zone": zone, "area": zone, "x": float(row["x"]), "y": float(row["y"])}
                if row["z"]:
                    point["z"] = float(row["z"])
                if not any(p["zone"] == zone and p["x"] == point["x"] and p["y"] == point["y"] for p in record["locations"]):
                    record["locations"].append(point)
                if not any(p.get("sourceId") == npc and p["zone"] == zone and p["x"] == point["x"] and p["y"] == point["y"]
                           for p in objective["locations"]):
                    objective["locations"].append({**point, "source": "npc", "sourceId": npc,
                                                   "chance": source.get("chance", 0), "observedLoot": True})


# Regional gathering templates have distinct loot tables despite sharing names
# with ordinary ore. The classic templates below do not roll the quest item.
VEIN_ALIASES = {
    5075: {1731, 1732, 2055, 103711, 103713},
    11513: {324, 1734, 2040, 2047, 73941, 123309, 123310, 123848,
            150079, 150080, 150081, 150082},
}
# Table 2774 checks the source entry for Lorgalis' manuscript. Each Secret
# Note instead checks an individual spawn GUID, including when it drops from
# the same object entry as another note.
NOTE_SPAWNS = {
    12765: (17201, 31.79, 32.58, 80.82),
    12766: (17199, 33.76, 39.99, 89.19),
    12768: (17200, 39.34, 41.53, 94.63),
}
SOURCE_SCOPE = {5075: "source", 11513: "source", 5359: "source",
                **dict.fromkeys(NOTE_SPAWNS, "spawn")}


def false_alias(row):
    if row["from_type"] != "object":
        return False
    item, source = row["item_id"], row["from_id"]
    providers = set((row["sources"] or "").split(","))
    if source in VEIN_ALIASES.get(item, ()):
        return providers <= {"questie", "pfquest", "questie_drops"}
    other_chest = item == 5359 and source == 176344 or item in NOTE_SPAWNS and source == 13949
    return other_chest and providers <= {"questie", "pfquest", "vmangos"}


def loot_locations(item, source, locations):
    record = CORPSE_WAYPOINTS.get((item, source["id"]))
    if record and source["type"] == "npc":
        return [*locations, *corpse_locations(record)]
    if source["type"] == "object" and source["id"] == 176344 and item in NOTE_SPAWNS:
        _, x, y, z = NOTE_SPAWNS[item]
        return [{"zone": 400, "area": 400, "x": x, "y": y, "z": z, "count": 1}]
    return material_locations(item, locations)


def apply_quest(quest, issued):
    # The proxy creates Agent of Nozdormu for the player being deputized.
    # Only the Agent badge satisfies the creature loot condition.
    if quest["id"] == 8301 and issued == 20402:
        quest["itemOnAccept"] = issued
    for objective in quest["objectives"]:
        if objective.get("type") != "item":
            continue
        item = objective.get("target")
        if quest["id"] == 97047 and item == 216617:
            # Forever recordings 70888 and 71037 show ordinary Opening (6477).
            # Platform landmark: wowhead.com/forever/object=424002/kurzen-supply-crate#comments
            objective["instruction"] = "Inside Kurzen's cave, open the crate on the platform beside Bookie Herod's Strongbox."
        elif item in range(12430, 12437):
            objective["farmTool"] = {"items": [12384], "providers": [[10307, 975]]}
        elif item in (13354, 13356, 13357):
            objective["farmTool"] = {"items": [13370], "providers": [[11056, 5237], [11057, 5238]]}
        elif item == 20384:
            objective["farmTool"] = {"items": [20402]}
        elif item in (12840, 12841, 12843):
            # These five item equips cast an aura with Classic visual 3580
            # and the required ability / usable-while-mounted attribute.
            objective["farmTool"] = {"items": [12846, 13209, 19812, 23206, 23207], "equip": True,
                                     "providers": [[npc, 5401, 5405, 5503] for npc in (10856, 10857, 11536)]}
    if quest["id"] != 2987 or issued != 9466:
        return
    for objective in quest["objectives"]:
        if objective.get("type") == "item" and objective.get("target") == 9463:
            quest["itemOnAccept"] = issued
            objective.update(requiredTool=issued, itemAction="Dig for Gordunni Cobalt",
                             instruction="Use Orwin's Shovel on the blue glows at Gordunni Outpost, then loot the dirt mounds.")
