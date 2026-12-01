"""Items created by using a quest-supplied tool at a spell focus.

The Forever quest's provided item and output match VMaNGOS item_template spells
with effect 24 (create item) and requiresSpellFocus. The pickup markers below
are the Forever map markers inside the corresponding focus's cast radius.
Some marker IDs differ between the two worlds, even at the same coordinates.
"""

# quest: (supplied item, quest counter, Forever map marker, player instruction)
FOCUS_ITEMS = {
    921: (5185, 5184, 19549, "Fill the Crystal Phial at the Shadowglen Moonwell"),
    929: (5619, 5639, 19550, "Fill the Jade Phial at the Starbreeze Moonwell"),
    933: (5621, 5645, 19551, "Fill the Tourmaline Phial at the Pools of Arlithrien"),
    992: (8584, 8585, 144052, "Use the Untapped Dowsing Widget at the Sandsorrow Watch pool"),
    1534: (7767, 7770, 107047, "Fill the Empty Blue Waterskin at the Ruins of Stardust fountain"),
    1535: (7766, 7769, 107046, "Fill the Empty Brown Waterskin at the quilboar watering hole"),
    1536: (7768, 7771, 107045, "Fill the Empty Red Waterskin at the Tarren Mill well"),
    1861: (7207, 7206, 174794, "Fill Jennea's Flask at the base of the Mirror Lake waterfall"),
    1944: (7269, 7268, 174797, "Fill Deino's Flask at the Xavian waterfall"),
    3883: (11132, 11131, 174793, "Use the Scraping Vial in a Gorishi hatchery chamber"),
    4201: (11412, 11413, 165678, "Fill Nagmara's Vial at the Golakka Hot Springs"),
    4441: (11682, 5646, 138498, "Fill Eridan's Vial at the Temple of the Moon fountain"),
    4505: (12566, 12567, 148501, "Fill the Hardened Flasket at the Jadefire satyrs' moonwell"),
    4762: (12350, 12349, 175371, "Fill the Empty Sampling Tube below the Cliffspring waterfall"),
    4812: (14338, 14339, 174795, "Fill the Empty Water Tube at the Auberdine moonwell"),
    5157: (12922, 12907, 176184, "Fill the Empty Canteen at the moonwell in Jaedenar"),
    5247: (16974, 16973, 178224, "Fill the Empty Water Vial at the Dire Pool in Eldreth Row"),
    5801: (14644, 14645, 4004, "Use the Skeleton Key Mold and two Thorium Bars at the Fire Plume Ridge lava lake"),
    5802: (14644, 14645, 4004, "Use the Skeleton Key Mold and two Thorium Bars at the Fire Plume Ridge lava lake"),
    6122: (15844, 15845, 19463, "Fill the Cliffspring Falls Sampler at the cave mouth"),
    6127: (15842, 15843, 19464, "Fill the Dreadmist Peak Sampler at the summit pool"),
    7029: (17693, 17696, 178907, "Fill the Coated Cerulean Vial at the orange crystal pool"),
    7041: (17693, 17696, 178907, "Fill the Coated Cerulean Vial at the orange crystal pool"),
    7383: (18152, 18151, 19552, "Fill the Amethyst Phial at the Oracle Glade moonwell"),
}


def apply(quest, row):
    if quest["id"] == 3568:
        # Each guaranteed item in Box of Empty Vials has its own casting spell
        # and focus. Filled vials and unused empty vials can coexist in the bags.
        box = 10695
        if row["source_item_id"] != box:
            raise ValueError("Recheck the supplied box for Seeping Corruption")
        contents = []
        for index, marker in enumerate((152598, 152604, 152605, 152606), start=1):
            tool = 10686 + index
            contents.append({"id": tool, "count": 1})
            objective = next(o for o in quest["objectives"] if o["target"] == 10690 + index)
            points = [p for p in objective["locations"] if p.get("sourceId") == marker and p.get("source") == "object"]
            if not points:
                raise ValueError(f"Recheck the tide pool for vial {index}")
            objective.update(itemAction=f"Fill Empty Vial #{index} at tide pool #{index}",
                             actionItems=[tool], consumesActionItem=True, locations=points)
        quest.update(itemOnAccept=box, suppliedBundle={"id": box, "contents": contents})
        return
    record = FOCUS_ITEMS.get(quest["id"])
    if not record:
        return
    tool, item, marker, title = record
    objective = next(o for o in quest["objectives"] if o["target"] == item and o["type"] == "item")
    points = [p for p in objective["locations"] if p.get("sourceId") == marker and p.get("source") == "object"]
    if row["source_item_id"] != tool or not points:
        raise ValueError(f"Recheck the supplied tool or spell focus for quest {quest['id']}")
    quest["itemOnAccept"] = tool
    objective.update(itemAction=title, actionItems=[tool], locations=points)
    if item == 17696:
        # The pool and orange entry trigger 3133 are on Kalimdor, outside map 349.
        # Both factions must prepare the vial before using it on the vines inside.
        objective.update(beforeDungeon=True, instruction="Enter the caverns from the Valley of Spears and follow the orange crystals. Fill the vial before crossing the instance portal.")
        quest["dungeonPortal"] = {"zone": 405, "x": 35.94, "y": 64.58, "z": 75.71}
    if item == 14645:
        # The spell Forging (18711) consumes the mold and two Thorium Bars.
        objective["assemblyParts"] = [12359, 12359, tool]
    else:
        objective["consumesActionItem"] = True
