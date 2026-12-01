"""Recognize variable object loot before quest-specific links are shortlisted."""

from collections import Counter


# The Felwood salve quests require the bearer of a Cenarion Beacon to collect
# these materials in Felwood. A shared herb or vein template has other zones.
SALVE_MATERIALS = {11512, 11513, 11514, 11515}


def material_locations(item, locations):
    return [p for p in locations if p["zone"] == 361] if item in SALVE_MATERIALS else locations


def salve_tool(quest):
    contact = quest.get("start")
    if not contact or contact["type"] != "npc" or contact["id"] not in (9528, 9529):
        return
    for objective in quest["objectives"]:
        if objective.get("type") == "item" and objective.get("target") in SALVE_MATERIALS:
            # VMaNGOS gossip scripts 2207/2208 cast Create Cenarion Beacon.
            objective.update(requiredTool=11511, toolPickup=[{**p, "source": "interact", "sourceId": contact["id"]}
                                                             for p in contact["locations"]])


def apply_reference_yields(item_sources, npcs):
    # Both Boxes of Assorted Parts use identical VMaNGOS tables (2953, 2955).
    # The unweighted entries in groups 1 and 2 share the remainder after the
    # 10% Crude Scope or 6% Standard Scope roll. Three entries award 1-2 units.
    for item, imported, average in (
        (4359, 0, .30 * 1.5), (4361, 0, .30), (4363, 0, .30), (4405, .10, .10),
        (4371, 0, .94 / 3), (4377, 0, .94 / 3 * 1.5), (4382, 0, .94 / 3), (4406, .06, .06),
        (4364, 1, 1.5),
    ):
        for source in item_sources[item]:
            if source["type"] == "object" and source["id"] in (19019, 19020) and source["chance"] == imported:
                source["chance"] = average
                source.pop("randomLoot", None)

    # Felwood object loot and references 12010/12012/12013/12014 give 1-3
    # Fel Creep 50% of the time with condition 80 (Felwood + beacon).
    for item, ids, average in (
        (11514, {142141, 142145, 176587, 176636, 176637, 176638, 176639, 176640, 176641, 176642}, 1.0),
    ):
        for source in item_sources[item]:
            if source["type"] == "object" and source["id"] in ids and source["chance"] in (0, 0.5):
                source["chance"] = average
                source.pop("randomLoot", None)

    # VMaNGOS skinning_loot_template, item 11512, condition 80. These are
    # the Felwood beasts with ordinary placed spawns; the skin is gathered
    # after looting. The usable rank covers the camp's highest NPC level.
    for npc in (7125, 7126, 8956, 8957, 8958, 8959, 8960, 8961, 14339):
        record = npcs.get(npc)
        if not record or not record["max_level"]:
            continue
        source = next((s for s in item_sources[11512] if s["type"] == "npc" and s["id"] == npc), None)
        if source is None:
            source = {"type": "npc", "id": npc}
            item_sources[11512].append(source)
        source.update(chance=0.5, skinningSkill=5 * record["max_level"])


def variable_loot_objects(rows, object_names, item_names):
    counts = Counter()
    named_pickups = set()
    for row in rows:
        if row["from_type"] != "object":
            continue
        obj = row["from_id"]
        counts[obj] += 1
        name = object_names.get(obj)
        if row["chance"] == 1 and name and name.casefold() == (item_names.get(row["item_id"]) or "").casefold():
            named_pickups.add(obj)

    # Named quest pickups can have unrelated Questie links. For instance,
    # VMaNGOS gameobject loot 2145 (Alterac Granite) and 2420 (Dirt-stained
    # Map) each contain just their namesake at 100%. Ordinary chests, food
    # crates and mining nodes can instead offer a random selection even
    # when their entire catalog is only a handful of entries.
    containers = {"chest", "strongbox", "footlocker", "crate", "coffer", "cache", "vein", "deposit", "safe"}
    return {obj for obj, count in counts.items() if count > 1 and (
        count >= 50 or obj in named_pickups or
        containers.intersection((object_names.get(obj) or "").casefold().split())
    )}
