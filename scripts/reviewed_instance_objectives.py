"""Forever quest instructions that locate a specific action inside an instance.

Evidence: https://nether.wowhead.com/forever/tooltip/quest/<quest ID>.
The area identifies the instance. No indoor coordinates are inferred.
"""

# These Forever dungeon enemies either have no position or project the instance
# onto Alterac's outdoor map. The quest log and encounter journal place them
# inside the City of Dalaran. Keep actual floor records if the input adds them.
# https://www.wowhead.com/forever/dungeon-journal/city-of-dalaran
DALARAN_RESIDENTS = {246016, 246017, 246020, 246600, 246664, 247001, 247003, 247126}

# Elemental Aid has outdoor contacts for each faction, but both quest texts
# require the Tattered Note from Charlga Razorflank in Razorfen Kraul.
# https://www.wowhead.com/forever/quest=79360/elemental-aid
# https://www.wowhead.com/forever/quest=96264/elemental-aid
OUTDOOR_DUNGEON_QUESTS = {79360: 491, 96264: 491}

# These item/source combinations have documented loot inside the instance.
# Some source IDs also occur outside. Preserve those independent sightings.
INSTANCE_LOOT = {
    (251961, "npc", 246020): 16544, (275997, "npc", 246017): 16544, (275997, "npc", 246664): 16544,
    (270180, "npc", 260808): 16732,
    (274289, "object", 652227): 16919, (274289, "object", 652228): 16919,
}


def loot_locations(item, source, locations, entrances):
    key = (item, source["type"], source["id"])
    area = INSTANCE_LOOT.get(key)
    if area is None or area not in entrances or any(p["area"] == area for p in locations):
        return locations
    return [*locations, {**entrances[area], "instanceEntrance": True}]


def correct_dalaran_spawns(npcs, spawns):
    for npc in DALARAN_RESIDENTS:
        if npc not in npcs:
            continue
        if npcs[npc]["zone_id"] in (None, 36):
            npcs[npc]["zone_id"] = 16544
        key = ("npc", npc)
        spawns[key] = [p for p in spawns.get(key, []) if p["area"] != 36]


STEPS = {
    # quest ID, objective index: instance area, directions
    (1144, 1): (491, "Escort Willix from his cage to the Razorfen Kraul exit."),
    (2240, 1): (1337, "Read Baelog's Journal and explore the hidden chamber in Uldaman."),
    (2904, 1): (721, "Escort Kernobee to the Clockwerk Run exit in Gnomeregan."),
    (2936, 1): (1176, "Read the Tablet of Theka in Zul'Farrak."),
    (3525, 1): (722, "Escort Belnistrasz to the idol and protect him through the ritual."),
    (4282, 1): (1584, "Recover General Angerforge's copy of Marshal Windsor's Lost Information in Blackrock Depths."),
    (4282, 2): (1584, "Recover Golem Lord Argelmach's copy of Marshal Windsor's Lost Information in Blackrock Depths."),
    (4729, 1): (1583, "Use the cage on a Bloodaxe Worg Pup inside Blackrock Spire."),
    (4771, 2): (2057, "Place Dawn's Gambit in the Viewing Room in Scholomance."),
    (5282, 1): (2017, "Use Egan's Blaster on spectral citizens, then on each freed soul in Stratholme."),
    (5384, 1): (2057, "Place the Blood of Innocents in the porch brazier and defeat Kirtonos."),
    (7029, 1): (2100, "Use the Filled Cerulean Vial on the vines and defeat the emerging Noxxious Scions."),
    (7041, 1): (2100, "Use the Filled Cerulean Vial on the vines and defeat the emerging Noxxious Scions."),
    (7046, 1): (2100, "Assist Celebras the Redeemed through the ritual, then speak with him."),
    (7067, 1): (2100, "Read the Pariah's Instructions and obtain the Amulet of Union in Maraudon."),
    (7509, 1): (2159, "Temper the blade in Onyxia's breath, then drive it into her corpse."),
    (7647, 1): (2057, "Use the Divination Scryer in the Great Ossuary and defeat the spirits and Darkreaver to reclaim the charger's soul."),
    (8945, 1): (2017, "Rescue Ysida Harmon from Baron Rivendare in Stratholme."),
    (92401, 1): (16611, "Investigate Edward Heartweaver's disappearance inside the Ruins of Lordaeron."),
    (92456, 1): (16544, "Gather a Fel Infused Blossom inside the City of Dalaran."),
    (92457, 1): (16544, "Defeat Seeking Remnants inside the City of Dalaran."),
    (92457, 2): (16544, "Defeat Saturated Remnants inside the City of Dalaran."),
    (92457, 3): (16544, "Defeat Mana Echoes inside the City of Dalaran."),
    (92458, 1): (16544, "Defeat Shade of the Archmage in the City of Dalaran and loot the Arcane Mote."),
    (92489, 1): (16544, "Defeat Arcanic Enigma inside the City of Dalaran."),
    (92753, 1): (1581, "Plant the supplied explosives near the hidden forge inside the Deadmines."),
    (95646, 1): (16732, "Defeat Highland Horror inside Excavation Site: Wetlands and loot the Horrible Rootcore."),
    (96403, 1): (16919, "Gather eight Dwarven Heirlooms inside the Hall of Thanes."),
    (96800, 1): (796, "Retrieve The Lost Magic of the Runemasters inside the Scarlet Monastery."),
    (96984, 1): (16544, "Defeat Shade of the Archmage in the City of Dalaran and loot the Arcane Mote."),
    (96986, 1): (16544, "Defeat Atrexis the Grave Knight inside the City of Dalaran."),
    (96988, 1): (16544, "Loot Cracked Sentry Cores from Fragmented Sentries and Unstable Sentinels inside the City of Dalaran."),
    (97196, 1): (722, "Recover the Coldbringer's Eye inside Razorfen Downs."),
}

def apply(quest):
    for objective in quest["objectives"]:
        key = (quest["id"], objective["i"])
        if key in STEPS:
            area, directions = STEPS[key]
            objective["instanceArea"] = area
            objective["instruction"] = directions
            if quest["id"] in (95646, 96403):
                objective["locations"] = [p for p in objective["locations"] if p["area"] == area]
            if key in ((5282, 1), (8945, 1), (92753, 1)):
                objective["type"] = "trigger"
