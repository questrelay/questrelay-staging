"""Forever prerequisite corrections to the merged quest database."""

# The quest descriptions and faction variants identify which delivery unlocks
# each follow-up. Keep unrelated, optional directions to a giver as breadcrumbs.
# https://www.wowhead.com/forever/quest=95748/the-gurubashi-legends-of-old
# https://warcraft.wiki.gg/wiki/Murloc_Gills
# https://warcraft.wiki.gg/wiki/Highland_Hides
# https://www.wowhead.com/forever/quest=93227/buying-friendship-gelkis
# Players tested approaching Modera before An Alarming Request and could
# not start the Alliance version. The Horde variant has its own chain.
# https://www.wowhead.com/forever/quest=92458/heart-of-disruption#comments
DELIVERIES = {92458: 92432, 92744: 92742, 95748: 629, 98815: 484, 93226: 93224, 93227: 93224,
              94872: 93225, 94873: 93225}
LIBRARIANS = (211022, 211033)
# Each book has its own one-time donation quest shared by the two librarians.
# https://www.wowhead.com/forever/guide/library-book-locations-and-rewards
BOOK_REWARDS = {97286: (1, None), 78150: (10, None), 79536: (20, 78150), 82208: (25, 79536)}


def apply(quest, books):
    qid = quest["id"]
    if qid in DELIVERIES and DELIVERIES[qid] not in quest["preAll"]:
        quest["preAll"].append(DELIVERIES[qid])
    if qid in DELIVERIES and DELIVERIES[qid] in quest["breadcrumb"]:
        quest["breadcrumb"].remove(DELIVERIES[qid])
    if qid in (93226, 94872, 93227, 94873):
        # The tote can only be delivered at Neutral or better with this clan.
        quest["repObjectives"] = [[93 if qid in (93226, 94872) else 92, 0]]
    if qid == 79192:
        # Both notes lead to Stepping Stones, but each is faction-exclusive.
        quest["preAll"] = [q for q in quest["preAll"] if q not in (79007, 79008)]
        quest["preAny"] = [79007, 79008]
    if qid == 79360:
        # ATT names the three Call of Air offers by trainer city / Skyborne race.
        # Orgrimmar and Thunder Bluff are mutually exclusive routes to the same totem.
        # https://github.com/ATTWoWAddon/AllTheThings/blob/81acb8fae87db5782055dbe0a25d2fd01c4209c1/.contrib/.db/forever/zones/kalimdor/thousand%20needles.lua#L162-L175
        rites = [1531, 1532, 96136]
        quest["preAll"] = [required for required in quest["preAll"] if required not in rites]
        quest["preAny"] = sorted(set(quest["preAny"]) | set(rites))
    if qid == 79361:
        # Forever packets 1.60.1.70840 through 71139 allow the race, and ATT
        # explicitly assigns this quest to HORDE_SHAMANS, including Windshapers.
        # https://github.com/ATTWoWAddon/AllTheThings/blob/81acb8fae87db5782055dbe0a25d2fd01c4209c1/.contrib/.db/forever/.config/constants/races.lua#L15-L23
        quest["races"] |= 1 << 33
    if qid in BOOK_REWARDS:
        count, previous = BOOK_REWARDS[qid]
        quest.update(preAny=sorted(books), preCount=count, preAll=[previous] if previous else [])
    if qid in books:
        quest.update(instantTurnIn=True, start=quest["end"], sourceItem=None)
        quest.pop("alternateStarterItems", None)
