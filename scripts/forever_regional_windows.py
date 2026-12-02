"""Stationary Forever quest-window contacts in Riverglades and adjacent class chains.

See docs/quest-regional-contacts.md for the captured client records and the
scope of the comparison. Pins are the player's position during interaction.
"""

# Replace only quest interactions. Population density and non-contact spawns
# cannot be inferred from the player's location when a quest window opened.
STATIONARY = {
    257250: (16591, 26.24, 40.74),  # wounded Marshal Ryan
    257558: (16591, 66.63, 81.08),  # Demar Brant
    257591: (16591, 66.68, 81.09),  # Ashe Amberhall
    258023: (16591, 30.65, 49.02),  # Sergeant Riftan
    258031: (16591, 60.52, 47.98),  # Neza Bloodsnout
    263367: (16591, 68.18, 48.71),  # Sleebo Fizzlespout
    278088: (1519, 50.21, 51.72),   # Abigail Lawson
}

WINDOWS = {
    94879: (257591, 257591), 94888: (258023, 258023),
    94885: (None, 257558), 94886: (257558, 258023),
    94887: (257558, 257250), 94890: (258023, 258023),
    94892: (257250, 257558), 94893: (257558, 278088),
    94907: (257591, 257591), 96015: (258023, 258023),
}

# Level, minimum level and XP difficulty from the enUS quest packets.
PACKETS = {
    94879: (40, 36, 5), 94888: (44, 38, 5),
    94885: (40, 36, 5), 94886: (44, 38, 1), 94887: (47, 36, 3),
    94889: (44, 38, 5), 94890: (46, 38, 6), 94892: (47, 36, 5),
    94893: (47, 36, 5), 94907: (44, 36, 5), 96015: (43, 38, 5),
}

def apply_relations(relations, links):
    for quest, pair in WINDOWS.items():
        for role, npc in zip(("start", "end"), pair):
            if npc and not relations[quest][role]:
                relations[quest][role].append(("npc", npc))
    relations[94885]["start"] = [("item", 266427)]
    if ("npc", 251374) in relations[92467]["start"]:
        relations[92467]["start"] = [("npc", 251374)]  # Windshaper Boro issues the sapta
    # The log chain has three explicit client nextQuestIds. For Riftan,
    # the two parallel jobs and Scraps are corroborated by the quest text
    # and players' unlock reports. Unshipped prerequisites remain valid
    # completion facts imported from the player.
    for quest, required in {94886: [94879], 94887: [94885], 94888: [94886], 94889: [94886],
                            94890: [94888, 94889], 94892: [94887], 94893: [94892]}.items():
        for previous in required:
            if previous not in links[quest]["pre_all"]:
                links[quest]["pre_all"].append(previous)


def packet_fields(row, quest_xp):
    packet = PACKETS.get(row["id"])
    if not packet:
        return row
    level, minimum, difficulty = packet
    extra = {94885: {"reward_money": 2500}, 94892: {"source_item_id": 266428}}.get(row["id"], {})
    return {**row, **extra, "zone_or_sort": 16591, "level": level, "min_level": minimum,
            "races_mask": 4294967373, "xp": quest_xp[level][difficulty]}


def contact_locations(kind, identity, locations):
    if kind != "npc" or identity not in STATIONARY:
        return locations
    zone, x, y = STATIONARY[identity]
    return [{"zone": zone, "area": zone, "x": x, "y": y, "source": "quest-window"},
            *(point for point in locations if point["zone"] != zone)]


def apply_quest(quest, spawns):
    if quest["id"] == 94887:
        for obj in quest["objectives"]:
            if obj["type"] == "talk" and obj["target"] == 257250:
                obj["locations"] = quest["end"]["locations"]

    if quest["id"] == 94879:
        sites = spawns["object", 623246]
        obj = quest["objectives"][0]
        obj["locations"] = [dict(p, source="object", sourceId=623246, chance=1.0) for p in sites]
        coordinates = ", ".join(f"({p['x']:.2f}, {p['y']:.2f})" for p in sites)
        obj["instruction"] = f"Look on crates and tables in Sunnyglade's ruined houses. Pages were found at {coordinates}."
    if quest["id"] == 94888:
        quest["orderedObjectives"] = True
        obj = quest["objectives"][0]
        obj.update(type="use", name="Farholde Scouts rescued", text="Farholde Scouts rescued",
                   actionTitle="Free Farholde Scouts from their cages",
                   instruction="Use one Twilight Key on each Alliance scout cage in Twilight's Shroud. Check the cage by the gap in the fence or halfway up the southern tower.",
                   locations=[{"zone": 16591, "area": 16591, "x": x, "y": y, "source": "quest-report"}
                              for x, y in ((29.24, 45.37), (26.9, 48.0))],
                   exchangeInput={"id": 265821, "perItem": 1, "action": "Loot Twilight Keys from Twilight Champions",
                                  "locations": [dict(p, source="npc", sourceId=256799, chance=0.4358)
                                                for p in spawns["npc", 256799] if p["zone"] == 16591]})
