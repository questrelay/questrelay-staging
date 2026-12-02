"""Reviewed Classic quest_template.ReqSourceId materials present in Forever.

Use the server's final counters for credit. A template source ID often describes
an ingredient, a reusable tool or a possible reagent rather than a hand-in.
"""
EXCHANGES = {
    (746, 4703): (4702, 1, "Smash Prospector's Picks at the forge to make Broken Tools"),
    (882, 5101): (10338, 1, "Place a Fresh Zhevra Carcass at the dead tree, then defeat Ishamuhale for the fang"),
    (1136, 5811): (5810, 1, "Place a Fresh Carcass in Frostmaw's cave, then defeat Frostmaw for his mane"),
    (1182, 5852): (5851, 1, "Use Cozzle's Key to open his footlocker for the blueprints"),
    (1195, 5868): (5867, 1, "Fill the Etched Phial at the moonwell"),
    (1380, 6077): (6074, 1, "Blow the war horn, defeat the centaur waves and loot Khan Hratha's fragment"),
    (1381, 6077): (6074, 1, "Blow the war horn, defeat the centaur waves and loot Khan Hratha's fragment"),
    (1667, 6782): (6783, 1, "Unlock Dead-tooth Jack's chest for Marshal Haggard's Badge"),
    (1948, 7272): (7273, 10, "Bind ten Witherbark Totem Sticks and put the bundle in the Circle of Outer Binding"),
    (3062, 9528): (9530, 1, "Blow the horn by the Hatetalon stones, then defeat Edana for her dark heart"),
}
ASSEMBLIES = {
    (1016, 5455): ([12220] * 5 + [5456], "Use the Divining Scroll on five intact bracers", 5456),
    (1712, 6851): ([4480, 4479, 4481] * 8, "Combine the charms in Bath'rah's cauldron", None),
    (1858, 7295): ([7209], "Open Tazan's Satchel with his key and take the logbook", 7209),
    (2459, 8050): ([8049], "Open Ferocitas's Gnarlpine Necklace for Tallonkai's Jewel", None),
    (2879, 9306): ([9255, 9256, 9257, 9258, 9263], "Energize Troyas' Stave beside the Equinex Monolith", 9263),
    (3924, 11149): ([11148] * 5 + [11147], "Assemble the Samophlange Manual from its five pages and cover", None),
    (5051, 12723): ([12722, 12721], "Join the two halves of the Good Luck Charm", 12721),
}
# These final results require a sequence the planner currently cannot replay
# reliably. Inventory of the finished item or live objective credit is sufficient.
MANUAL = {
    2930: "Punch the white card at Matrix Punchograph A, then the resulting cards at B, C and D in order.",
    3528: "Perform the Sunken Temple ritual with the Egg of Hakkar, then fill the egg with the avatar's essence.",
    4763: "Fill the cleansing bowl, collect the three Blackwood foods, summon Xabraxxis and recover the talisman.",
    5096: "Bring the Flame in a Bottle and the Scourge Banner to the command tent, destroy it and plant the banner.",
    6022: "Gather seven pieces of Living Rot within their ten-minute lifetime, then grind them with the Mortar and Pestle.",
    7067: "Use the Amulet of Spirits to obtain the five Khan gems outside and inside Maraudon, then combine them.",
    8201: "Collect the five Zul'Gurub high priests' heads and string them with the Sacred Cord.",
}
VALTHALAK = {8989: 22049, 8990: 22050, 8991: 22051, 8992: 22052}


def points(spawns, kind, entity, source):
    return [{**p, "source": source, "sourceId": entity} for p in spawns.get((kind, entity), [])]


def apply(quest, row, spawns):
    qid = quest["id"]
    if qid not in AFFECTED:
        return
    quest["orderedObjectives"] = True
    for obj in quest["objectives"]:
        target = obj["target"]
        key = qid, target
        if key in EXCHANGES:
            item, n, title = EXCHANGES[key]
            obj.update(exchangeInput={"id": item, "perItem": n}, actionTitle=title)
            # Never substitute a world drop or market purchase for this specific action.
            obj["itemAction"] = title
        elif key in ASSEMBLIES:
            parts, title, supplied = ASSEMBLIES[key]
            obj.update(assemblyParts=parts, actionTitle=title)
            if supplied and row["source_item_id"] == supplied:
                quest["itemOnAccept"] = supplied
                obj["actionItems"] = [supplied]
            if qid == 1712:
                obj["locations"] = points(spawns, "object", 89931, "object")
            elif qid == 1858:
                obj["exchangeInput"] = {"id": 7208, "perItem": 1, "action": "Pickpocket Gamon for Tazan's Key",
                                        "locations": points(spawns, "npc", 6466, "interact")}
        elif qid in MANUAL:
            obj["manualAction"] = MANUAL[qid]
            obj.pop("instanceArea", None)
        elif qid == 1045 and target == 3696:
            # The Forever quest text explicitly requires the skull, which this NPC drops.
            obj.update(type="item", target=5388, name="Ran Bloodtooth's Skull",
                       itemAction="Defeat Ran Bloodtooth and loot his skull",
                       locations=[{**p, "source": "npc", "sourceId": 3696, "chance": 1} for p in obj["locations"]])
        elif qid == 1089:
            # One reusable key opens all three caches. A partial character may
            # have the key from the lantern or have already opened the caches.
            obj.update(requiredTool=5687, toolPickup=points(spawns, "object", 19595, "object"),
                       instruction="Use the Gatekeeper's Key from the lantern at the entrance to the Talon Den.")
        elif qid == 4041 and target == 11242:
            # Quest 3909 credits the elixir only when Gregan's trade (#4041) awards it.
            obj["exchangeInput"] = {"id": 11141, "perItem": 1}
        elif qid == 5206 and target == 13155:
            obj.update(itemAction="Test Fetid Skulls from Scourge Champions with the Mystic Crystal",
                       instruction="Loot and test additional skulls until five resonate. Return the crystal with them.",
                       actionItems=[13156], locations=points(spawns, "npc", 8529, "fight"))
            if row["source_item_id"] == 13156:
                quest["itemOnAccept"] = quest["requiredParcel"] = 13156
        elif qid == 8258 and target == 18880:
            if row["source_item_id"] == 18746:
                quest["itemOnAccept"] = 18746
            obj.update(actionItems=[18746],
                       instruction="Use the Divination Scryer in the Great Ossuary in Scholomance. Defeat the spirits and Death Knight Darkreaver, then loot his head.")
        elif qid == 7647:
            if row["source_item_id"] == 18804:
                quest["itemOnAccept"] = 18804
            if target == 18799:
                obj.update(actionItems=[18804, 18746],
                           instruction="Open Lord Grayson's Satchel for the Divination Scryer and barding. Use the scryer in the Great Ossuary, defeat the spirits and Darkreaver, then use the Charger's Lost Soul to redeem it.")
            elif target == 18792:
                obj.update(bagContainer=18804, itemAction="Open Lord Grayson's Satchel for the Blessed Arcanite Barding", locations=[])
        elif qid in VALTHALAK:
            tool = VALTHALAK[qid]
            if row["source_item_id"] == tool:
                quest["itemOnAccept"] = quest["requiredParcel"] = tool
            if target == 22048:
                obj["manualAction"] = "Recover the right piece from the summoned encounter and combine the left, top and right amulet pieces."
            else:
                obj.update(actionItems=[tool], actionTitle="Summon with the Brazier of Beckoning and defeat " + obj["name"])


AFFECTED = {qid for qid, _ in EXCHANGES.keys() | ASSEMBLIES.keys()} | MANUAL.keys() | VALTHALAK.keys() | {1045, 1089, 4041, 5206, 7647, 8258}

if __name__ == "__main__":
    import argparse
    import csv
    import json
    import sqlite3
    from pathlib import Path

    parser = argparse.ArgumentParser(description="Audit intermediate materials for every published structured Classic quest.")
    parser.add_argument("--classic", type=Path, required=True)
    parser.add_argument("--quests", type=Path, default=Path("public/data/forever/quests.json"))
    parser.add_argument("--out", type=Path, default=Path("docs/quest-source-materials.csv"))
    args = parser.parse_args()
    quests = {q["id"]: q for q in json.loads(args.quests.read_text(encoding="utf-8")) if q["objectives"]}
    prior = {
        28: "shrine-bauble", 29: "shrine-bauble", 30: "shrine-pendant-halves", 272: "shrine-pendant-halves",
        498: "separate-prisoner-keys", 654: "field-testing-kit-and-samples", 905: "feather-per-nest",
        1471: "summon-with-returned-tool", 1474: "summon-with-returned-tool", 1504: "summon-with-returned-tool",
        1513: "summon-with-returned-tool", 1689: "summon-with-returned-tool", 1739: "summon-with-returned-tool",
        1846: "break-looted-shinbones", 2932: "skulls-and-pike", 2994: "hexx-cage-key",
        3909: "supplier-4041-bait-and-evoroot", 4293: "test-slime-samples", 4294: "test-slime-samples",
        5149: "doll-parts", 6142: "open-shelled-clams", 6395: "samuel-remains",
        1045: "loot-specified-skull", 1089: "one-reusable-lantern-key", 5206: "test-looted-skulls",
        7647: "scryer-satchel-and-redeemed-soul",
    }
    classes = {**prior, **dict.fromkeys((q for q, _ in EXCHANGES), "collect-material-then-use"),
               **dict.fromkeys((q for q, _ in ASSEMBLIES), "collect-components-then-assemble"),
               **dict.fromkeys(MANUAL, "confirmed-objective-or-final-item"),
               **dict.fromkeys(VALTHALAK, "summoning-brazier-and-confirmed-amulet")}
    rows = set()
    with sqlite3.connect(args.classic.resolve().as_uri() + "?mode=ro", uri=True) as database:
        database.row_factory = sqlite3.Row
        selector = " OR ".join(f"ReqSourceId{i} > 0" for i in range(1, 5))
        for r in database.execute("SELECT * FROM quest_template WHERE " + selector):
            qid = r["entry"]
            if qid not in quests:
                continue
            for i in range(1, 5):
                item = r[f"ReqSourceId{i}"]
                if item > 0:
                    rows.add((qid, item, r[f"ReqSourceCount{i}"], classes[qid]))
    assert {r[0] for r in rows} == set(classes), "Review changed source-material coverage before publishing."
    with args.out.open("w", newline="", encoding="utf-8") as output:
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(("quest_id", "source_item", "classic_source_count", "reviewed_handling"))
        writer.writerows(sorted(rows))
    print(f"{len(classes)} structured quests, {len(rows)} distinct source-material records")
