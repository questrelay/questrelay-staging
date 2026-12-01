"""Cross-check Forever parcels against the Classic world quest_template.

Regenerate the compact evidence table with this script and two SQLite inputs,
the CMaNGOS Classic world database and Factoruide's Forever database.
Only quest IDs and parcel item IDs are published.
"""
import argparse
import csv
import sqlite3
from pathlib import Path

TABLE = Path(__file__).with_name("forever-courier-parcels.csv")


def load():
    with TABLE.open(newline="", encoding="utf-8") as source:
        return {int(row["quest_id"]): int(row["parcel_item"]) for row in csv.DictReader(source)}


def apply(quest, source_item, starters, parcels):
    parcel = parcels.get(quest["id"])
    if not parcel or parcel != source_item or quest["objectives"] or quest.get("unresolvedRequirements") or quest.get("routeRestriction"):
        return
    # An explicit item-start relation is a different fact from a parcel supplied
    # by the giver. Never make the latter a way to pick up a missing quest.
    if quest.get("sourceItem") == parcel and parcel not in starters:
        quest["sourceItem"] = None
    quest["requiredParcel"] = quest["itemOnAccept"] = parcel


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--classic", type=Path, required=True)
    parser.add_argument("--forever", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=TABLE)
    args = parser.parse_args()
    with sqlite3.connect(args.classic.resolve().as_uri() + "?mode=ro", uri=True) as database:
        database.execute("ATTACH ? AS forever", (args.forever.resolve().as_uri() + "?mode=ro",))
        rows = database.execute("""
            SELECT q.id, q.source_item_id FROM forever.m_quest AS q
            JOIN main.quest_template AS c ON c.entry = q.id AND c.SrcItemId = q.source_item_id
            WHERE q.status = 'available' AND c.SrcItemId > 0 AND c.SrcItemCount = 1
              AND c.ReqItemId1 = c.SrcItemId AND c.ReqItemCount1 = 1
              AND c.ReqItemId2 = 0 AND c.ReqItemId3 = 0 AND c.ReqItemId4 = 0
              AND c.ReqCreatureOrGOId1 = 0 AND c.ReqCreatureOrGOId2 = 0
              AND c.ReqCreatureOrGOId3 = 0 AND c.ReqCreatureOrGOId4 = 0
              AND c.ReqSpellCast1 = 0 AND c.ReqSpellCast2 = 0 AND c.ReqSpellCast3 = 0 AND c.ReqSpellCast4 = 0
            ORDER BY q.id
        """)
        with args.out.open("w", newline="", encoding="utf-8") as output:
            writer = csv.writer(output, lineterminator="\n")
            writer.writerow(("quest_id", "parcel_item"))
            writer.writerows(rows)
