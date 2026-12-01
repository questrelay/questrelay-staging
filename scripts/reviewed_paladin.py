"""Forever's A Taste of Darkness is offered after the paladin wins a scripted duel."""


def apply_quest(quest, spawns):
    if quest["id"] != 95771:
        return
    # The completion screen, dialogue and reward identify this quest. The English
    # cache repeats quest 62's area description but provides no mine objective.
    # https://www.reddit.com/r/wowforever/comments/1xpmmzp/
    # https://www.wowhead.com/forever/quest=95771/a-taste-of-darkness#comments
    # https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.70938/npcs.json
    # https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.71139/quests.enUS.json
    point = {"zone": 10, "area": 10, "x": 4.37, "y": 28.49}
    ada = {"type": "npc", "id": 205153, "name": "Ada Gelhardt", **point, "locations": [point]}
    # The gossip window records Ada's actual location. Other pins in the NPC
    # catalog include her movement, so keep this hand-in attached to the island.
    positions = spawns.setdefault(("npc", ada["id"]), [])
    if point not in positions:
        positions.append(point)
    directions = ("Ask Brother Romulus about Ada in Stormwind's Cathedral of Light. Read the Charred Note on a "
                  "burial shelf in the catacombs at 45.2, 43.6. Find Ada on the island off the Darkened Bank "
                  "in Duskwood, give her the note's passphrase and ask her to return. Fight until she surrenders, "
                  "then speak with her again.")
    # Human, dwarf, night elf, gnome and Alliance Skyborne; class selection
    # separately limits these to playable Alliance paladins.
    alliance_races = sum(1 << (race - 1) for race in (1, 3, 4, 7, 33))
    quest.update(zone=10, area=10, races=alliance_races, classes=2, classQuest=True,
                 start={**ada, "instruction": directions}, end=ada,
                 routeRestriction="Manually unlock Ada's quest through the cathedral clues and her surrender on the island.",
                 objectivesText="Speak with Ada Gelhardt on the island after she surrenders.",
                 rewardMoney=350, rewardItems=[{"id": 270298, "count": 1, "choice": False}])
