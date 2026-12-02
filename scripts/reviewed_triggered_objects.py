"""Quest loot created by an action, boss or timed event in the Classic world.

These objects have no normal positive-timer spawn in the patch-10 reference.
Keep their reported drops, but require a documented way to create the object.
"""

# Object -> source of the activation. A negative gameobject timer on its own
# does not establish what the player must do.
OBJECTS = {
    19021: "Rotting Slime death script 392802 casts Summon Rusty Chest (6464)",
    20920: "Snufflenose Gopher reveals Blueleaf Tuber (6900)",
    21148: "Feast at the Blue Recluse completion script 1271 summons the goblet",
    103574: "Rift Spawn script 649204 casts Create Filled Containment Coffer (9010)",
    103662: "Bolt Charge Bramble (9056) at the Circle of Outer Binding",
    144064: "Summon Gordunni chest (11756) after using Orwin's Shovel",
    164690: "Create Krom'zar's Banner (13965) at the end of Counterattack!",
    173266: "Wooden Outhouse gossip script 238701 spawns Goodsteel's Ledger for 20 seconds",
    175264: "Broodling death scripts 704702/704802/704902 cast Create Broodling Essence (16027)",
    175322: "Emberstrife's Flames of the Black Flight (16054) forge the seal",
    177241: "Araj's Phylactery (18661) appears after defeating the lich",
    178227: "Summon Foulweald Totem Basket (20818) after defending Karang's Banner",
    179501: "Free Knot! in Dire Maul North",
    179564: "King Gordok's tribute encounter in Dire Maul North",
    179697: "Short John Mithril's Gurubashi Arena Booty Run (game_event 16, spell 23176)",
    179703: "Majordomo Executus encounter in Molten Core",
}


def apply(quest, row, spawns):
    qid = quest["id"]
    objectives = {o["target"]: o for o in quest["objectives"]}

    def points(ids, zone, mode, chance=None):
        return [{**point, "source": mode, "sourceId": npc, **({"chance": chance} if chance else {})}
                for npc in ids for point in spawns["npc", npc] if point["zone"] == zone]

    if qid == 1026:
        objectives[5464].update(itemAction="Unlock the Worn Chest for the Iron Shaft",
                                exchangeInput={"id": 5475, "perItem": 1})
        quest["orderedObjectives"] = True
    elif qid == 1027:
        # 75% of slime deaths summon a chest; the chest has a 13% quest roll.
        objectives[5519].update(itemAction="Kill Rotting Slimes and open their Rusty Chests",
                                instruction="Search the chests left by Rotting Slimes at Dor'danil Barrow Den for the Iron Pommel.",
                                locations=points([3928], 331, "npc", 0.75 * 0.13))
    elif qid in (1920, 1960):
        zone, place = (1519, "the Blue Recluse") if qid == 1920 else (1497, "Algernon's shop")
        # The original objective indices still identify the live quest log.
        # Collect both tools from behind this faction's quest giver first.
        for item in (7247, 7308):
            o = objectives[item]
            o.update(itemAction=f"Pick up the {o['name']} behind {quest['start']['name']}",
                     locations=[p for p in o["locations"] if p["zone"] == zone])
        objectives[7292].update(itemAction=f"Capture Rift Spawns at {place}",
                                 instruction="Use the Cantation to reveal a Rift Spawn, weaken it, then use a containment coffer and loot the filled coffer.",
                                 locations=points([6492], zone, "fight"))
        quest["objectives"] = [objectives[i] for i in (7247, 7308, 7292)]
        quest["orderedObjectives"] = True
    elif qid == 4450:
        objectives[11727].update(itemAction="Ask for the ledger at the Wooden Outhouse",
                                 instruction="Speak at the outhouse door, then take Goodsteel's Ledger when it slides out.")
    elif qid == 4726:
        assert row["source_item_id"] == 12284
        quest["itemOnAccept"] = quest["requiredParcel"] = 12284
        objectives[12283].update(requiredTool=12284, itemAction="Zap and defeat broodlings, then collect their essence",
                                  instruction="Use the Draco-Incarcinatrix 900 on a living broodling. Kill it while the effect lasts and collect the essence it leaves.",
                                  locations=points([7047, 7048, 7049], 46, "npc", 1))
    elif qid == 4743:
        assert row["source_item_id"] == 12339
        quest["itemOnAccept"] = 12339
        quest["suppliedBundle"] = {"id": 12339, "contents": [{"id": 12300, "count": 1}, {"id": 12323, "count": 1}]}
        objectives[12324].update(actionItems=[12300], summonReagents=[12323],
                                 itemAction="Weaken Emberstrife and forge the seal with his breath",
                                 instruction="Place the Unforged Seal of Ascension in front of Emberstrife in the Wyrmbog. Use the Orb of Draconic Energy on the weakened drake, breathe on the seal, then collect it.",
                                 locations=points([10321], 15, "fight"))
    elif qid in (105, 211, 5803, 5804):
        # The current Forever quest text places Araj in the center of the city.
        # Earlier patches required four summoning crystals.
        o = objectives[17114 if qid in (105, 211) else 14610]
        o.update(itemAction=f"Defeat Araj the Summoner for {o['name']}",
                 instruction="Defeat the elite lich in central Andorhal and open his fallen phylactery.",
                 locations=points([1852], 28, "npc", 1))
    elif qid == 7838:
        objectives[18706]["manualAction"] = ("Win the Gurubashi Arena chest during Short John Mithril's scheduled "
                                             "arena event. Bring 12 Arena Master trinkets to him.")
