"""Check quest XP against independent Forever query packets and live turn-in receipts.

Point this at data/wowf from Efficient Games' eg-link-output-wowf revision
58ca87ef508e58bdf2b548f69d5609b75dd4bab7 and the extraction source's forever.sqlite.
The published comparison uses the quests.enUS and turn_ins datasets. See
https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/DATASETS.md
Data from Efficient Games (https://efficient.games), licensed under CC BY 4.0.
The compact review lists computed base XP separately from observed payouts.
"""
import argparse
import csv
import json
import sqlite3
from collections import defaultdict
from pathlib import Path

import forever_direct_exchanges
import forever_regional_windows
import forever_riding
import reviewed_prerequisites

HERE = Path(__file__).resolve().parent
EVIDENCE = HERE / "forever-quest-xp.csv"
FIELDS = ("quest", "name", "level", "previous", "xp", "tier", "table_base", "multiplier", "packet_builds", "receipts")
# These quests have individual investigations of their materials, gold costs and XP.
LIBRAMS = {4463, 4481, 4482, 4483, 4484, 5103, 7483, 7484, 7485}

# Previous estimate and reviewed base XP. These optional quests have packet
# reward tiers and independent quest records, but no observed player payout.
# See docs/quest-hand-in-review.csv for the individual sources and limits.
REVIEWED_BASE_XP = {
    912: (225, 230), 5122: (6600, 0), 5125: (9950, 21900), 7562: (620, 625), 7621: (6600, 0),
    7641: (660, 650), 7645: (660, 650), 7666: (6600, 0),
    7703: (8300, 22200), 7785: (6600, 0),
}


def load():
    with EVIDENCE.open(encoding="utf-8", newline="") as f:
        return {int(row["quest"]): row for row in csv.DictReader(f)}


def apply(quest, observed, tables, evidence):
    reviewed = REVIEWED_BASE_XP.get(quest["id"])
    if reviewed and not observed and quest["xp"] == reviewed[0]:
        quest["xp"] = reviewed[1]
        return
    row = evidence.get(quest["id"])
    if observed or not row or (quest["name"], quest["level"], quest["xp"]) != (
        row["name"], int(row["level"]), int(row["previous"])
    ):
        return
    table = tables.get(quest["level"])
    if table and table[int(row["tier"])] == int(row["table_base"]):
        quest["xp"] = int(row["xp"])


def datasets(root, name):
    files = sorted(root.glob(f"*/{name}.json"))
    if not files:
        raise ValueError(f"No {name} records")
    for path in files:
        data = json.loads(path.read_bytes())
        meta = data.get("meta", {})
        if meta.get("product") != "wowf" or meta.get("clientBuild") != path.parent.name:
            raise ValueError(f"Unexpected product or build in {path}")
        yield path.parent.name, data


def receipts_for(rows, minimum, level):
    return sorted({(build, player, payout) for build, row in rows
                   if not row.get("xpDisabled") and not row.get("maxLevel")
                   and isinstance(player := row.get("level"), int) and minimum <= player <= min(59, level + 4)
                   and isinstance(payout := row.get("xp"), int) and payout >= 0 and row.get("sources", 0) > 0})


def supports(base, payouts, packet_builds):
    # A normal award and its truncated 3% bonus are both independently observed
    # for the same quest on characters in the full-XP level range (e.g. #2 and
    # #24 in build 70862). Neither the source of the bonus nor its presence on
    # a particular player is inferred or incorporated into the route's base.
    allowed = {base, base * 103 // 100}
    return (any(build in packet_builds for build, _, _ in payouts)
            and all(xp in allowed for _, _, xp in payouts))


def build(root, database, catalog):
    quests = {q["id"]: q for q in json.loads(catalog.read_bytes())}
    packets = defaultdict(dict)
    receipts = defaultdict(list)
    for version, data in datasets(root, "quests.enUS"):
        for key, packet in data["quests"].items():
            packets[int(key)][version] = packet
    for version, data in datasets(root, "turn_ins"):
        for group in ("quests", "withLegacy"):
            for key, entries in data.get(group, {}).items():
                receipts[int(key)].extend((version, row) for row in entries)
    with sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.row_factory = sqlite3.Row
        tables = {r["ID"]: tuple(r[f"Difficulty_{i}"] for i in range(10)) for r in db.execute("SELECT * FROM client_questxp")}
        source = {r["id"]: r for r in db.execute("SELECT * FROM m_quest WHERE COALESCE(xp_observed,0)=0")}
    excluded = (LIBRAMS | set(forever_direct_exchanges.load()) | set(forever_riding.STABLES)
                | set(reviewed_prerequisites.INSTANT_WHILE_ACTIVE))
    eligible = quests.keys() & source.keys() & packets.keys() & receipts.keys()
    for qid in sorted(eligible - excluded):
        q, records = quests[qid], packets[qid]
        row = forever_regional_windows.packet_fields(source[qid], tables)
        row = forever_riding.packet_fields(row, tables)
        level, minimum = q["level"], q["minLevel"]
        if len(records) < 2 or level not in tables or not all(
            p.get("title") == q["name"] and p.get("level") == level and p.get("minLevel", 1) == minimum
            and p.get("sources", 0) > 0 for p in records.values()
        ):
            continue
        tiers = {(r.get("rewards", {}).get("xpDifficulty"), r.get("rewards", {}).get("xpMultiplier"))
                 for r in records.values()}
        if len(tiers) != 1:
            continue
        expected = forever_direct_exchanges.base_xp(records.values(), tables)
        previous = row["xp"] or tables[level][5] or tables[level][6] or 0
        if expected is None or previous == expected or q["xp"] not in (expected, previous):
            continue
        payouts = receipts_for(receipts[qid], minimum, level)
        if not supports(expected, payouts, records) or supports(previous, payouts, records):
            continue
        (tier, multiplier), = tiers
        yield (qid, q["name"], level, previous, expected, tier, tables[level][tier], multiplier,
               "|".join(records), "|".join(f"{b}@{lv}={xp}" for b, lv, xp in payouts))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packets", type=Path)
    parser.add_argument("database", type=Path)
    parser.add_argument("--quests", type=Path, default=HERE.parent / "public/data/forever/quests.json")
    parser.add_argument("--out", type=Path, default=EVIDENCE)
    args = parser.parse_args()
    records = list(build(args.packets, args.database, args.quests))
    with args.out.open("w", newline="", encoding="utf-8") as output:
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(FIELDS)
        writer.writerows(records)
