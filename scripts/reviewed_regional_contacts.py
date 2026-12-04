"""Quest contact placements and faction-specific offers checked against independent records."""

# Scope these to quest-contact rendering. Escort NPCs can legitimately be seen
# far from their home while already accompanying someone.
CONTACT_ZONES = {
    ("npc", 4484): 331,       # Feero starts at GUID 32783. His Darkshore sightings trace the escort route.
    ("npc", 11218): 148,      # Kerlonian starts at GUID 39059 in the Grove of the Ancients.
    ("npc", 4510): 491,       # The dying Heralath is inside Razorfen Kraul. His wife is in Darnassus.
    ("object", 148836): 1477, # Temple of Atal'Hakkar, GUIDs 11922 and 399337.
    ("object", 148838): 1477,
    ("object", 179880): 1583, # GUID 35869 behind General Drakkisath. The outdoor orb ports attuned players.
    ("npc", 16484): 1,        # GUID 67195 matches Dun Morogh. Both imported maps repeat (53,35).
    ("npc", 253177): 16651,   # Nerlokh at the entrance to the Valley of Bones; EG Link map 2652.
    ("npc", 258785): 1537,    # High Priestess Mims is inside Ironforge, not on the mountainside above town.
}

DUNGEON_CONTACTS = {key: zone for key, zone in CONTACT_ZONES.items() if zone in (491, 1477, 1583)}

# For these shared IDs, each listed contact occurs in both the Forever quest
# relations and the final Classic creature_questrelation. Other trainers with
# contradictory histories are not added as verified alternates.
TRAINERS = {
    687: (2786, 2787), 737: (2786, 2934),
    1718: (3041, 3354, 4595, 5113, 5479),
    1947: (3048, 4568, 5144, 5497, 5885), 1953: (3048, 4568, 5144, 5497, 5885),
    2861: (4568, 5144, 5497, 5885), 5050: (3520, 8403), 7562: (5520, 5815, 6382),
    8151: (3039, 3352, 4205, 5116, 5516), 8233: (918, 3328, 4163, 4583, 5165),
    8250: (331, 3047, 4567, 7311, 7312), 8254: (5489, 6018, 11406),
    8417: (3354, 4593, 5113, 5479, 7315), 8419: (461, 3326, 4563, 5172),
    9063: (3033, 4217, 5505, 12042),
}

# The Forever Wowhead pages for #8811–8826 name the collection-camp officer
# as both giver and recipient. #8830–8845 name the officers in the cities.
# Several imported relations instead send the signets to another city's officer.
COMMENDATION_OFFICERS = {
    8811: 15731, 8812: 15733, 8813: 15734, 8814: 15735,
    8815: 15736, 8816: 15737, 8817: 15738, 8818: 15739,
    8819: 15731, 8820: 15733, 8821: 15734, 8822: 15735,
    8823: 15736, 8824: 15737, 8825: 15739, 8826: 15738,
    8830: 15762, 8831: 15762, 8832: 15768, 8833: 15768,
    8834: 15764, 8835: 15764, 8836: 15766, 8837: 15766,
    8838: 15763, 8839: 15763, 8840: 15765, 8841: 15765,
    8842: 15767, 8843: 15767, 8844: 15761, 8845: 15761,
}


def apply(quest, start_entries, end_entries, choose_entity):
    qid = quest["id"]
    if qid in COMMENDATION_OFFICERS:
        contact = choose_entity([("npc", COMMENDATION_OFFICERS[qid])], None)
        quest.update(start=contact, end=contact.copy(), zone=contact["zone"])
        if qid == 8837:
            # Officer Porterhouse can also *offer* the ten-signets Stormwind
            # exchange, but only Officer Maloof receives it. The quest page lists both.
            quest["alternateOfferNpcs"] = [15766, 15763]
    # The same spirit responds at all three shrines. The quest requires the
    # particular stone specified by the local shaman who gives out its sapta.
    if qid in (94374, 94375):
        contact = quest["end"] if qid == 94374 else quest["start"]
        sites = [p for p in contact["locations"] if p["zone"] == 1]
        if contact["id"] == 5891 and sites:
            contact.update(**sites[0], locations=sites)
    if qid in (1518, 1521):
        # The fallback previously inherited the shared spirit's Dun Morogh
        # map even though both contacts of each Horde delivery are in Kalimdor.
        quest["zone"] = 14 if qid == 1518 else 215
    if qid in TRAINERS:
        contacts = [npc for npc in TRAINERS[qid] if ("npc", npc) in start_entries]
        if len(contacts) >= 2:
            quest["alternateOfferNpcs"] = contacts
    if qid == 6126 and {("npc", 3033), ("npc", 262560)} <= set(start_entries):
        # Turak in Thunder Bluff and Hana at Red Rocks both offer Lessons Anew.
        quest["alternateOfferNpcs"] = [3033, 262560]
    if (qid == 79358 and ("npc", 259023) in end_entries and
            "for Veyric Thunderhame in Arathi Highlands" in (quest["objectivesText"] or "")):
        quest["end"] = choose_entity([("npc", 259023)], 45)
    if qid in (92432, 92434, 92457, 92458, 92459, 96984, 97287):
        for role in ("start", "end"):
            ref = quest.get(role)
            if (ref and ref["type"] == "npc" and ref["id"] == 269127) or (qid == 97287 and role == "end"):
                # Both quest lines were offered/received in EG Link builds
                # 70862, 70888 and 71091 at the Silverpine Dalaran entrance.
                fresh = choose_entity([("npc", 269127)], 130)
                fresh["locations"] = [p for p in fresh["locations"] if p["zone"] == 130]
                quest[role] = fresh
