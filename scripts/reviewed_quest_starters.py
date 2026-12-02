"""Quest items with StartQuestID 0 in Forever ItemSparse 1.60.1.70862 and 1.60.1.71091.

Retain each item's actual role as carried parcel or dungeon objective. Contact
and objective directions follow the corresponding Wowhead Forever quest pages.
"""


def apply(quest, choose_entity, entrances):
    qid = quest["id"]
    if qid == 8227:
        # Vanilla's server item template has StartQuest=8227, but Forever's
        # client item has StartQuestID=0. Both editions offer it at the box.
        quest.pop("alternateStarterItems", None)
    elif qid == 95786:
        # Nimetz hands over the Savage Coast Report Bundle after Troll Witchery.
        quest.update(start=choose_entity([("npc", 739)], 33), end=choose_entity([("npc", 2277)], 267),
                     preAll=sorted(set(quest["preAll"]) | {205}),
                     sourceItem=None, itemOnAccept=270340, requiredParcel=270340)
    elif qid in (95250, 96987):
        if qid == 95250:
            area, npc = 16611, 265701
            contact = "Find Captain Truman on the left just inside the Ruins of Lordaeron entrance."
            work = "Defeat The Baron inside the Ruins of Lordaeron and take the Head of the Baron."
        else:
            area, npc = 16544, 268743
            contact = "Speak with Rexxie Copperclutch just inside the City of Dalaran sewer entrance."
            work = "Collect The Founding of Dalaran from the Dalaran Tome beyond the portal room."
        # The mapped point is the entrance. No inner floor coordinates were reported.
        point = {**entrances[area], "source": "entrance", "instanceEntrance": True}
        giver = {**quest["end"], **point, "locations": [point], "instruction": contact}
        assert giver["id"] == npc
        quest.update(start=giver, end=giver, sourceItem=None)
        quest["objectives"][0].update(instanceArea=area, instruction=work)
