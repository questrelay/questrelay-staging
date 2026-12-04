"""Outdoor quest fights that require a separate summoning interaction while a quest is active."""

# Outdoor sightings of these creatures are the results of summons. They must
# never turn into freely available camps for their incidental loot.
SUMMONED_NPCS = {314, 1494, 1514, 1946, 2757, 2759}

# The active parent's Forever quest text and the following hand-ins document
# the trigger. Spawn coordinates are read from the object or NPC used by the
# player, so the activation and the subsequent fight share a waypoint.
# https://www.wowhead.com/forever/quest=254/digging-through-the-dirt
# https://www.wowhead.com/forever/quest=349/stranglethorn-fever
# https://www.wowhead.com/forever/quest=410/the-dormant-shade
# https://www.wowhead.com/forever/quest=409/proving-allegiance#comments
# https://www.wowhead.com/forever/quest=431/candles-of-beckoning
# https://www.wowhead.com/forever/quest=619/enticing-negolash
# https://www.wowhead.com/forever/quest=779/seal-of-the-earth
# https://www.wowhead.com/forever/quest=795/seal-of-the-earth
SUMMONS = {
    253: (254, ("object", 51708), 10),
    348: (349, ("npc", 1449), 33),
    409: (410, ("object", 1557), 85),
    717: (779, ("object", 2933), 3),
    793: (795, ("object", 2933), 3),
    8554: (619, ("object", 2289), 33),
}
SEAL = "Place the three runestones in the Seal of the Earth to release Blacklash and Hematus."
ACTIVATIONS = {
    254: "Dig through Eliza's Grave Dirt and open the coffin to summon Eliza.",
    349: "Give Witch Doctor Unbagwa 10 Gorilla Fangs to start the summoning. Defend him until Mokk arrives.",
    410: "Light the Candle of Beckoning on Lillith's Dinner Table to summon Lillith Nefara.",
    619: "Place 10 Barbecued Buzzard Wings and 5 Junglevine Wine in the Ruined Lifeboat to summon Negolash.",
    779: SEAL, 795: SEAL,
}
# Fixed quest-loot sources in the Forever database. For Smotts' Cutlass,
# the drop fraction is observed while questing, not a guaranteed rate.
# https://www.wowhead.com/forever/item=3935/smotts-cutlass
LOOT_FIGHTS = {
    2382: (314, "Eliza", 1),
    2797: (1514, "Mokk the Savage", 1),
    3935: (1494, "Negolash", 0.9669),
    4615: (2757, "Blacklash", 1),
    4645: (2759, "Hematus", 1),
}


def apply_quest(quest, spawns):
    qid = quest["id"]
    if qid == 431:
        quest["end"]["instruction"] = "Take a Candle of Beckoning from the crate beside Gunther Arcanus."
        return
    if qid in ACTIVATIONS:
        quest["end"]["instruction"] = ACTIVATIONS[qid]
        if qid == 619:
            quest.update(activeParent=8554, instantTurnIn=True, xp=0)
        if qid in (779, 795):
            for obj in quest["objectives"]:
                obj["instruction"] = "Use the Sign of the Earth at the matching pillar."
        return
    if qid not in SUMMONS:
        return
    # The retired Captain's Cutlass (615) also lists 8554 as its successor.
    if qid == 8554 and 615 not in quest["preAny"]:
        quest["preAny"].append(615)
    helper, anchor, zone = SUMMONS[qid]
    points = [point for point in spawns[anchor] if point["zone"] == zone]
    if not points:
        raise ValueError(f"Missing summon site {anchor} for quest {qid}")
    for obj in quest["objectives"]:
        if qid == 409 and obj["type"] == "creature" and obj["target"] == 1946:
            obj.update(summonQuest=helper, requiredTool=3080, supplierQuest=431, locations=points,
                       instruction="Defeat Lillith Nefara when she appears at the table.")
        elif obj["type"] == "item" and obj["target"] in LOOT_FIGHTS:
            npc, name, chance = LOOT_FIGHTS[obj["target"]]
            obj.update(summonQuest=helper, itemAction=f"Defeat {name} and loot {obj['name']}",
                       locations=[{**p, "source": "fight", "sourceId": npc, "chance": chance} for p in points])
            if qid == 8554:
                obj["instruction"] = "Wait by the lifeboat for Negolash to approach from the water."
