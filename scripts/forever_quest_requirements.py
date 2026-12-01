"""Reviewed Forever client objectives. Source links and build IDs are in docs/wowhead-quest-check.csv."""
import json
from pathlib import Path


_evidence = json.loads(Path(__file__).with_name("forever-quest-objectives.json").read_text(encoding="utf-8"))
QUESTS = {int(qid): record for qid, record in _evidence["quests"].items()}
ENTITY_PINS = _evidence["entityPins"]
ENTITIES = _evidence["entities"]

# Client type 0 records creature *credit*. Only the following quests actually ask for kills.
KILL_QUESTS = {81743, 92846, 92893, 93035, 93066, 93128, 93362, 94483, 94532, 94672, 94678, 94877,
               94889, 95118, 95119, 95124, 95682}

# The credit recipient is the actor the player interacts with on these quests.
ACTOR_ACTIONS = {
    81745: "Rescue Kroll Mountainshade", 81746: "Rescue Alara Grovemender", 81747: "Rescue Elenora Marshwalker",
    92894: "Use the Enhanced Necromancy Staff to raise Haggard Bones",
    93058: "Rescue Gelkis Captives", 93062: "Dispel Haggard Bones",
    94481: "Feed the Rog'mar Trainees", 94727: "Convince Clubtoe to divulge the miners' secrets",
    96082: "Bandage the Wounded Soldiers",
}

# For scripted credit, the goal is the actual interaction. A credit NPC may be invisible,
# summoned at the finish, or a separate entity from the actor that initiates the event.
SCRIPT_ACTIONS = {
    92872: "Throw the Pouch of Tomb Dust into the sea behind Stromgarde",
    93044: "Speak with Mulara", 93045: "Dispel the Accursed Skull", 93196: "Resurrect Khan Jehn",
    94559: "Find the Al'Aketh Turncoat", 94907: "Summon and capture a Twilight Thrall",
    94963: "Help Fuzzle escape Sunnyglade", 95163: "Use the Swineherd's Staff to return Young Paletusks",
    95534: "Discover the fiery mystery of Strahnbrad", 95602: "Destroy the Twilight Ritual Circles in the caves",
    96060: "Execute Shen'dralas wildlife with the Phantasmal Blade", 97536: "Discard the Experimental Refuse",
    98071: "Deliver the Fallrook Varietal to Dun Garok", 98447: "Investigate Raven Hill",
    99258: "Throw the Depleted Crystal Heart into an Unstable Mana Rift",
}
ACTION_ACTORS = {93044: 253713, 95163: 258331, 99258: 264149}
# These are positions of *objective credit* for fixed landmarks. They do not establish
# spawn sites for the anonymous creature ID, an item drop, or a mobile event's route.
ACTION_POINTS = {
    (95602, 272603): (16591, 48.19, 49.91),
    (96018, 263435): (16651, 43.93, 35.41), (96018, 263436): (16651, 73.28, 23.06),
}
# Quest-scoped reports are waypoints for an action. They do not add a spawn
# to the neutral rescue NPC or to an invisible credit marker.
REPORTED_ACTIONS = {(93058, 254825): (16651, 49, 29), (93045, 253754): (405, 42, 82)}
WORK_ZONES = {79242: 45, 93174: 16593, 95322: 33}
# These express a real dependency between stages. Moving a later objective into
# another quest's earlier camp can make its quest-log credit impossible.
ORDERED = {79242, 93044, 93045, 93174, 94829, 95124, 95165, 96018, 98071}


def quest_route_restriction(qid):
    # All eighteen Forever quest pages carry the availability notice, including
    # the five kill quests whose objectives already existed in the upstream DB.
    # https://www.wowhead.com/forever/quest=81730/duskwood-mission-i-defeat-worgen
    # https://www.wowhead.com/forever/quest=81747/duskwood-mission-xviii-rescue-elenora-marshwalker
    # https://worldofwarcraft.blizzard.com/en-gb/news/24078318
    if 81730 <= qid <= 81747:
        return "Season of Discovery Nightmare Incursion. Wowhead lists this mission as unavailable in Forever."
    return None


def reviewed_work(qid, structured):
    record = QUESTS[qid]
    work = []
    for index, row in enumerate(record.get("work", []), 1):
        target = row["target"]
        kind = {0: "creature" if qid in KILL_QUESTS else "trigger", 1: "item", 2: "object",
                3: "talk", 6: "reputation"}[row["type"]]
        work.append({"quest_id": qid, "idx": index, "type": kind, "target_id": target,
                     "amount": row["amount"], "text": row.get("label"), "extra": None})
    return work or list(structured), list(record.get("unresolved", []))


def action_locations(obj, spawns, zone):
    qid, target = obj["quest_id"], obj["target_id"]
    if qid in ACTOR_ACTIONS:
        obj["text"] = ACTOR_ACTIONS[qid]
        actor = target
    else:
        obj["text"] = SCRIPT_ACTIONS.get(qid, obj["text"])
        actor = ACTION_ACTORS.get(qid)
    if obj["amount"] > 1:
        obj["text"] = f"{obj['text']} ×{obj['amount']}"
    reported = REPORTED_ACTIONS.get((qid, target))
    if reported:
        area, x, y = reported
        return [{"zone": area, "area": area, "x": x, "y": y, "source": "quest-report"}]
    point = ACTION_POINTS.get((qid, target))
    if point:
        area, x, y = point
        return [{"zone": area, "area": area, "x": x, "y": y, "source": "quest-credit"}]
    return [p for p in spawns.get(("npc", actor), []) if p["zone"] == zone] if actor else []


def add_guidance(qid, objective, spawns):
    target = objective["target"]
    # Keep the log ID for progress while naming the actual action on the map.
    object_actions = {621813: "Bury the Farmers' Mementos", 621767: "Plant saplings in the Loamy Soil",
                      629425: "Plant the charge on the first ship", 629426: "Plant the charge on the second ship",
                      629427: "Plant the charge on the third ship", 639870: "Examine the Bloodsail Trunk",
                      642517: "Replace the memorial candles"}
    if objective["type"] == "object" and target in object_actions:
        objective["actionTitle"] = object_actions[target]
    if qid in (96989, 96996, 96997, 97017, 97046) and objective["type"] == "talk":
        objective["actionTitle"] = f"Inspect the {objective['name']}"
    # https://www.wowhead.com/forever/quest=93176/my-little-friends#comments
    bugs = {213566: ("Arbor Tarantula", 217588, 33, 45.5, 19.6), 213568: ("Hay Weevil", 217589, 45, 32.4, 28.5),
            213567: ("Flesh Picker", 217590, 405, 53.3, 58.3)}
    if qid == 93176 and target in bugs:
        name, npc, zone, x, y = bugs[target]
        objective.update(itemAction=f"Catch the {name}", instruction="Open the Entomology Starter Kit and use the Bug Catching Net on the insect.",
                         locations=[{"zone": zone, "area": zone, "x": x, "y": y, "source": "interact", "sourceId": npc}])
    # https://www.wowhead.com/forever/quest=79242/no-honor-among-thieves#comments
    if qid == 79242 and target == 215655:
        objective["instruction"] = "On the Arathi side of the Thandol Span, follow the path to the rowboat at 58.3, 91.6. Take it to the coast and speak to Illari on the dock."
    if qid == 79242 and target == 212347:
        objective.update(itemAction="Recover Illari's Key from the Dropped Pouch",
                         instruction="Confront Illari. Once she leaves, loot her pouch and use the key on the cache at the far end of the dock.",
                         locations=[{**p, "source": "fight", "sourceId": 215655} for p in spawns.get(("object", 423569), []) if p["zone"] == 45])
    # https://www.wowhead.com/forever/item=255878/tear-of-theradras#comments
    if qid == 93044:
        if target == 254930:
            objective["instruction"] = "Cross the bridge to the cave at 38.4, 90.7 and take the ramp to the second floor."
        elif target == 255878:
            objective.update(itemAction="Gather Tears of Theradras", instruction="Gather the crystals that appear near Mulara after speaking to her.",
                             locations=[{"zone": 405, "area": 405, "x": 38.8, "y": 95.4, "source": "interact"}])
    # https://www.wowhead.com/forever/quest=93045/test-your-theory#comments
    if qid == 93045 and target == 256061:
        objective.update(itemAction="Pick up Uthek's Staff and attach the Draenethyst Crystal",
                         exchangeInput={"id": 256057, "perItem": 1},
                         locations=[{"zone": 405, "area": 405, "x": 42, "y": 82, "source": "interact"}])
    if qid == 93062:
        objective["instruction"] = "Use Uthek's Draenethyst Staff on the skeletal hands sticking out of the ground."
    # https://www.wowhead.com/forever/quest=96018/powering-the-pylons#comments
    if qid == 96018 and target == 255662:
        objective.update(itemAction="Collect the Mana Sieve upstairs in the temple",
                         locations=[{"zone": 16651, "area": 16651, "x": 46.02, "y": 78.03, "source": "interact"}])
    if qid == 96018 and target in (263435, 263436):
        side = "western" if target == 263435 else "eastern"
        objective.update(text=f"Use the Pile of Pylon Parts to repair the {side} pylon",
                         exchangeInput={"id": 255667, "perItem": 4, "action": "Collect Coalesced Mana Crystals from the blue orbs",
                                        "locations": [{**p, "source": "interact", "sourceId": 264149}
                                                      for p in spawns.get(("npc", 264149), []) if p["zone"] == 16651]})
