"""ItemSparse.StartQuestID agreed by both Forever client builds in quest-starter-levels.py."""
import json
from collections import defaultdict
from pathlib import Path

TABLE = Path(__file__).resolve().parents[1] / "src" / "core" / "questStarterLevels.json"
CLIENT_ITEMS = {int(item): values for item, values in json.loads(TABLE.read_bytes()).items()}
BY_QUEST = defaultdict(list)
for item, row in CLIENT_ITEMS.items():
    BY_QUEST[row[0]].append(item)

# Display_lang in the same two builds. The smaller world database is missing
# these item definitions, including the unplaced legacy tokens. No drop is implied.
NAMES = {
    6766: "Flayed Demon Skin (old2)", 17115: "Squirrel Token", 17116: "Squirrel Token",
    20946: "Tactical Task Briefing III", 21246: "Combat Task Briefing I", 21247: "Combat Task Briefing II",
    212748: "Tattered Note", 272319: "Tattered Note",
}
for offset, roman in enumerate("I II III IV V VI VII VIII IX X XI XII XIII XIV XV XVI XVII XVIII".split()):
    for item in BY_QUEST[81730 + offset]:
        NAMES[item] = "Nightmare Incursions: Duskwood Mission " + roman


def add_missing_items(items, names):
    for item, name in NAMES.items():
        quest, level = CLIENT_ITEMS[item][:2]
        items.setdefault(item, dict(id=item, name=name, item_level=None, required_level=level, start_quest=quest))
        names.setdefault(item, name)


def apply(q, raw_source, start_relations, names):
    verified = BY_QUEST.get(q["id"])
    if not verified:
        return
    offered = {kind for kind, _ in start_relations} & {"npc", "object"}
    writ = q["name"].startswith(("Craftsman's Writ - ", "Craftsman's Writ: ")) and not offered
    if writ or (not q["start"] and not q["sourceItem"] and not offered):
        # An item-start link does not locate a source. Retain the document as
        # a carried prerequisite; its recipient is only a hand-in contact.
        item = q["sourceItem"] if q["sourceItem"] in verified else verified[0]
        q["sourceItem"] = item
        q["start"] = dict(type="item", id=item, name=names[item], zone=None, x=None, y=None, locations=[])
        if writ:
            q["requiredWrit"] = item
    alternatives = set(q.get("alternateStarterItems", ())) | set(verified)
    alternatives.discard(q["sourceItem"])
    if alternatives:
        q["alternateStarterItems"] = sorted(alternatives)

    # All three Silithus texts require the numbered briefing at hand-in. The
    # Classic quest_template confirms the canonical copy issued on acceptance.
    if q["id"] in (8536, 8770, 8771) and raw_source == q["sourceItem"] and "You must also bring" in q["objectivesText"]:
        q["requiredParcel"] = q["itemOnAccept"] = raw_source
    # Veyric offers these Forever quests directly. The book and ritual totems
    # named in his text are issued supplies, separate from the legacy notes.
    if (q["id"], raw_source) in ((79358, 274483), (96135, 268582)):
        q["itemOnAccept"] = raw_source
        if q["id"] == 96135:
            for objective in q["objectives"]:
                if objective.get("target") == 212792:
                    objective.update(requiredTool=raw_source, itemAction="Use the Corrupted Totems and collect the Eye of the Tempest",
                                     instruction="Place the Corrupted Totems at the steam pools in Thousand Needles, defeat the Ravaging Tempest, and take its eye.")
