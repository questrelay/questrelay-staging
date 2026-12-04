"""Reviewed one-time Forever quest payouts.

Evidence and the retained exceptions are documented in docs/observed-quest-rewards.md.
"""

import forever_city_quests

# Quest: (faction, previous Classic amount or None, standard Forever amount).
REWARDS = {
    890: ((470, 10, 50),),
    892: ((470, 10, 50),),
    902: ((470, 100, 150),),
    # Wabbit Pelts: five Forever packet builds and the published quest reward.
    7962: ((72, None, 150),),
    # Exalted Naxxramas attunement: Forever quest page and VMaNGOS quest
    # template agree with both sister attunements. This is the base reward.
    9123: ((529, 1000, 200),),
    92706: ((470, 100, 150),),
    92753: ((72, 50, 100),),
    95141: ((76, None, 75),),
    95143: ((76, None, 10),),
    96996: ((2778, None, 25), (2779, None, 25)),
    96997: ((68, None, 25),),
    97196: ((81, None, 150), (2787, None, 300)),
}

SKYBORNE_MOUNT_QUEST = 96996
SKYBORNE_RACES = 0x0000000300000000


def apply(quest, rewards):
    for faction, previous, amount in REWARDS.get(quest, ()):
        matches = [r for r in rewards if r["faction"] == faction]
        if not matches:
            reward = {"faction": faction, "amount": amount}
            rewards.append(reward)
        elif len(matches) == 1 and matches[0]["amount"] in (previous, amount):
            reward = matches[0]
            reward["amount"] = amount
        else:
            raise ValueError(f"Unexpected source reward for quest {quest}, faction {faction}: {matches}")
        if quest == SKYBORNE_MOUNT_QUEST:
            # Intersect the quest's Skyborne-only mask with the faction's client
            # race mask: High Order is Alliance, Windshapers is Horde.
            reward["races"] = 1 << (33 if faction == 2778 else 32)
    forever_city_quests.apply(quest, rewards)
