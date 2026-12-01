"""Recipients named in Forever's own hand-in instructions, without a relation.

The quest tooltip is https://nether.wowhead.com/forever/tooltip/quest/<id>.
Each pin was returned by https://nether.wowhead.com/forever/tooltip/npc/<id>.
Prefer the catalog's existing spawn measurements when present. A hand-in
instruction alone does not establish who offers the quest.
"""

RECIPIENTS = {
    92754: (253097, "Mirda", 405, 70.4, 70.4),
    92817: (253166, "Talra", 405, 34.4, 87),
    92867: (219, "Groundskeeper Lomar", 45, 27, 57),
    93546: (254717, "Vindael", 16651, 42, 78.8),
    94890: (258023, "Sergeant Riftan", 16591, 30.4, 49.2),
    95184: (260080, "Ember Bladewhisper", 16591, 66, 79.6),
    95912: (260080, "Ember Bladewhisper", 16591, 66, 79.6),
    95935: (259353, "Cedric Dalton", 16591, 39.4, 74.6),
    96060: (254717, "Vindael", 16651, 42, 78.8),
    97617: (269577, "Dorgaron", 3, 54.4, 12.8),
    98192: (4883, "Krak", 15, 36.4, 30.8),
    98215: (270723, "Drazzit Dripvalve", 15, 41, 75.8),
    98231: (270727, "Gizzix Grimegurgle", 15, 40.8, 75.4),
    98233: (271167, "Guard Jameson", 15, 65.6, 45.6),
}


def hand_in(qid, text, spawns):
    recipient = RECIPIENTS.get(qid)
    if not recipient:
        return []
    npc, name, area, x, y = recipient
    if name not in (text or ""):
        return []
    points = spawns.setdefault(("npc", npc), [])
    if not any(p["zone"] == area for p in points):
        points.append(dict(zone=area, area=area, x=x, y=y))
    return [("npc", npc)]
