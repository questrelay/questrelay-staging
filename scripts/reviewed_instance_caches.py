"""Quest-specific ways to obtain loot from dungeon objects that need activation."""


def apply(quest, raw):
    qid = quest["id"]
    objectives = {o["target"]: o for o in quest["objectives"]}
    if qid == 1221:
        # Mebok's three supplies are on the table in Ratchet, outside RFK.
        for item in (5880, 5897, 6684):
            objectives[item]["beforeDungeon"] = True
        objectives[5876].update(
            itemAction="Have the gopher dig up Blueleaf Tubers",
            instruction="Read the Snufflenose Owner's Manual. In Razorfen Kraul, use the Crate With Holes "
                        "near the tubers to summon a Snufflenose Gopher. Target it and use the Snufflenose "
                        "Command Stick, then loot the tuber it digs up. Repeat until you have six.",
        )
    elif qid == 4123:
        objectives[11309].update(
            instanceArea=1584, itemAction="Open the Secret Safe for the Heart of the Mountain",
            instruction="Pool 12 Relic Coffer Keys across the group. Dark Iron dwarves in Blackrock Depths drop them. "
                        "Open all twelve coffer doors in the Black Vault, defeat Watchman Doomgrip and the constructs, "
                        "then loot the Heart of the Mountain from the Secret Safe.",
        )
    elif qid == 4867:
        objectives[12712].update(
            instanceArea=1583, itemAction="Summon Urok Doomhowl for Warosh's Mojo",
            instruction="In Lower Blackrock Spire, take the Roughshod Pike from the pike stand and loot Omokk's Head "
                        "from Highlord Omokk. Use the head at Urok's Tribute Pile, fight through the ogre waves, "
                        "then defeat Urok Doomhowl and loot Warosh's Mojo.",
        )
    elif qid == 5526:
        assert raw["source_item_id"] == 18539
        quest.update(itemOnAccept=18539, orderedObjectives=True)
        objectives[18540].update(
            actionTitle="Seal the Felvine Shard in the Reliquary of Purity", assemblyParts=[18539], actionItems=[18539],
            exchangeInput={"id": 18501, "perItem": 1, "instanceArea": 10027,
                           "action": "Defeat Alzzin the Wildshaper and collect a Felvine Shard",
                           "instruction": "Defeat Alzzin the Wildshaper in Dire Maul East, then pick up a Felvine Shard beside the vine."},
        )
    elif qid in (5518, 5519):
        # Freeing Knot creates his cache, but also removes the suit quest's recipient.
        tannin = objectives[18240]
        tannin.update(
            itemAction="Collect Ogre Tannin from the basket",
            instruction="Loot the Ogre Tannin Basket upstairs from Knot Thimblejack in Dire Maul North. "
                        "Bring the materials back to Knot before freeing him.",
            locations=[p for p in tannin["locations"] if p.get("sourceId") == 179499],
        )
        if qid == 5519:  # The repeat is a Method 0 material exchange.
            quest["instantTurnIn"] = True
    elif qid in (5525, 7429):  # Method 0: presenting the key frees Knot immediately.
        quest.update(instantTurnIn=True, dismissesDungeonContact=True)
    elif qid == 7632 and quest["start"]["id"] == 18703:
        quest["start"].update(
            afterDungeonEncounter="Defeat Majordomo Executus's guards in Molten Core to make him surrender "
                                  "and reveal the Cache of the Firelord.",
            instruction="Open the Cache of the Firelord. If you receive the Ancient Petrified Leaf, use it to begin the quest. "
                        "Otherwise try again after a raid reset.",
        )
    elif qid == 8578:
        objectives[20951]["instruction"] = ("Defeat Molten Core enemies such as Molten Giants and Lava Annihilators "
                                             "and loot Narain's Scrying Goggles when they drop.")
