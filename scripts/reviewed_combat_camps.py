"""Forever outdoor enemies whose recorded levels change a quest fight or farm."""

# Exact ID and name from the Forever NPC tooltip, corroborated against kills
# in the same region across EG Link builds through 1.60.1.71139. Each range
# covers the template rather than the potentially shorter range in one capture.
# https://nether.wowhead.com/forever/tooltip/npc/256801 (substitute the ID below)
# https://github.com/JIVESCORP/eg-link-output-wowf/tree/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf
NORMAL_ENEMIES = {
    8581: ("Blood Elf Defender", 51, 53),
    254560: ("Twilight Shadowmancer", 39, 40),
    254566: ("Rowdy Rose", 41, 42),
    254567: ("Terrible Tulip", 41, 42),
    254572: ("Malevolent Marigold", 41, 42),
    255898: ("Murloc Oracle", 38, 39),
    256798: ("Twilight Neophyte", 37, 38),
    256801: ("Murloc Warrior", 40, 41),
    256807: ("Shore Crawler", 39, 40),
    257901: ("Eastsea Buccaneer", 41, 42),
    257910: ("Eastsea Musketeer", 42, 43),
    257915: ("Eastsea Raider", 44, 45),
    257916: ("Eastsea Bombardier", 43, 44),
    259055: ("Wildplains Huntress", 38, 39),
    262119: ("Corporal Adamore", 17, 18),
    262473: ("Cinderscale Whelp", 39, 40),
    262477: ("Cinderscale Warrior", 41, 42),
}


def apply_levels(npcs):
    for npc_id, (name, low, high) in NORMAL_ENEMIES.items():
        npc = npcs.get(npc_id)
        if npc and npc["name"] == name:
            npc.update(min_level=low, max_level=high, rank=0)
