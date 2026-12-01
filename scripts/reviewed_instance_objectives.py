"""Forever quest instructions that locate a specific action inside an instance.

Evidence: https://nether.wowhead.com/forever/tooltip/quest/<quest ID>.
The area identifies the instance. No indoor coordinates are inferred.
"""

STEPS = {
    # quest ID, objective index: instance area, directions
    (1144, 1): (491, "Escort Willix from his cage to the Razorfen Kraul exit."),
    (2240, 1): (1337, "Read Baelog's Journal and explore the hidden chamber in Uldaman."),
    (2904, 1): (721, "Escort Kernobee to the Clockwerk Run exit in Gnomeregan."),
    (2936, 1): (1176, "Read the Tablet of Theka in Zul'Farrak."),
    (3525, 1): (722, "Escort Belnistrasz to the idol and protect him through the ritual."),
    (4729, 1): (1583, "Use the cage on a Bloodaxe Worg Pup inside Blackrock Spire."),
    (4771, 2): (2057, "Place Dawn's Gambit in the Viewing Room in Scholomance."),
    (5282, 1): (2017, "Use Egan's Blaster on spectral citizens, then on each freed soul in Stratholme."),
    (5384, 1): (2057, "Place the Blood of Innocents in the porch brazier and defeat Kirtonos."),
    (7029, 1): (2100, "Use the Filled Cerulean Vial on the vines and defeat the emerging Noxxious Scions."),
    (7029, 2): (2100, "Fill the Coated Cerulean Vial at the orange crystal pool in Maraudon."),
    (7041, 1): (2100, "Use the Filled Cerulean Vial on the vines and defeat the emerging Noxxious Scions."),
    (7041, 2): (2100, "Fill the Coated Cerulean Vial at the orange crystal pool in Maraudon."),
    (7046, 1): (2100, "Assist Celebras the Redeemed through the ritual, then speak with him."),
    (7067, 1): (2100, "Read the Pariah's Instructions and obtain the Amulet of Union in Maraudon."),
    (7509, 1): (2159, "Temper the blade in Onyxia's breath, then drive it into her corpse."),
    (7647, 1): (2057, "Use the Divination Scryer in the Great Ossuary and defeat the spirits and Darkreaver to reclaim the charger's soul."),
    (8945, 1): (2017, "Rescue Ysida Harmon from Baron Rivendare in Stratholme."),
    (92401, 1): (16611, "Investigate Edward Heartweaver's disappearance inside the Ruins of Lordaeron."),
    (92753, 1): (1581, "Plant the supplied explosives near the hidden forge inside the Deadmines."),
    (96800, 1): (796, "Retrieve The Lost Magic of the Runemasters inside the Scarlet Monastery."),
    (97196, 1): (722, "Recover the Coldbringer's Eye inside Razorfen Downs."),
}

def apply(quest):
    for objective in quest["objectives"]:
        key = (quest["id"], objective["i"])
        if key in STEPS:
            area, directions = STEPS[key]
            objective["instanceArea"] = area
            objective["instruction"] = directions
            if key in ((7029, 2), (7041, 2)):
                # Upstream linked this vial to an outdoor Desolace map point.
                objective["locations"] = []
            if key in ((5282, 1), (8945, 1), (92753, 1)):
                objective["type"] = "trigger"
