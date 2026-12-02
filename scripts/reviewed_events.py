"""Forever quest events checked against the quest pages and recorded player progress."""


def point(zone, x, y, source="quest-report"):
    return {"zone": zone, "area": zone, "x": x, "y": y, "source": source}


# These two outdoor containers both yield the quest ore. Keep representative
# observed coordinates from around the temple and the outer hillsides.
# https://www.wowhead.com/forever/object=613764/spectral-iron-deposit
# https://www.wowhead.com/forever/object=613761/spectral-iron-deposit
# https://www.foreverdb.app/en/forever/objects/613764/spectral-iron-deposit
# https://www.foreverdb.app/en/forever/objects/613761/spectral-iron-deposit
SPECTRAL_DEPOSITS = {
    613764: [(41.7, 75.3), (41.9, 72.3), (44.4, 65.4), (48, 64), (54.2, 68.7),
             (55.2, 72.9), (53.9, 78.9), (50.4, 84.3), (45.1, 84.3), (40.2, 86.7)],
    613761: [(32.6, 58.9), (30.1, 54.1), (40.1, 45.7), (44.5, 45.1), (53.4, 47.8),
             (62.5, 61.1), (62.4, 67.3), (72.4, 76.5), (65.5, 80.3), (48.3, 88.5),
             (42.8, 87.8), (32.4, 81.5), (29.2, 82.6)],
}


def add_spectral_deposits(objects):
    for oid, coords in SPECTRAL_DEPOSITS.items():
        entry = objects.setdefault(str(oid), {"id": oid, "name": "Spectral Iron Deposit", "zone": 16651, "locations": []})
        known = {(p["zone"], p["x"], p["y"]) for p in entry["locations"]}
        entry["locations"].extend({"zone": 16651, "area": 16651, "x": x, "y": y}
                                  for x, y in coords if (16651, x, y) not in known)


# https://www.wowhead.com/forever/quest=98095/valuable-vantages#comments
# https://foreverdb.net/quest/98095-valuable-vantages
# Both records distinguish the western summit's Alterac map from the Hillsbrad map.
VIALS = {
    270575: ("Western vial placed", 36, 38.6, 94.1,
             "Climb the ridge above the yeti cave from the west. Look for broken vials on the summit."),
    270574: ("Northern vial placed", 267, 71.6, 30.0,
             "Look for broken vials on the plateau overlooking Durnholde Keep."),
    270573: ("Southern vial placed", 267, 74.2, 73.5,
             "Look for broken vials on the hill overlooking Dun Garok."),
}


def apply(qid, objectives, unresolved, start, end, spawns):
    for obj in objectives:
        key = qid, obj["target"]
        if key == (93546, 259226):
            # https://www.wowhead.com/forever/quest=93546/spectral-iron-ore
            # The pickaxe reveals deposits while in the player's inventory.
            # https://nether.wowhead.com/forever/tooltip/item/259229
            obj.update(itemAction="Gather Spectral Iron Ore",
                       instruction="Keep Vindael's Spectral Pickaxe in your bags. Open Spectral Iron Deposits "
                                   "along the rocky slopes around the temple until you have 10 ore.",
                       locations=[{**point(16651, x, y, "object"), "sourceId": deposit}
                                  for deposit, coords in SPECTRAL_DEPOSITS.items() for x, y in coords])
            continue
        if key == (93196, 254362):
            # https://www.wowhead.com/forever/quest=93196/khan-jehn#comments
            label = "Khan Jehn resurrected"
            obj.update(instruction="Cross a bridge to the island in Magram Village. In the large tent, target "
                                   "Khan Jehn's body and use the Ultimate Necromancy Staff.",
                       locations=[point(405, 73.8, 73.8)])
        elif key == (93450, 258735):
            # The quest and firsthand reports place the unfinished sword on Vindael's anvil.
            # https://www.wowhead.com/forever/quest=93450/phantasmal-problems#comments
            # https://nether.wowhead.com/forever/tooltip/npc/254717
            label = "Bring the unfinished sword into the spirit realm"
            obj.update(itemAction="Take the unfinished sword into the spirit realm",
                       instruction="This quest requires character death. Take the Unfinished Masterwork Sword from "
                                   "Vindael's anvil. With the sword in your bags, die and release spirit to transform "
                                   "it into the Phantasmal Blade. Return to your body, resurrect and speak to Vindael.",
                       locations=[point(16651, 42, 78.8, "interact")])
        elif key == (94907, 271293):
            # https://www.wowhead.com/forever/quest=94907/a-small-favor#comments
            # https://www.wowhead.com/forever/npc=258652/twilight-thrall#comments
            label = "Twilight Thrall captured"
            obj.update(instruction="Climb to the top of the southern tower in Twilight's Shroud and click the "
                                   "purple portal. Weaken the Twilight Thrall, then use Amberhall's Soulstone "
                                   "while it is still alive.",
                       eventCombatLevel=44, locations=[point(16591, 26.57, 47.28)])
        elif key == (95534, 217305):
            # Both the trigger and the kill were witnessed at the forge.
            # https://www.wowhead.com/forever/quest=95534/strahnbrad-mystery#comments
            label = "Discover the fiery mystery of Strahnbrad"
            obj.update(type="creature", name="Ancient Fire Elemental",
                       actionTitle="Ignite the bellows and defeat the Ancient Fire Elemental",
                       instruction="Deal fire damage at each of the two bellows outside the Strahnbrad forge. "
                                   "A fire spell, a hunter's fire trap or dynamite can trigger each flare. "
                                   "Kill the elemental when it lands.",
                       locations=[point(36, 60.6, 45.4)])
        elif key == (96060, 263491):
            # The quest lists each eligible actor separately from its credit ID.
            # https://www.wowhead.com/forever/quest=96060/tempered-expectations
            # https://nether.wowhead.com/forever/tooltip/npc/{263681,255174,255207}
            label = "Shen'dralas wildlife slain with the blade x 8"
            obj.update(instruction="Weaken Bears, Blind Screechers or Prowlers in the forest to 20% health or "
                                   "less, then use the Phantasmal Blade on each living target to finish it.",
                       eventCombatLevel=43, locations=[point(16651, 44.1, 63.6), point(16651, 44.9, 62.3),
                                                     point(16651, 48.4, 62.5)])
        elif key == (97536, 269319):
            # Each example is a recorded use outside town. This is a portable action and
            # other players' refuse can prevent the next use at an otherwise valid spot.
            # https://www.wowhead.com/forever/quest=97536/gnomish-garbage#comments
            # https://www.wowhead.com/forever/item=278194/crate-of-radioactive-refuse
            # https://foreverdb.net/quest/97536-gnomish-garbage
            label = "Experimental Refuse discarded x 5"
            obj.update(instruction="In the desert outside Gadgetzan, use the Crate of Radioactive Refuse on clear "
                                   "sand five times. Move away from existing rubbish, including the pile you just "
                                   "dropped, between uses. Each charge has a 30-second cooldown.",
                       eventMinutes=2, locations=[point(440, 50.2, 33.2, "quest-credit"),
                                                 point(440, 47.9, 31.7, "quest-credit"),
                                                 point(440, 48.6, 29.2, "quest-credit")])
        elif qid == 98095 and obj["target"] in VIALS:
            label, zone, x, y, approach = VIALS[obj["target"]]
            side = label.split()[0].lower()
            obj.update(actionTitle=f"Place the {side} Apothecary Vial",
                       instruction=f"{approach} Use the Apothecary Vials there.", locations=[point(zone, x, y)])
        else:
            continue
        if label in unresolved:
            unresolved.remove(label)


def apply_quest(quest, spawns):
    # https://www.wowhead.com/forever/quest=93394/meeting-the-magister#comments
    # https://foreverdb.net/quest/94907-a-small-favor
    # https://foreverdb.net/quest/96060-tempered-expectations
    prerequisite = {93450: 93394, 94907: 94881, 96060: 93546}.get(quest["id"])
    if prerequisite and prerequisite not in quest["preAll"]:
        quest["preAll"].append(prerequisite)
    if quest["id"] == 93546:
        # Quest 93451 is the alternate version. An existing character can have it in
        # completion history even when their current dataset only exports 93450.
        # https://www.wowhead.com/forever/quest=93546/spectral-iron-ore
        quest["preAny"] = list(dict.fromkeys([*quest["preAny"], 93450, 93451]))
    if quest["id"] == 95534:
        # The bound note explicitly starts this quest. Both factions can loot it.
        # https://www.wowhead.com/forever/item=213421/singed-note
        # https://guide.wow4ever.se/en/items/213421
        quest.update(races=0, sourceItem=213421)
        locations = []
        for npc, x, y in ((2318, 61, 45), (2319, 63, 45)):
            candidates = [p for p in spawns.get(("npc", npc), []) if p["zone"] == 36]
            if candidates:
                nearest = min(candidates, key=lambda p: (p["x"] - x) ** 2 + (p["y"] - y) ** 2)
                locations.append({**nearest, "source": "npc", "sourceId": npc, "documentedLoot": True})
        if locations:
            first = locations[0]
            quest["start"] = {"type": "item", "id": 213421, "name": "Singed Note", "zone": 36, "area": 36,
                              "x": first["x"], "y": first["y"], "locations": locations}
