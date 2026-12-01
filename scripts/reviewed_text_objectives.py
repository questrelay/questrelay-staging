"""Forever quest work which is described in prose but has no structured counter.

Quest IDs below identify the corresponding wowhead.com/forever/quest=<id>
record. Geographical corrections use the named contact's Forever spawn.
"""
import json

# These still need positive completion from the client. Distinguish them from
# pickups and return visits whose only gameplay action is speaking to the NPC.
UNRESOLVED = {
    3912: "Use the Videre Elixir at the Gadgetzan graveyard and reach Gaeriyan as a ghost.",
    7623: "Obtain the Shadowy Potion and reach Lord Banehollow in disguise.",
    92521: "Spy on the imp at the tower. The location that awards credit is unverified.",
    93122: "Investigate both centaur camps and maintain Gelkis standing. The required standing is unverified.",
    94901: "Collect Gustjumper frogs. The required quantity and source are unverified.",
    94902: "Collect grapes. The required quantity and source are unverified.",
    81570: "Provide a Moonsteel Broadsword. The Forever offer and hand-in are unverified.",
    78088: "Deliver the Althalaxx Orb. Its Forever item and acquisition are unverified.",
    78089: "Deliver the Althalaxx Orb. Its Forever item and acquisition are unverified.",
    78093: "Deliver the Orb Shards. Their Forever item and acquisition are unverified.",
    92880: "Deliver Yorana's report. The supplied item is unverified.",
}

COLLECTORS = {
    **{qid: (11406, 1537) for qid in range(5634, 5639)},  # Dwarf priest referrals to Rohan in Ironforge
    94778: (376, 1519),  # Ironforge referral to Laurena, Cathedral of Light
    95349: (259119, 215),  # Alaana Stormwalker at the skycutter landing
    97287: (269127, 36),  # Horde collector outside Dalaran
}

# Forever-specific courier records without a Classic template. The source item
# or explicit item-start relation identifies the parcel in the delivery text.
# In 96294 the Broodmother's satchel starts the quest; the parchment is handed in.
FOREVER_PARCELS = {
    79442, 86614, 88758, 91740, 91741, 91746, 91921, 92415, 92454, 92468, 92579, 92644,
    92701, 92751, 92910, 93443, 93678, 93948, 94375, 94465, 94468, 94480, 94490, 94491,
    94501, 94505, 94841, 94884, 94893, 94894, 94928, 94930, 95059, 95062, 95066, 95126,
    95147, 95148, 95161, 95189, 95204, 95315, 95330, 95383, 95495, 95803, 95957, 95983,
    96016, 96103, 96294, 96391, 96628, 96630, 96652, 96659, 96876, 96877, 97234,
    97236, 97243, 97249, 97263, 97275, 97281, 97289, 97332, 97891, 97914, 97926, 98027,
    98028, 98046, 98065, 98156, 98189, 98190, 98191, 98209, 98223, 98240, 98300, 98313,
    98323, 98423, 98459, 98461, 98545, 99073, 99081, 99101, 99158,
}

def waypoint(zone, x, y):
    return {"zone": zone, "area": zone, "x": x, "y": y, "source": "quest-report"}


def event(quest, title, instruction, points, **attributes):
    quest["objectives"].append({"i": len(quest["objectives"]) + 1, "type": "trigger", "target": None,
                               "name": title, "text": title, "amount": 1, "actionTitle": title,
                               "instruction": instruction, "locations": points, **attributes})
    quest["orderedObjectives"] = True


def apply(quest, row, spawns, choose_entity, starter_items):
    qid = quest["id"]
    correction = COLLECTORS.get(qid)
    if correction:
        npc, zone = correction
        quest["end"] = choose_entity([("npc", npc)], zone)
        quest["end"]["locations"] = [p for p in quest["end"]["locations"] if p["zone"] == zone]
    if qid in UNRESOLVED:
        quest.setdefault("unresolvedRequirements", []).append(UNRESOLVED[qid])
    if qid == 5640:
        quest["liveTurnIn"] = "The referral names Rohan in Stormwind, but his recorded location is Ironforge. The current recipient is unconfirmed."
    if qid in (96339, 96383):
        quest["liveOffer"] = "The innkeeper must have this character's legacy reward package."
    if qid in (78307, 78699):
        quest["liveOffer"] = "Wait for C's follow-up letter before returning to the dead drop for payment."
    if qid in (98372, 99267):
        quest["liveOffer"] = "Find the fallen Night Watch guard. The available spawn varies."
    if qid in (93173, 94898):
        quest["routeRestriction"] = f"The Forever quest record labels this quest {('unused' if qid == 93173 else 'temporarily disabled')}."
    if qid in FOREVER_PARCELS:
        parcel = row["source_item_id"] or quest.get("sourceItem")
        if not parcel:
            raise ValueError(f"Missing reviewed Forever parcel for quest {qid}")
        if quest.get("sourceItem") == parcel and (quest.get("start") or {}).get("type") != "item" and parcel not in starter_items:
            quest["sourceItem"] = None
        quest["requiredParcel"] = quest["itemOnAccept"] = parcel

    if qid in (3801, 3802):
        quest["liveOffer"] = "Speak to Franclorn Forgewright at his tomb in Blackrock Mountain while in ghost form."
    if qid == 3801:
        quest["liveTurnIn"] = "Franclorn can only be contacted in ghost form."
    if qid in (97018, 97074, 97170, 97188, 97194):
        quest.setdefault("unresolvedRequirements", []).append("Train Apprentice Riding. The training fee and character's riding skill must be confirmed.")

    if qid == 8240:
        # m_quest.extra.required_source_items lists the nine colors as alternatives.
        # Quest text and altar object 180367 agree; the Honor Token is a reward.
        colors = json.loads(row["extra"])["required_source_items"]
        event(quest, "Destroy one Hakkari Bijou at the Altar of Zanza",
              "Stand at the altar on Yojamba Isle and use any one Hakkari Bijou from your bags.",
              spawns["object", 180367], actionItems=colors, consumesActionItem=True)
    elif qid == 95770:
        event(quest, "Find the underwater cavern at the Vile Reef",
              "Dive west of the reef and approach the cavern entrance until the discovery registers.",
              [waypoint(33, 21.7, 27.1)])
    elif qid == 92914:
        # The western pylon is the pickup. The other two are separate sites.
        for name, x, y in (("eastern", 73.5, 23.0), ("temple", 47.4, 77.7)):
            event(quest, f"Investigate the {name} pylon", f"Visit the {name} crystal in Shen'dralas.",
                  [waypoint(16651, x, y)])
    elif qid == 97220:
        # Elaine takes the report after the player places the shipment upstairs.
        quest["itemOnAccept"] = row["source_item_id"]
        shop = quest["end"]["locations"]
        event(quest, "Speak with Elaine Trias", "Ask Elaine about the delivery at the counter in the cheese shop.", shop)
        event(quest, "Place the shipment upstairs", "Go up to the locked stockroom door and use the Gatehouse Shipment from your bags. Then return downstairs to Elaine.",
              [{key: value for key, value in p.items() if key != "z"} for p in shop],
              actionItems=[quest["itemOnAccept"]], consumesActionItem=True)
    elif qid in (92481, 92484):
        quest["itemOnAccept"] = row["source_item_id"]
        event(quest, "Examine the Recall Crystal", "Use the supplied recall crystal and listen to its message before visiting the trainer.",
              quest["start"]["locations"], actionItems=[quest["itemOnAccept"]])
    elif qid in (94946, 95349):
        destination, x, y = ("Dalaran", 65.8, 83.3) if qid == 94946 else ("Mulgore", 57.93, 80.74)
        event(quest, f"Board the skycutter to {destination}", f"Wait at the dock and board the skycutter to {destination}.",
              [waypoint(16593, x, y)])
    elif qid in (975, 4321, 8305, 96896):
        title, detail = {
            975: ("Wait for Witch Doctor Mau'ari", "Stay with Mau'ari until she finishes preparing the charm."),
            4321: ("Wait for J.D. Collie", "Let J.D. finish her work before speaking to her again."),
            8305: ("Examine the Crystalline Tear", "At the gates in Silithus, interact with the tear to see the vision."),
            96896: ("Listen to Danitha and Leonid", "Stay for their conversation at Bandarion Keep before speaking to Danitha."),
        }[qid]
        event(quest, title, detail, quest["end"]["locations"])
    elif qid in (2458, 4122, 8929, 8930, 8960, 9032, 92467, 94374, 96784):
        if qid == 2458:
            title, detail, item = "Signal Taskmaster Fizzule", "At the tower, fire two flares before approaching Fizzule, then target him and /salute.", 8051
        elif qid == 4122:
            title, detail, item = "Subdue Grark Lorkrub", "Use the Thorium Shackles, weaken Grark and shackle him again before speaking to him.", 11286
        elif qid in (92467, 94374):
            title, detail, item = "Drink the Earth Sapta", "At the spirit's stone, drink the Earth Sapta to see the Minor Manifestation of Earth.", 6635
        elif qid == 96784:
            title, detail, item = "Put on the Syndicate Uniform", "Use the uniform to enter Stromgarde Keep in disguise before approaching Anastasia.", 275706
        else:
            title, detail, item = "Use the Extra-Dimensional Ghost Revealer", "Activate the revealer near the ghost and speak to the apparition.", 22115
        if row["source_item_id"] == item:
            quest["itemOnAccept"] = item
        attributes = {"eventCombatLevel": 55, "groupRecommended": True} if qid == 4122 else {}
        if item == 6635:
            attributes["consumesActionItem"] = True
        event(quest, title, detail, quest["end"]["locations"], actionItems=[item], **attributes)
