"""Forever quests with a missing race mask and independently verified contact sides.

The source records and the exceptions to static NPC friendliness are documented
in docs/quest-faction-contacts.md. Missing reactions alone are never a gate.
"""

ALLIANCE = 4294967373
HORDE = 8589934770

# New neutral-port NPCs without a faction template in the normalized DB.
# Each Forever NPC tooltip names its actual faction (e.g.
# https://nether.wowhead.com/forever/tooltip/npc/260873 for Dudd Fizzlescroll).
# Town location alone cannot establish ownership; some ports host visitors.
PORT_REPUTATION = {
    218229: 21, 260873: 21,  # Booty Bay
    220984: 369, 260405: 369, 260857: 369, 270723: 369, 270727: 369,  # Gadgetzan
    259961: 2827, 260231: 2827, 262399: 2827, 263367: 2827,  # Powderfuse
}


def apply(quest):
    qid = quest["id"]
    if qid == 1883:
        # Both mage trainers offer the trip to Un'thuwa. The Forever race list
        # includes orcs and matches the race mask of Ju-Ju Heaps, his next quest.
        quest.update(races=146, alternateOfferNpcs=[3049, 7311])
    elif qid in (79362, 79363, 96137, 96138, 95818, 92867, 98096):
        quest["races"] = ALLIANCE
        if qid == 98096:
            quest["preAll"] = sorted(set(quest["preAll"]) | {98067})
    elif qid == 98192:
        quest["races"] = HORDE
    elif qid == 5944:
        quest["end"]["instruction"] = "After Taelan's escort and the fight at the tower, speak to Tirion here."
    elif qid in (79090, 79098):
        token, name = (211814, "Warsong Outrider Mark") if qid == 79090 else (211813, "Silverwing Sentinel Charm")
        quest["sourceItem"] = token
        quest["start"] = dict(type="item", id=token, name=name, locations=[], zone=None, x=None, y=None)
        quest.pop("itemOnAccept", None)
        # Blizzard documented both phases of the original battle. The Forever
        # catalog records separate commander spawns at the field and the inn.
        # https://news.blizzard.com/en-us/article/24030413/hotfixes-january-8-2024
        commander, base, town = (("Felore Moonray", "Moonwell", "Astranaar") if qid == 79090
                                 else ("Kazragore", "Bonfire", "Splintertree Post"))
        quest["liveTurnIn"] = (f"Look for {commander} at the {base} base during the Battle for Ashenvale. "
                               f"Between battles, check the inn in {town}.")
        # Four Forever query builds agree on tier-zero XP, a 1000-point
        # faction override and one guaranteed item; the quest pages list both rewards.
        faction, reward = (890, 211815) if qid == 79090 else (889, 211816)
        quest.update(xp=0, reputationRewards=[{"faction": faction, "amount": 1000}],
                     rewardItems=[{"id": reward, "count": 1, "choice": False}])
