"""Quest availability omitted from the normalized Forever link table.

Reviewed against QuestieDB aa1d7e7294596cf50a6fd0946dfae0d969cb9623,
src/corrections/Forever/{legacy/classicQuestFixes,foreverQuestFixes}.lua,
the VMaNGOS quest_template signed PrevQuestId/RequiredCondition fields and
the corresponding Wowhead Forever quest pages. Questie's childQuests and
parentQuest also group related quests that do not require an active parent.
"""

import json

# ClassicDB quest_template.RequiredCondition checks each realm-wide resource goal.
# An individual character profile contains neither its realm's quota nor event phase.
WAR_EFFORT_SUPPLIES = {8492, 8493, 8494, 8495, 8499, 8500, 8503, 8504, 8505, 8506, 8509, 8510,
    8511, 8512, 8513, 8514, 8515, 8516, 8517, 8518, 8520, 8521, 8522, 8523, 8524, 8525, 8526, 8527,
    8528, 8529, 8532, 8533, 8542, 8543, 8545, 8546, 8549, 8550, 8580, 8581, 8582, 8583, 8588, 8589,
    8590, 8591, 8600, 8601, 8604, 8605, 8607, 8608, 8609, 8610, 8611, 8612, 8613, 8614, 8615, 8616}

# ClassicDB game_event_creature/game_event_gameobject: every spawn of EVERY
# published Forever contact for these hand-ins is tied to these phase(s).
# Include completed-phase reward NPCs separately from first-phase officers.
WAR_EFFORT_COLLECTION = WAR_EFFORT_SUPPLIES | set(range(8792, 8798)) | set(range(8846, 8856))
WAR_EFFORT_OFFICERS = set(range(8811, 8827)) | set(range(8830, 8846))
WAR_EFFORT_EXCHANGES = WAR_EFFORT_SUPPLIES | WAR_EFFORT_OFFICERS | set(range(8846, 8856))
INVASION_ONLY = {9085, 9153, 9154, 9260, 9261, 9262, 9263, 9264, 9265, 9292, 9295, 9299, 9300, 9301, 9302, 9304, 9310}
INVASION_REWARDS = {9094, 9317, 9318, 9320, 9321, 9333, 9334, 9335, 9336, 9337, 9341, 9343}

# The NPC offers these normal quests while their parent is in the log. An
# already accepted quest remains actionable on an imported character.
PICKUP_WHILE_ACTIVE = {
    339: 338, 340: 338, 341: 338, 342: 338,  # Green Hills chapters
    4962: 1799, 4963: 1799,  # Warlock's choice of shard; server condition 1799
    7645: 7643,  # Manna-Enriched Horse Feed
    8599: 8597,  # Love Song for Narain
    2842: 2841,  # Sovik offers Chief Engineer Scooty after picking up Rig Wars.
}

# These are Method=0 single interactions. Both the classic template and the
# Forever quest/source data identify their parent. Where the normalized
# parent was cleared, the signed ID is corroborated by Wowhead Forever's
# "Requires In Progress" entry (the two paladin Symbol of Life replacements).
INSTANT_WHILE_ACTIVE = {
    254: 253,                       # Open Eliza's coffin
    308: 310, 403: 310,             # Distract Jarven at the guarded barrel
    349: 348,                       # Have Unbagwa call Mokk
    410: 409, 431: 409,             # Light the candle at Lillith's table
    779: 717, 795: 793,             # Activate the Seal of the Earth
    926: 924,                       # Flawed Power Stone
    1714: 1712,                     # Essence of the Exile
    1789: 1783, 1790: 1786,         # Replace the paladin's Symbol of Life
    4561: 4294, 4661: 4293,         # Test samples at the Undercity apparatus
    6545: 6543, 6546: 6543, 6547: 6543,  # Warsong reports
    8508: 8507, 8732: 8731,         # Sign Alliance/Horde Field Duty papers
    1464: 1526,  # Replace Fire Sapta while Call of Fire is active.
    4785: 4784,  # Xizk provides the thread for Menara while the order is active.
    5421: 5386,  # Five Shellfish for one Bloodbelly Fish at Jinar'Zillen.
}

# Condition 537 requires rewarded quests 4962 AND 4976; condition 539
# likewise requires 4963 AND 4976. Excluding the opposite shard alone
# would incorrectly unlock both rewards on a character with neither shard.
# An Easy Pickup requires Passing the Burden (3448). Arcane Runes (3449)
# is the related quest whose objective makes use of the flare.
COMPLETED = {930: (918, 919), 3450: (3448,), 4964: (4962, 4976), 4975: (4963, 4976), 7629: (7564,), 8251: (8250,)}

# Forever's normalized alternatives merge independent chains. The NPCs, class
# quest series and Classic template agree on the specific previous hand-in.
# Completing another city's mutually exclusive training does not unlock these.
PERSONAL_BRANCH = {
    1502: 1498, 1640: 1639, 1680: 1678, 1681: 1680, 1686: 1683, 1820: 1819, 1821: 1820,
    1517: 1516, 1520: 1519,  # The shaman who prepares the sapta gives that area's directions.
    8966: 8962, 8967: 8963, 8968: 8964, 8969: 8965,
    8989: 8986, 8990: 8985, 8991: 8987, 8992: 8988,
}

# Exact availableUntilCompleted/availableStartingWith keys of the two
# QuestieDB Forever correction sources cited above. Replacements stay
# available throughout a chain, including while the closing quest is active.
UNTIL_COMPLETED = {
    960: 949, 961: 950, 972: 96, 1103: 96, 1282: 1302, 1301: 1282,
    1462: 1521, 1463: 1518, 1464: 1526,
    2259: 2281, 2260: 2281, 2298: 2281, 2299: 2281, 2300: 2281,
    3375: 2361, 3451: 3449, 3483: 3449, 4023: 3481, 4785: 4784, 6382: 6383,
    92464: 92465, 94472: 94374, 94473: 94467, 96243: 94373,
}
AFTER_STARTING = {92595: 92514, 92596: 93461}

# Match by quest AND required item. Each listed child grants the exact
# required item as a guaranteed turn-in reward.
SUPPLIERS = {
    338: {2756: 339, 2757: 340, 2758: 341, 2759: 342},
    1654: {6993: 1655, 7083: 1442},  # Bailor refines the ore, Thundris purifies the gem.
    1712: {6851: 1714},
    6543: {16763: 6545, 16765: 6546, 16764: 6547},
    7643: {18775: 7645},
    8507: {20810: 8508},
    8731: {20810: 8732},
}


def apply(q, row):
    qid = q["id"]
    extra = json.loads(row["extra"] or "{}")
    if extra.get("disabled_by_quest"):
        q["unavailableWhileActive"] = extra["disabled_by_quest"]
    specialization = extra.get("required_specialization")
    if specialization == 202:
        # QuestieProfessions.HasSpecialization(ENGINEERING) means no school chosen.
        q["unavailableSpells"] = [20219, 20222]
    elif specialization:
        q["requiredSpell"] = specialization
    if extra.get("required_ranks"):
        # Omarion's Handbook is the non-Artisan route, including players without these professions.
        q["excludedArtisanSkills"] = [skill for skill, rank in extra["required_ranks"] if rank == -4]
    if qid in WAR_EFFORT_SUPPLIES:
        q["liveOffer"] = "The Ahn'Qiraj war effort must still need this material on your realm."
    if qid in WAR_EFFORT_EXCHANGES and not row["xp"]:
        # The material, signet and supply-box exchanges list items/standing
        # only. Recorded Forever quests use QuestXP difficulty 0 and Classic
        # has zero XP-conversion money for all 102. Keep future positive data.
        q["xp"] = 0
    if qid in WAR_EFFORT_COLLECTION:
        q["liveTurnIn"] = "The Ahn'Qiraj war effort collection officer must be present on your realm."
    if qid in WAR_EFFORT_OFFICERS:
        q["liveTurnIn"] = "The Ahn'Qiraj commendation officer must be present on your realm."
    if qid == 8743:
        q["liveOffer"] = "The Scarab Gong must still be available on your realm during the opening of Ahn'Qiraj."
        q["liveTurnIn"] = q["liveOffer"]
    if qid in INVASION_ONLY:
        q["liveTurnIn"] = "The Scourge Invasion must be active for this hand-in contact to appear."
    if qid in (9085, 9153, 9154, 9292, 9310) and not row["xp"]:
        # Four or five Forever builds per ID report level 60, XP tier 0
        # and multiplier 1; QuestXP[60][0] is zero. The crystal deliveries
        # also have observed zero XP in m_quest. Suppress the generic fallback.
        q["xp"] = 0
    if 9260 <= qid <= 9265:
        circle = next(o for o in q["objectives"] if o["type"] == "trigger")
        stones = next(o for o in q["objectives"] if o["target"] == 22892)
        # Each city's quest packet names its own exposed circles and the camp
        # around them. Reuse carried stones from any source.
        zones = {p["zone"] for p in circle["locations"]}
        local_farms = [p for p in stones["locations"] if p["zone"] in zones]
        if not local_farms:
            raise ValueError(f"Missing matching Scourge circle and stone farm for quest {qid}")
        stones["locations"] = local_farms
        circle["instruction"] = "Step inside one of the glowing runic circles at the invading Scourge camp."
        q["liveTurnIn"] = f"Collect three Dim Necrotic Stones from the camp and step inside a glowing circle. Return to {q['end']['name']} during the Scourge Invasion."
    if qid in (9292, 9310):
        # PallidHorrorAI::JustDied summons the crystal where the boss fell.
        # A recorded corpse in another capital is not a permanent pickup.
        start = q["start"]
        q["liveOffer"] = f"During the Scourge Invasion, speak to the {start['name']} left where a Pallid Horror died."
        start.update(zone=None, area=None, x=None, y=None, locations=[], instruction=q["liveOffer"])
        q["liveTurnIn"] = f"Bring the {start['name']} to {q['end']['name']} during the Scourge Invasion."
    if qid in INVASION_REWARDS:
        q["liveTurnIn"] = "The Argent outfitter or quartermaster must be present in the invasion or its reward phase."
    if qid in (7905, 7907, 7927, 7928, 7929):
        q["liveTurnIn"] = "Check the current location and opening of the Darkmoon Faire before visiting its hand-in contact."
    if qid == 7703:
        q["liveOffer"] = "Captain Kromcrush offers this quest while you have the King of the Gordok tribute buff."
        q["liveTurnIn"] = "Visit Captain Kromcrush in a successful Dire Maul tribute run while the King of the Gordok buff is active."
    if qid == 215:
        q["start"]["instruction"] = "Follow Private Thorsen from the Rebel Camp and save him from the Kurzen ambush. Speak to him before he returns to camp."
    if qid == 5122:
        q["liveOffer"] = "Aurius must still be in the chapel by the Stratholme service entrance for this run."
        q["start"]["instruction"] = q["liveOffer"]
        q["liveTurnIn"] = "Get the medallion from Malor's Strongbox in the Scarlet Bastion. Give it to Aurius while he is still in the chapel by the service entrance."
        for objective in q["objectives"]:
            if objective.get("target") == 12845:
                objective["instruction"] = "Open Malor's Strongbox beside Malor the Zealous in the western Scarlet Bastion."
    if qid == 5125:
        q["liveOffer"] = "Someone must give Aurius the Medallion of Faith. Defeat Baron Rivendare with him, then speak to him on the floor."
        q["liveTurnIn"] = q["liveOffer"]
    if qid == 3450:
        # Classic's condition accepts either taken or rewarded. Forever also lists 3449 as this quest's parent.
        q["availableAfterStarting"] = 3449
    if qid in (1462, 1463):
        # Forever opens the replacement after the quest where Classic requires
        # it to still be active. No common offer window has been verified.
        q["liveOffer"] = "Ask your starter-area shaman for a replacement Earth Sapta. The available records disagree about when it is offered."
    if qid == 310:
        # The parent is already marked ready while the barrel is still guarded.
        # The two real Method=0 interactions must run before the swap, in this order.
        q["turnInHelpers"] = [403, 308]
        q["end"]["instruction"] = "Once Jarven leaves and the barrel becomes usable, switch the barrels in the basement while Jarven is away. Take Return to Marleth at the same barrel before he returns."
    if qid == 1190:
        # Keeping Pace is marked ready before Rizzle leaves his normally guarded plans.
        q["turnInHelpers"] = [1191]
        q["end"]["instruction"] = "Open the plans on the floor of the western hut while Rizzle investigates the explosion. If he returns, ask Zamek to distract him again."
    if qid == 1191:
        # Both Forever quest packets report Method 0. Classic's reward script
        # starts Zamek's run; the parent must remain active until the plans open.
        q.update(instantTurnIn=True, activeParent=1190)
        q["end"]["instruction"] = "Tell Zamek to start the diversion, then go straight to Rizzle's hut."
    if qid == 1194:
        # The same triggered object offers the follow-up before Rizzle returns.
        q["offeredAtTurnIn"] = 1190
    for side in ("start", "end"):
        ref = q.get(side)
        if ref and ref["type"] == "npc" and ref["id"] == 8379:
            # Meeting with the Master casts teleport spell 12510 on the player.
            ref["instruction"] = "If you are below the cliffs, speak to Sanath Lim-yo at 28.1, 50.1 and choose Meeting with the Master. Follow the uphill path to Xylem's tower."
    if qid in PERSONAL_BRANCH:
        q["preAny"] = [PERSONAL_BRANCH[qid]]
        q["breadcrumb"] = [p for p in q["breadcrumb"] if p != PERSONAL_BRANCH[qid]]
    if qid in (*range(8962, 8966), *range(8985, 8989)):
        # Bodley assigns a component, which then determines the boss. His
        # per-character assignment is only known after the offer is accepted.
        q["liveOffer"] = "Bodley assigns one of four components. Accept your assignment and sync your quest log."
    if qid in PICKUP_WHILE_ACTIVE:
        q["pickupWhileActive"] = PICKUP_WHILE_ACTIVE[qid]
    if qid in INSTANT_WHILE_ACTIVE:
        q.update(activeParent=INSTANT_WHILE_ACTIVE[qid], instantTurnIn=True, xp=row["xp"] or 0)
    for parent in COMPLETED.get(qid, ()):
        if parent not in q["preAll"]:
            q["preAll"].append(parent)
    if qid in UNTIL_COMPLETED:
        q["unavailableAfter"] = UNTIL_COMPLETED[qid]
    if qid in AFTER_STARTING:
        q["availableAfterStarting"] = AFTER_STARTING[qid]
    if qid == 1799:
        # Menara asks the player to choose one of the two acolytes BEFORE
        # bringing the Infernal Orb to Tabetha. Either pickup closes the other.
        q["pickupChoice"] = [4962, 4963]
    if qid == 4961:
        # Questie's preQuestGroup comment explicitly expands 4962 to 4962+4963:
        # both paths lead to Tabetha's cleansing. The two shards are exclusive.
        q["preAll"] = [1799]
        q["preAny"] = [4962, 4963]
    if qid in (4964, 4975):
        for obj in q["objectives"]:
            if obj.get("target") == 6266:
                obj.update(type="talk", actionTitle="Wait for Menara Voidrender to finish the orb")
    if qid in (4962, 4963):
        tool = "Felhas Ruby" if qid == 4962 else "Infus Emerald"
        target = "a felhound" if qid == 4962 else "an infernal"
        for obj in q["objectives"]:
            if obj.get("target") in (12648, 12649):
                obj.update(itemAction=f"Use the {tool} to capture {target}'s spirit",
                           instruction="Use the gem on the weakened demon before it dies.")
    if qid == 6543:
        # https://www.wowhead.com/forever/item=16783/bundle-of-reports
        q.update(itemOnAccept=16783, suppliedBundle={"id": 16783, "item": 16746, "count": 3})
    if qid == 924:
        for obj in q["objectives"]:
            if obj.get("target") == 3525:
                obj.update(supplierQuest=926, exchangeInput={"id": 4986, "perItem": 1},
                           actionTitle="Place the Flawed Power Stone on the Altar of Fire",
                           instruction="Take a fresh stone from Ak'Zeloth's table before heading to Dreadmist Peak.")
    if qid in (8507, 8731):
        q["itemOnAccept"] = 21143  # Unsigned Field Duty Papers
    if qid in (7643, 7644):
        # The spirit appears at Tendris Warpwood after his death, inside Dire
        # Maul West. 10023 is the instance area; the projected location in
        # m_spawn is distinct from its ui_map=237 floor coordinates.
        point = {"zone": 10023, "area": 10023, "x": 28.82, "y": 48.35}
        ref = q["end" if qid == 7643 else "start"]
        ref.update(**point, locations=[point],
                   instruction="Inside Dire Maul West, defeat Tendris Warpwood and speak to the spirit at his body.")
    if qid == 7645:
        q["end"]["instruction"] = "Bring 20 Enriched Manna Biscuits and 50 gold for the feed."
    if qid in (8508, 8732):
        # https://www.wowhead.com/forever/item=23024/prepared-field-duty-papers
        attacker = "Hive'Zora Abomination" if qid == 8508 else "Hive'Regal Hunter-Killer"
        for obj in q["objectives"]:
            if obj.get("target") == 23024:
                obj.update(exchangeInput={"id": 21143, "perItem": 1},
                           itemAction="Prepare the Unsigned Field Duty Papers",
                           instruction=f"Use the unsigned papers from your bags. Help the troops defeat the {attacker}, "
                                       "then ask the surviving commander for a signature.",
                           locations=[{**p, "source": "interact", "sourceId": q["end"]["id"]}
                                      for p in q["end"]["locations"]])
    for obj in q["objectives"]:
        supplier = SUPPLIERS.get(qid, {}).get(obj.get("target"))
        if supplier and obj["type"] == "item":
            obj["supplierQuest"] = supplier


def apply_item_exchanges(quests):
    # Each raw sample buys one box at the apparatus. Only some boxes contain
    # the requested result. Use the Classic item_loot_template rates as an
    # estimate, and retain the actual quest counter as the player's target.
    # https://www.wowhead.com/forever/item=15102/ungoro-tested-sample
    # https://www.wowhead.com/forever/item=15103/corrupt-tested-sample
    for parent, helper, item, chance in ((4293, 4661, 12234, 0.263), (4294, 4561, 12236, 0.30)):
        if parent not in quests or helper not in quests:
            continue
        sample = quests[helper]["objectives"][0]
        box = quests[helper]["rewardItems"][0]["id"]
        bowl = "red bowl for Felwood" if parent == 4293 else "green bowl for Un'Goro"
        for obj in quests[parent]["objectives"]:
            if obj["target"] != item:
                continue
            obj.update(exchangeInput={"id": sample["target"], "perItem": 1 / chance, "resultBox": box,
                                      "locations": sample["locations"],
                                      "action": f"Gather {sample['name']} for testing (estimated)"},
                       itemAction=f"Test samples for {obj['name']}",
                       instruction=f"Use the {bowl} beside Chemist Fuely. Turn in one raw sample and open the tested sample "
                                   "in your bags before testing another. Repeat until the quest counter is full. "
                                   "If you run out, gather more raw samples. The count is a Classic drop-rate estimate.",
                       locations=[{**p, "source": "object", "chance": 1} for p in obj["locations"]])
