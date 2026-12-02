"""Level-40 riding quest packets. Sources and pricing are in docs/riding-quests.md."""

from typing import NamedTuple


class Stable(NamedTuple):
    mount_quest: int
    trainer: int
    keeper: int
    zone: int
    races: int
    reputation: int
    discount_factions: tuple


TRAINING = {
    97018: Stable(97017, 4772, 1261, 1, 4, 47, (47,)),
    97074: Stable(95511, 4753, 4730, 1657, 8, 47, (69,)),
    97170: Stable(97045, 4732, 384, 12, 1, 72, (72,)),
    97188: Stable(97046, 7954, 7955, 1, 64, 54, (54,)),
    97194: Stable(96994, 4752, 3362, 1637, 2, 76, (76,)),
    97200: Stable(96989, 7953, 7952, 14, 128, 530, (530,)),
    97203: Stable(96997, 4773, 4731, 85, 16, 68, (68,)),
    97204: Stable(96982, 3690, 3685, 215, 32, 68, (81,)),
    97205: Stable(96996, 265756, 265756, 16593, 0x300000000, 0, (2779, 2778)),
}
STABLES = {**TRAINING, **{stable.mount_quest: stable for stable in TRAINING.values()}}
# XP table column, inspected animal NPCs in quest-log order, reward choices.
MOUNTS = {
    95511: (3, (261529, 261578, 261579, 265472), (8629, 8631, 8632, 274706)),
    96982: (0, (267226, 267227, 267216), (275993, 15290, 15277)),
    96989: (0, (267291, 267297, 267298), (8588, 8591, 8592)),
    96994: (0, (267299, 267300, 267301, 267302), (5668, 5665, 1132, 1041)),
    96996: (5, (267304, 267305, 267306), (269681, 274930, 269683)),
    96997: (0, (267357, 267364, 267358, 267354), (13332, 13331, 13333, 276063)),
    97017: (3, (267474, 267473, 267475), (5872, 5864, 5873)),
    97045: (0, (267678, 267674, 267677), (5656, 5655, 2414)),
    97046: (3, (267688, 267684, 267687, 267683), (8563, 8595, 13321, 13322)),
}


def packet_fields(row, quest_xp):
    qid = row["id"]
    stable = STABLES.get(qid)
    if not stable:
        return row
    difficulty = MOUNTS[qid][0] if qid in MOUNTS else 0
    return {**row, "zone_or_sort": stable.zone, "races_mask": stable.races, "level": 40,
            "min_level": 40, "xp": quest_xp[40][difficulty]}


def apply_relations(relations, links):
    for qid, stable in TRAINING.items():
        relations[qid]["start"] = [("npc", stable.trainer)]
        relations[qid]["end"] = [("npc", stable.keeper)]
        relations[stable.mount_quest]["start"] = [("npc", stable.keeper)]
        relations[stable.mount_quest]["end"] = [("npc", stable.keeper)]
    # The Skyborne training packet explicitly lists the follow-up quest.
    if 97205 not in links[96996]["pre_all"]:
        links[96996]["pre_all"].append(97205)


def apply_quest(quest, npc_names, spawns):
    qid = quest["id"]
    stable = STABLES.get(qid)
    if not stable:
        return
    if qid in TRAINING:
        quest["ridingTrainerFactions"] = stable.discount_factions
        trainer = quest["start"]
        quest["orderedObjectives"] = True
        quest["objectives"] = [{"i": 1, "type": "talk", "target": stable.trainer, "name": "Learn: Apprentice Riding",
                                "text": "Learn: Apprentice Riding", "amount": 1, "locations": trainer["locations"],
                                "actionTitle": f'Train Apprentice Riding with {trainer["name"]}'}]
        faction = stable.reputation
    else:
        quest["requiredSpell"] = 33388
        _, animals, rewards = MOUNTS[qid]
        quest["objectives"] = []
        for index, animal in enumerate(animals, 1):
            name = npc_names.get(animal) or {261578: "Riding Striped Nightsaber"}.get(animal)
            if not name:
                raise ValueError(f"Missing mount name for {animal}")
            sites = [p for p in spawns.get(("npc", animal), []) if p["zone"] == stable.zone]
            if animal == 261578 and not sites:
                # Two recorded interactions at Jartsam's stable in Darnassus.
                sites = [{"area": 1657, "zone": 1657, "x": 38.65, "y": 15.97, "source": "quest-window"}]
            quest["objectives"].append({"i": index, "type": "talk", "target": animal, "name": name, "text": name,
                                        "actionTitle": f"Inspect {name}", "locations": sites, "amount": 1})
        # All tracker counters above come from this quest's complete client packet.
        quest.pop("unresolvedRequirements", None)
        quest["rewardItems"] = [{"id": identity, "count": 1, "choice": True} for identity in rewards]
        if qid == 96996:  # Race-specific Skyborne awards already come from observed_quest_rewards.
            return
        faction = stable.discount_factions[0]
    # Tier 2 is 25 points in the level-40 Forever client table.
    quest["reputationRewards"] = [{"faction": faction, "amount": 25}] if faction else []
