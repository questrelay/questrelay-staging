"""Creature credits for dialogue, inspection, escorts and scripted encounters.

The Forever client and Classic script evidence is in docs/quest-route-validity.md.
Keep real combat and original client indexes when separating stages of a quest.
"""

# VMaNGOS gossip_scripts 1066, 1286, 3884/3885 and 5450/5460. The last four
# Forever-specific conversations have explicit talkTo client objectives.
DIALOGUE = {
    (1950, 6626): ("Beckon to Plucky and ask for the secret phrase",
                   "Target the chicken at the Mirage Raceway and type /beckon. Speak to Plucky in human form."),
    (2954, 7918): ("Question the Stone Watcher of Norgannon", "Follow the Stone Watcher's dialogue to the end at the Uldum Pedestal."),
    (3377, 8436): ("Hear Zamael Lunthistle's story", "Speak with Zamael and follow his dialogue to the end."),
    (5929, 11956): ("Speak with the Great Bear Spirit", "Follow the spirit's dialogue about the nature of the bear."),
    (5930, 11956): ("Speak with the Great Bear Spirit", "Follow the spirit's dialogue about the nature of the bear."),
    (8304, 15170): ("Question Rutgar Glyphshaper", "Ask about Natalia and follow the conversation to the end."),
    (8304, 15171): ("Question Frankal Stonebridge", "Ask about Natalia and follow the conversation to the end."),
    (91209, 246152): ("Report to Shari Stilwell", "Find Shari in Brill to continue your training."),
    (92947, 253576): ("Report to Hyusaa Quickbreeze", "Speak with Hyusaa after dealing with the Al'Aketh."),
    (93926, 252155): ("Check on Peacekeeper Vaaniel", "Inspect the fallen peacekeeper at the western watchtower."),
    (95647, 262681): ("Find Ardin Grassman", "Inside Excavation Site: Wetlands, speak to Ardin on the raised platform near the Relic Guardian."),
}

# Seconds until quest credit in the Classic quest-start script.
WORK = {
    2765: (7802, 41, "Wait for Galvan's ceremony"),
    3321: (7804, 9, "Wait for Trenton Lighthammer to finish his work"),
    3453: (8479, 27, "Wait for Kalaran Windblade to finish the Torch of Retribution"),
    3625: (7802, 5, "Wait for Galvan to forge the weaponry"),
}

# Build 71037 recorded this Bombardier kill during Unchecked Expansion.
# The outdoor map independently places it at 78.2, 34.7.
EASTSEA_BOMBARDIER_COORDINATES = {"x": 78.23, "y": 34.71}


def interact(obj, kind, title, instruction):
    obj.update(type=kind, actionTitle=title, instruction=instruction)
    if kind == "use":
        obj["locations"] = [dict(p, source="interact", sourceId=obj["target"]) for p in obj["locations"]]


def apply(quest, row, spawns):
    qid = quest["id"]
    for obj in list(quest["objectives"]):
        target = obj["target"]
        if obj["type"] not in ("creature", "killcredit"):
            continue
        if (qid, target) == (95122, 257916) and not obj["locations"]:
            # 71037: Bombardier corpse in a window scoped solely to this kill
            # quest. The Forever map corroborates the camp at 78.2, 34.7.
            # A kill waypoint supplies no evidence for a particular item drop.
            obj["locations"] = [{"zone": 16591, "area": 16591, **EASTSEA_BOMBARDIER_COORDINATES}]
        elif (qid, target) in DIALOGUE:
            interact(obj, "talk", *DIALOGUE[qid, target])
            if qid == 95647:
                obj["instanceArea"] = 16732
            if qid == 92947:
                quest["orderedObjectives"] = True
        elif qid in WORK and WORK[qid][0] == target:
            _, seconds, title = WORK[qid]
            obj.update(type="trigger", actionTitle=title, eventMinutes=seconds / 60,
                       instruction="Stay with the quest giver until your quest log credits the event.")
        elif (qid, target) == (4921, 10668):
            interact(obj, "use", "Inspect the corpse of Mankrik's wife",
                     "Examine the Beaten Corpse in the ruined tauren camp south of the Crossroads.")
        elif (qid, target) == (1560, 6015):
            quest["orderedObjectives"] = True
            obj.update(type="trigger", leadFollower=True, actionTitle="Lead Tooga to Torta", name="Lead Tooga to Torta",
                       locations=[dict(p, walkOnly=True) for p in obj["locations"]],
                       instruction="Keep Tooga close as you travel to his wife on the beach south of Steamwheedle Port. "
                                   "Lead him up to Torta and stay for their conversation.")
        elif (qid, target) == (2078, 6669):
            assert row["source_item_id"] == 7442
            quest.update(orderedObjectives=True, itemOnAccept=7442)
            activate = dict(obj, i=2, requiredTool=7442)
            interact(activate, "use", "Insert Gyromast's key into the Threshwackonator",
                     "Speak to the inactive machine and insert the key. Lead it back to Gelkak on the coast.")
            quest["objectives"].insert(0, activate)
            obj.update(actionTitle="Defeat the hostile Threshwackonator at Gelkak",
                       instruction="When the machine reaches Gelkak it turns on you. Defeat it here.",
                       locations=[dict(p, source="fight", sourceId=target, walkOnly=True) for p in quest["end"]["locations"]])
        elif (qid, target) == (1090, 4276):
            quest["orderedObjectives"] = True
            obj.update(type="trigger", actionTitle="Protect Piznik while he mines",
                       instruction="Stay in the Windshear mine with Piznik. Defend him from the attacking waves and speak to him when he finishes.",
                       eventMinutes=5, eventCombatLevel=24, groupRecommended=True)
        elif (qid, target) == (4966, 10720):
            quest["orderedObjectives"] = True
            obj.update(type="trigger", actionTitle="Defend Kanati from the Galak ambush",
                       instruction="Stay beside Kanati after accepting the quest. Defeat the three Galak Assassins and keep him alive.",
                       locations=quest["start"]["locations"], eventCombatLevel=28, groupRecommended=True)
        elif (qid, target) == (4866, 9563):
            quest["orderedObjectives"] = True
            interact(obj, "talk", "Let Ragged John milk the poison",
                     "Return to Ragged John in the Burning Steppes with Mother's Milk still active and ask him to remove it.")
            quest["objectives"].insert(0, {
                "i": 2, "type": "trigger", "target": None, "name": "Receive Mother's Milk", "text": None, "amount": 1,
                "instanceArea": 1583, "eventCombatLevel": 59, "locations": [],
                "instruction": "Engage Mother Smolderweb in Lower Blackrock Spire until she poisons you with Mother's Milk. "
                               "Keep the poison through your return to Ragged John.",
            })
        elif (qid, target) == (6681, 13936):
            # Confirmed Forever letter providers. Historical relationships to
            # rogue trainers are neither drops nor guaranteed dialogue on Forever.
            assert row["source_item_id"] == 17125 and quest["sourceItem"] == 17126
            points = [dict(p, source="dialogue", sourceId=npc) for npc, zone in ((332, 1519), (3401, 1637))
                      for p in spawns["npc", npc] if p["zone"] == zone]
            first = points[0]
            quest["start"] = {key: first[key] for key in ("zone", "area", "x", "y")}
            quest["start"].update(type="item", id=17126, name="Elegant Letter", locations=points,
                                  itemAction="Ask a rogue trainer for the Elegant Letter")
            quest.update(itemOnAccept=17125, requiredParcel=17125)
            obj.update(type="trigger", actionTitle="Pass the Rite of Cunning",
                       instruction="With Detect Traps trained, approach the trapped chest in the tunnel to Ravenholdt Manor. "
                                   "Leave it closed and bring the Seal of Ravenholdt to Fahrad.")
        elif (qid, target) == (8286, 15192):
            # The unlocated second row was a duplicate of the area credit.
            obj.update(type="trigger", name="Discover the Brood of Nozdormu", actionTitle="Find Anachronos at the Caverns of Time",
                       instruction="Approach the entrance until your quest log credits the discovery. Keep clear of the dragon.",
                       locations=[{"zone": 440, "area": 440, "x": 64.6, "y": 50.42}])
            quest["objectives"] = [obj]
        elif (qid, target) == (9165, 16254):
            assert row["source_item_id"] == 22593
            quest.update(liveOffer="Guard Didier offers the writ after his caravan reaches its destination during the Scourge Invasion.",
                         itemOnAccept=22593, requiredParcel=22593, orderedObjectives=True)
            interact(obj, "talk", "Have Field Marshal Chambers sign the writ",
                     "Wait with the caravan for Chambers to arrive. Have him sign the writ before delivering it to Dispatch Commander Metz.")
            obj["requiredTool"] = 22593
        elif (qid, target) == (92528, 254128):
            interact(obj, "use", "Hide behind the wardrobe and listen",
                     "Go upstairs in the inn in northern Falaath Village. Click the wardrobe and stay hidden until the cultists finish talking.")
        elif (qid, target) == (93927, 256966):
            quest["orderedObjectives"] = True
            parts = {o["target"]: o for o in quest["objectives"]}
            note = parts[254871]
            note.update(i=1, actionTitle="Collect and read the Bloody Note", instruction="Pick up the note beside the dead peacekeeper and read it.")
            obj.update(i=2, actionTitle="Defeat Skypriest Aanders at the top of the watchtower")
            quest["objectives"] = [note, parts[263415], parts[263418], obj]
        elif (qid, target) == (95885, 212753):
            assert row["source_item_id"] == 210713
            quest.update(orderedObjectives=True, itemOnAccept=210713)
            stone = next(o for o in quest["objectives"] if o["target"] == 645153)
            stone.update(i=1, name="Willingly offer blood", actionTitle="Offer blood and release the Tortured Soul",
                         requiredTool=210713, instruction="Use the Tortured Soul quest item at the Offering Stone in Beren's Peril.")
            obj.update(i=3, actionTitle="Defeat the released Tortured Soul",
                       instruction="The ritual summons an elite at the stone. Defeat it before reporting back.",
                       locations=[dict(p, source="fight", sourceId=target) for p in stone["locations"]])
            quest["objectives"] = [stone, obj]
        elif (qid, target) == (99411, 277154):
            quest["orderedObjectives"] = True
            interact(obj, "use", "Feed Kyle the Frenzied", "Use Tender Strider Meat near Kyle as he runs through Bloodhoof Village.")
            obj["exchangeInput"] = {"id": 287505, "perItem": 1, "action": "Hunt a plainstrider east of Bloodhoof Village for Tender Strider Meat",
                                    "locations": [dict(p, source="npc", sourceId=npc, documentedLoot=True) for npc in (2956, 2957)
                                                  for p in spawns["npc", npc] if p["zone"] == 215]}
