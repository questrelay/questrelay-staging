"""Quest loot tied to particular gathering templates or individual placed chests."""

from object_loot import material_locations


# Each listed build records a solo drop for the specified quest, with all
# corpse windows for that NPC's quest bucket attributed to that quest. Every
# selected UI position matches its recorded world position within one yard.
# Other loot from that NPC cannot inherit an item-specific condition here.
# (item, NPC): (zone, representative witnessed corpse positions)
CORPSE_WAYPOINTS = {
    (266157, 258588): (16591, [(53.76, 81.36), (42.13, 65.96), (43.75, 60.32), (43.29, 53.62)]),  # 94842, 71139
    (280375, 1924): (130, [(58.83, 41.86)]),                 # 98298, 70862
    (274047, 4654): (405, [(36.54, 61.23)]),                # 79361, 70888
    (263972, 256434): (16591, [(37.63, 66.69), (41.9, 64.93), (37.41, 60.37)]),  # 93788, 70938
    (252670, 251245): (16593, [(40.14, 45.81)]),             # 92515, 70959
    (271432, 259267): (16591, [(54.56, 89.26)]),             # 95913, 71139
}


def corpse_locations(record):
    zone, points = record
    return [{"zone": zone, "area": zone, "x": x, "y": y} for x, y in points]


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
        if item in range(12430, 12437):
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
