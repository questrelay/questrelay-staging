"""Actions in Classic quest_template.ReqSpellCast corroborated by Forever.

The two Symbol of Life resurrections are handled in reviewed_interactions.
The other 11 shipped quests with fixed spell slots follow here. ReqSourceId
and the Forever item/drop records identify the materials used for the cast.
"""

SUPPLIED = {877: 5068, 2561: 8149, 2932: 15002, 3825: 11079, 5163: 12928, 5165: 12906, 6381: 16208}
INGREDIENTS = {
    (498, 1721): (3467, 1, "Free Drull with the Dull Iron Key"),
    (498, 1722): (3499, 1, "Free Tog'thar with the Burnished Gold Key"),
    (2994, 144070): (9472, 1, "Unlock Sharpbeak's cage with Hexx's Key"),
    (6395, 178090): (16333, 1, "Bury Samuel's Remains at Marla's grave"),
    (2932, None): (9320, 20, "Assemble and plant Nimboya's Laden Pike"),
}


def apply(quest, row):
    qid = quest["id"]
    if qid not in SUPPLIED and qid not in (498, 905, 2994, 6395):
        return
    quest["orderedObjectives"] = True
    tool = SUPPLIED.get(qid)
    if tool and row["source_item_id"] == tool:
        quest["itemOnAccept"] = tool
    for obj in quest["objectives"]:
        if tool:
            obj["actionItems"] = [tool]
        if qid == 5163:
            obj.update(type="use", actionTitle="Scare " + obj["name"],
                       instruction="Use Umi's Mechanical Yeti on this friend to frighten them.",
                       locations=[{**p, "source": "interact", "sourceId": obj["target"]} for p in obj["locations"]])
            quest["requiredParcel"] = tool
        elif qid == 6381:
            quest["requiredParcel"] = tool
            obj.update(actionTitle="Plant Gaea Seeds", instruction="Use the Enchanted Gaea Seeds in the dirt mounds, then return the remaining seeds to Tammra.")
        elif qid == 2561:
            obj.update(actionTitle="Defeat Rageclaw and release his spirit",
                       instruction="After defeating Rageclaw, use the Voodoo Charm on his corpse.")
        elif qid == 5165:
            obj["actionTitle"] = "Douse the " + obj["name"] + " with Purified Moonwell Water"
        elif qid == 877:
            obj["actionTitle"] = "Test the Dried Seeds at the Bubbling Fissure"
        elif qid == 3825:
            obj["actionTitle"] = "Plant Gor'tesh's head in the soft dirt mound"
        elif qid == 2932:
            obj["instruction"] = "Attach 20 Witherbark Skulls to Nimboya's Pike, then use the laden pike at a Witherbark village."
            obj["locations"] = [dict(zone=47, area=47, x=23.41, y=58.06, source="quest-report")]
        ingredient = INGREDIENTS.get((qid, obj["target"]))
        if qid == 905:
            ingredient = (5165, 1, "Place a Sunscale Feather on the " + obj["name"])
        if ingredient:
            item, count, title = ingredient
            obj.update(actionTitle=title, exchangeInput={"id": item, "perItem": count})
