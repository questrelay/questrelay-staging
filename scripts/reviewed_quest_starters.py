"""Quest items with StartQuestID 0 in Forever ItemSparse 1.60.1.70862 and 1.60.1.71091.

Retain each item's actual role as carried parcel or dungeon objective. Contact
and objective directions follow the corresponding Wowhead Forever quest pages.
"""


def apply(quest, choose_entity, entrances):
    qid = quest["id"]
    if qid == 7785:
        # Players report showing either Binding to Demitrian. The vessel
        # starts this quest from the bags and is not loot from killing him.
        contact = choose_entity([("npc", 14347)], 1377)
        quest["start"] = dict(type="item", id=19016, name="Vessel of Rebirth", area=1377, zone=1377, x=contact["x"], y=contact["y"],
            locations=[{**p, "source": "dialogue", "sourceId": 14347} for p in contact["locations"]],
            itemAction="Show either Binding of the Windseeker to Highlord Demitrian for the Vessel of Rebirth",
            requiresAnyItem=[18563, 18564])
    elif qid == 7787:
        # Demitrian's one-off raid summon follows quest 7786. A past turn-in
        # cannot establish that the encounter is still present in Silithus.
        quest["start"].update(locations=[], x=None, y=None,
            instruction="After freeing Thunderaan, defeat him with your raid and use the Dormant Wind Kissed Blade from his body.")
    elif qid == 8227:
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
