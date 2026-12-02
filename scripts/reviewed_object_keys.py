"""Reviewed item locks on static game objects present in Forever.

The object->lock links are the patch-10 VMaNGOS gameobject_template fields
as read by GameObjectInfo::GetLockId. Key IDs and lockpicking thresholds are
also present in the Forever client Lock table, build 1.60.1.70862.
https://wago.tools/db2/Lock?build=1.60.1.70862
"""

# These are incidental loot tables, not repeatable freely opened chests.
# They consume a key per opening. A held key cannot guarantee a random gem.
INCIDENTAL_CHESTS = {
    2039: 3745,                              # Hidden Strongbox / Rune of Opening
    3642: 5020, 152608: 5020, 152618: 5020,  # Kolkar's Booty
    142184: 9249,                            # Captain's Chest
    180690: 21762, 180691: 21761,             # AQ coffers have GO_FLAG_LOCKED
    181287: 23055,                           # Frozen Rune / Word of Thawing
}

# An item issued on acceptance opens all matching objects for the quest.
# Mapping the actual target avoids applying a tool requirement to unrelated work.
ISSUED = {
    553: (3710, {1768, 1769, 1770}, "Charge the Rod of Helcular at the flame."),
    849: (5021, {3644}, "Use the Explosive Stick of Gann on the Bael Modan Flying Machine."),
    868: (5059, {5058}, "Use the Digging Claw on the Silithid Mounds for the eggs. Return the claw with the eggs."),
    957: (5338, {16393}, "Destroy the Ancient Moonstone Seal at the Ancient Flame in Ameth'Aran."),
    1038: (5521, {5520}, "Unlock Velinde's Locker with her key. Take the journal and return it with the key."),
    1197: (5868, {5869}, "Use the Filled Etched Phial on the Ancient Brazier and recover the Cloven Hoof."),
    3449: (10445, {10563, 10564, 10565, 10566}, "Use the Drawing Kit on the rune to make its rubbing."),
    3463: (10515, {149025, 149030, 149031, 149032}, "Use the Torch of Retribution on the brazier inside the tower."),
    4734: (12286, {175124}, "In the Upper Blackrock Spire Rookery, freeze a Rookery Egg with the Eggscilloscope Prototype."),
    5245: (12891, {12896, 12897, 12898, 12899}, "Use Jaron's Pick at the Highborne Relic Fragment and take the piece."),
    5901: (15042, {15043}, "Use the Empty Termite Jar on termite mounds in Plaguewood. Bring the jar and 100 termites back."),
    5903: (15042, {15043}, "Use the Empty Termite Jar on termite mounds in Plaguewood. Bring the jar and 100 termites back."),
}


def apply(quest, row, spawns):
    qid = quest["id"]
    objectives = {o["target"]: o for o in quest["objectives"]}
    if qid in ISSUED:
        tool, targets, instruction = ISSUED[qid]
        assert row["source_item_id"] == tool
        quest["itemOnAccept"] = tool
        if qid in (868, 1038, 5901, 5903):
            quest["requiredParcel"] = tool
        for target in targets:
            obj = objectives[target]
            obj.update(requiredTool=tool, instruction=instruction)
            if qid in (868, 5901, 5903):
                # The quest and the mound loot tables establish the action.
                # Preserve measured yields on the known pins. Incidental nearby
                # combat sightings do not establish that the corpses drop it.
                eggs = qid == 868
                mounds = (3685,) if eggs else (177464, 178804)
                obj.update(itemAction="Dig up Silithid Eggs" if eggs else "Gather Plagueland Termites from mounds",
                           locations=[p for p in obj["locations"] if p.get("source") == "object" and p.get("sourceId") in mounds])
    elif qid == 498:
        for target, name in ((1721, "Drull"), (1722, "Tog'thar")):
            objectives[target]["pickLock"] = {"rank": 100, "action": f"Pick the lock on {name}'s shackles"}
    elif qid == 1182:
        objectives[5852]["pickLock"] = {"rank": 160, "action": "Pick Cozzle's Footlocker for the Fuel Regulator Blueprints"}
    elif qid in (717, 793):
        assert row["source_item_id"] == 4640
        quest["itemOnAccept"] = 4640
    elif qid in (779, 795):
        for obj in objectives.values():
            obj["requiredTool"] = 4640
    elif qid == 2841:
        objectives[9153]["instruction"] = ("Defeat Mekgineer Thermaplugg for Thermaplugg's Safe Combination, "
                                          "then use it on his safe for the Rig Blueprints. Return both to Nogg.")
    elif qid == 4735:
        # Freezing an egg and extracting it are different casts. Tinkee gives
        # the player the Eggscilloscope on 4734's turn-in; 4735 issues the module.
        assert row["source_item_id"] == 12287
        quest["itemOnAccept"] = quest["requiredParcel"] = 12287
        obj = objectives[175124]
        obj.update(type="item", target=12241, name="Collected Dragon Egg", amount=8, requiredTool=12144, actionItems=[12287],
                   itemAction="Freeze and collect Rookery Eggs",
                   locations=[{**p, "source": "object", "sourceId": 175124} for p in obj["locations"]],
                   instruction="In the Upper Blackrock Spire Rookery, freeze each egg with your Eggscilloscope "
                               "and use the Collectronic Module on it. Collect eight dragon eggs.")
    elif qid == 830:
        start = quest["start"]
        assert start["id"] == 4881
        start["chestKey"] = {"item": 4882, "pickRank": 100, "holder": 3192,
                             "locations": [{**p, "source": "npc", "sourceId": 3192, "chance": 1}
                                           for p in spawns["npc", 3192] if p["zone"] == 14]}
        start["instruction"] = "Open Benedict's Chest atop Tiragarde Keep and use the Aged Envelope."
