"""Questie creature entries that track actions on living NPCs in the Forever client."""

PRIEST_GARMENTS = {5621: 12429, 5624: 12423, 5625: 12427, 5648: 12430, 5650: 12428}
CAPITAL_TOURS = {93739, 93963}
GREAT_OUTDOORS = {95998, 96101, 96604, 96605, 96606, 96607, 96608}
OWL_POSTS = {
    270418: "Cenarion Hold depths entrance", 270419: "Darnassus Bank",
    270420: "Craftsman's Terrace Inn", 270421: "City Gate",
}


def apply(quest, spawns):
    qid = quest["id"]
    # The introductory Alliance errands give the Symbol. The resurrection
    # errands cast spell 8593 using it (Classic quest_template and Forever text).
    if qid in (1779, 1781):
        quest["itemOnAccept"] = 6866
    if qid == 94435 and len(quest["rewardItems"]) == 1 and quest["rewardItems"][0]["id"] == 6866:
        # The sole reward is Danitha's Symbol, as confirmed by the following quest.
        quest["rewardItems"][0]["choice"] = False
    for obj in quest["objectives"]:
        target, name = obj["target"], obj["name"]
        if qid in (498, 1140) and obj["type"] == "object" and obj["text"]:
            obj["actionTitle"] = obj["text"]
        if qid == 3463 and name == "Sentry Brazier" and obj["text"]:
            direction = obj["text"].split(" ")[0].lower()
            obj["actionTitle"] = f"Light the {direction} tower brazier"
        if qid == 95165 and name == "Cannon Ammunition" and obj["text"]:
            ship = obj["text"].split(" ")[0].lower()
            obj["actionTitle"] = f"Plant the charge on the {ship} ship"
        if qid == 98067 and target in OWL_POSTS:
            post = OWL_POSTS[target]
            quest["itemOnAccept"] = 279378
            obj.update(type="use", name=post, requiredTool=279378,
                       actionTitle=f"Place a Sentinel Owl at the {post}",
                       instruction="Use the Lunar Pendant at the marked location.")
        if qid == 92643:
            quest["orderedObjectives"] = True
            if target == 255013:
                obj.update(type="trigger", name="Find the secluded house in Shen'dar Highlands",
                           text="Find the secluded house in Shen'dar Highlands")
            elif target == 253372:
                obj.update(type="use", name="Find the Al'Aketh Turncoat", actionTitle="Inspect the Dead Cultist inside the house",
                           locations=[{**p, "source": "interact", "sourceId": target} for p in obj["locations"]])
        if (qid, target) in ((1783, 6177), (1786, 6172), (94438, 257663)):
            obj.update(type="use", actionTitle=f"Resurrect {name}",
                       instruction=f"Use the Symbol of Life on {name}, then speak with them promptly.",
                       exchangeInput={"id": 6866, "perItem": 1},
                       locations=[{**p, "source": "interact", "sourceId": target} for p in obj["locations"]])
            if qid == 94438:
                # The quest explicitly directs a player who loses it to Danitha.
                obj["exchangeInput"].update(action="Ask Danitha Morr for a replacement Symbol of Life",
                                             locations=[{**p, "source": "interact", "sourceId": 246378}
                                                        for p in spawns.get(("npc", 246378), []) if p["zone"] == 85])
            else:
                obj["supplierQuest"] = 1789 if qid == 1783 else 1790
        if (qid, target) == (90902, 259377):
            obj.update(type="use", name="Injured Deathguard healed", actionTitle="Heal Injured Deathguards with Holy Light",
                       instruction="Cast Holy Light on injured deathguards until the quest log credits five.",
                       locations=[{**p, "source": "interact", "sourceId": target} for p in obj["locations"]])
        if qid == 94489:
            # Forever's first quest-log counter is the seven wounded druids.
            # Each is healed by interacting, as reported by players on the quest page.
            if target == 258134:
                obj.update(i=1, type="use", name="Injured Druids healed", actionTitle="Heal the injured druids",
                           instruction="Interact with each of the seven injured druids inside the Nightfang Den.",
                           locations=[{**p, "source": "interact", "sourceId": npc}
                                      for npc in (258134, 258137, 258138, 258275, 258277, 258288, 258289)
                                      for p in spawns.get(("npc", npc), []) if p["zone"] == 16593])
            elif target == 258130:
                obj.update(i=2, type="use", name="Find Jorel Windsinger", actionTitle="Find Jorel Windsinger",
                           instruction="Find Jorel Windsinger inside the Nightfang Den.",
                           locations=[{**p, "source": "interact", "sourceId": target} for p in obj["locations"]])
        if qid in GREAT_OUTDOORS and target == 460003:
            # Each text asks for its own giver's campfire. The same object ID occurs in all seven zones.
            obj.update(actionTitle="Sit by the campfire until you gain Boosted Rest",
                       locations=[p for p in obj["locations"] if p["zone"] == quest["start"]["zone"]])
        if (qid, target) == (452, 2060):
            # The Forever row groups all nine elites (2060–2068) under Smithers.
            # Four waves follow acceptance; the level-15 mayor is in the last one.
            # https://www.wowhead.com/classic/quest=452/pyrewood-ambush#comments
            quest["orderedObjectives"] = True
            obj.update(type="trigger", target=None, name="Aid Faerleia in killing the Pyrewood Council",
                       actionTitle="Defend Deathstalker Faerleia", followNpc=True, eventMinutes=4,
                       eventCombatLevel=15, groupRecommended=True, locations=[],
                       instruction="Stay with Faerleia inside the building through all four waves. Defeat "
                                   "Lord Mayor Morrison and the last councilmen, then check the quest log.")
        if (qid, target) == (5561, 4700):
            # Both the Forever objective and its log counter specify five kodos. The
            # three eligible NPCs are in m_quest_objective.extra and each follows separately.
            # https://www.wowhead.com/classic/quest=5561/kodo-roundup#comments
            quest.update(orderedObjectives=True, itemOnAccept=13892)
            obj.update(type="use", name="Kodos Tamed", amount=5, actionTitle="Tame and return kodos",
                       instruction="Use the Kodo Kombobulator on one aged, dying or ancient kodo. Lead it back to "
                                   "Smeed at Scrabblescrew's Camp, then inspect the kodo when he asks. Repeat for each remaining kodo.",
                       requiredTool=13892, returnEachTo={key: quest["end"][key] for key in ("zone", "x", "y")},
                       locations=[{**p, "source": "interact", "sourceId": npc} for npc in (4700, 4701, 4702)
                                  for p in spawns.get(("npc", npc), []) if p["zone"] == 405])
        if obj["type"] != "creature":
            continue
        if quest["name"].startswith("Camping 101: ") and name and quest["objectivesText"].startswith(
                (f"Speak with {name} ", f"Speak with the {name} ")):
            obj["type"] = "talk"
            if quest["requiredSkill"]:
                # Skill 1 opens the quest. The trainer's first campsite recipe needs skill 20.
                # https://worldofwarcraft.blizzard.com/en-gb/news/24301516
                obj.update(requiredSkillValue=20, instruction="Reach skill 20 in this profession before speaking to the trainer.")
        elif qid in CAPITAL_TOURS:
            # Both client lists begin with obtaining the instructions for the ensuing visits.
            quest["orderedObjectives"] = True
            obj["type"] = "talk"
            if obj["i"] == 1:
                obj["actionTitle"] = f"Get the instructions from {name}"
        elif PRIEST_GARMENTS.get(qid) == target and target is not None:
            # The objective text and client counter agree for all five race variants.
            obj.update(type="use", actionTitle=f"Heal and fortify {name}",
                       instruction="Cast Lesser Heal (Rank 2), then Power Word: Fortitude on the same target.")
        elif (qid, target) == (2460, 3401):
            # https://www.wowhead.com/classic/guide/rogue-class-quests-classic-wow
            obj.update(type="use", actionTitle="Return Shenthul's salute",
                       instruction="Wait for Shenthul to salute, then target him and type /salute.")
        elif (qid, target) == (2755, 7790):
            obj.update(type="talk", actionTitle="Watch Orokk Omosh perform the Dance of Joy")
        elif (qid, target) == (2992, 8022):
            obj.update(type="talk", actionTitle="Wait for Thadius Grimshade to finish his divination")
        elif (qid, target) == (99108, 10721):
            # The Forever text calls for three wins. The published credit row lists
            # one event, so let the player's live log confirm when it is finished.
            # https://www.wowhead.com/forever/quest=99108/sparring-match
            obj.update(type="use", name="Player Duels won or Novice Warriors defeated",
                       actionTitle="Spar with Novice Warriors", eventCombatLevel=6,
                       instruction="Enter the arena in Bloodhoof Village. The quest asks for three wins against "
                                   "Novice Warriors or other players. Continue until your quest log shows completion.")
        if obj["type"] == "use":
            obj["locations"] = [{**p, "source": "interact", "sourceId": target} for p in obj["locations"]]

    if qid == 94489:
        quest["objectives"].sort(key=lambda obj: obj["i"])
    if qid == 98386:
        # The Forever client lists the spiders first and six eggs second; the Questie
        # object row has no quantity and precedes the creature entry in the merged table.
        # https://nether.wowhead.com/forever/tooltip/quest/98386
        for obj in quest["objectives"]:
            if obj["target"] == 505:
                obj.update(i=1, type="creature", amount=12)
            elif obj["target"] == 673101:
                obj.update(i=2, name="Tarantula Egg destroyed", amount=6, actionTitle="Destroy Tarantula Eggs")
        quest["objectives"].sort(key=lambda obj: obj["i"])
