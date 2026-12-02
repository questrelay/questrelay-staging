"""Review positive quest payouts from Forever server queries following the November 2026 gold hotfix.

Regenerate from Efficient Games' EG Link data/wowf at a76050122d3e8cbec7bf0d24653c14d1fcdc0233,
the extraction SQLite database and the published quest catalog. See NOTICE.md for attribution.
"""
import argparse
import csv
import json
import sqlite3
from collections import defaultdict
from pathlib import Path

from forever_quest_xp import datasets

HERE = Path(__file__).resolve().parent
EVIDENCE = HERE / "forever-quest-money.csv"
FIELDS = ("quest", "name", "level", "previous", "copper", "packet_builds", "receipt_builds")


def load():
    with EVIDENCE.open(encoding="utf-8", newline="") as src:
        return {int(r["quest"]): r for r in csv.DictReader(src)}


def apply(quest, evidence):
    row = evidence.get(quest["id"])
    if row and (quest["name"], quest["level"], quest["rewardMoney"]) == (
        row["name"], int(row["level"]), int(row["previous"])
    ):
        quest["rewardMoney"] = int(row["copper"])


def after_hotfix(root, name):
    for version, data in datasets(root, name):
        first = data["meta"].get("collectedOn", {}).get("first", "")
        if first >= "2026-11-12":
            yield version, data


def verified_payout(quest, previous, packets, receipts):
    if previous < 0 or len(packets) < 2:
        return None
    values = set()
    for packet in packets.values():
        if (packet.get("sources", 0) < 1 or packet.get("title") != quest["name"]
                or packet.get("level") != quest["level"] or packet.get("minLevel", 1) != quest["minLevel"]
                or any(o.get("typeId") == 8 for o in packet.get("objectives", []))):
            return None
        money = packet.get("rewards", {}).get("money")
        if type(money) is not int or money <= 0:
            return None
        values.add(money)
    if len(values) != 1 or previous in values:
        return None
    amount = values.pop()
    confirmed = set()
    for version, receipt in receipts:
        if receipt.get("sources", 0) < 1:
            continue
        if receipt.get("money", 0) != amount:
            return None
        confirmed.add(version)
    return amount, sorted(confirmed)


def build(root, database, catalog):
    quests = json.loads(catalog.read_bytes())
    with sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True) as source:
        previous = dict(source.execute("SELECT id, COALESCE(reward_money, 0) FROM m_quest"))
    packets, receipts = defaultdict(dict), defaultdict(list)
    for version, data in after_hotfix(root, "quests.enUS"):
        for key, record in data["quests"].items():
            packets[int(key)][version] = record
    for version, data in after_hotfix(root, "turn_ins"):
        for group in ("quests", "withLegacy"):
            for key, entries in data.get(group, {}).items():
                receipts[int(key)].extend((version, r) for r in entries)
    for quest in sorted(quests, key=lambda q: q["id"]):
        key = quest["id"]
        if key not in previous:
            continue
        payout = verified_payout(quest, previous[key], packets[key], receipts[key])
        if payout:
            amount, confirmed = payout
            yield (key, quest["name"], quest["level"], previous[key], amount,
                   "|".join(sorted(packets[key])), "|".join(confirmed))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packets", type=Path)
    parser.add_argument("database", type=Path)
    parser.add_argument("--quests", type=Path, default=HERE.parent / "public/data/forever/quests.json")
    parser.add_argument("--out", type=Path, default=EVIDENCE)
    args = parser.parse_args()
    records = list(build(args.packets, args.database, args.quests))
    with args.out.open("w", encoding="utf-8", newline="") as out:
        writer = csv.writer(out, lineterminator="\n")
        writer.writerow(FIELDS)
        writer.writerows(records)
    print(f"{len(records)} quest payouts, {sum(bool(row[-1]) for row in records)} with recorded turn-ins")
