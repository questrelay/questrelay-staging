"""Verify same-hand-in Steamwheedle payouts from Forever query packets and player receipts."""
import argparse
import csv
import json
import sqlite3
from collections import defaultdict
from pathlib import Path

from forever_quest_xp import datasets
from forever_riverglades_rewards import tiers

HERE = Path(__file__).resolve().parent
MANIFEST = HERE / "forever-cartel-quest-rewards.csv"
CARTEL = 169
MEMBERS = {21, CARTEL, 369, 470, 577, 2827}


def family(rows):
    members = {r["ID"]: r for r in rows if r["ID"] in MEMBERS}
    for faction in MEMBERS:
        row = members[faction]
        expected = (0, 1.0, 1.0, 5) if faction == CARTEL else (CARTEL, 1.0, 0.5, 7)
        values = tuple(row[k] for k in ("ParentFactionID", "ParentFactionMod_0", "ParentFactionMod_1", "ParentFactionCap_0"))
        if values != expected:
            raise ValueError(f"Review the changed Forever faction modifiers for {faction}: {values}")
    return members


def payouts(town, amount, members):
    if town == CARTEL or town not in MEMBERS or amount <= 0 or amount % 2:
        raise ValueError(f"Unverified cartel payout for faction {town}: {amount}")
    result = [{"faction": town, "amount": amount}]
    for faction in sorted(MEMBERS - {town}):
        recipient = members[faction]
        share = amount * members[town]["ParentFactionMod_1"] * recipient["ParentFactionMod_0"]
        reward = {"faction": faction, "amount": int(share)}
        if recipient["ParentFactionCap_0"] == 5:
            reward["standingBelow"] = 21000  # Incoming shares through Honored, checked before this hand-in.
        result.append(reward)
    return result


def load():
    with MANIFEST.open(encoding="utf-8", newline="") as f:
        return {int(row["quest"]): row for row in csv.DictReader(f)}


def apply(quest, rewards, manifest, members):
    row = manifest.get(quest)
    if not row:
        return
    town, amount = int(row["town"]), int(row["amount"])
    reviewed = payouts(town, amount, members)
    by_id = {r["faction"]: r["amount"] for r in reviewed}
    for old in rewards:
        if old.keys() - {"faction", "amount"} or old["faction"] not in by_id or old["amount"] <= 0:
            raise ValueError(f"Conflicting existing cartel reward for quest {quest}: {old}")
        if old["faction"] != town and old["amount"] != by_id[old["faction"]]:
            raise ValueError(f"Conflicting existing shared gain for quest {quest}: {old}")
    rewards[:] = reviewed


def receipt_vector(receipt):
    if (receipt.get("repFrom") != "event" or not receipt.get("race") or receipt["race"] == "Human"
            or receipt.get("diplomat") or receipt.get("sources", 0) < 1 or type(receipt.get("level")) is not int):
        return None
    gains = receipt.get("rep", [])
    if len(gains) != len(MEMBERS) or {r.get("factionId") for r in gains} != MEMBERS:
        return None
    if any(r.get("bonus") or type(r.get("change")) is not int or type(r.get("to")) is not int for r in gains):
        return None
    return {r["factionId"]: r for r in gains}


def confirmed_builds(receipts, packets, reviewed):
    confirmed = set()
    for version, receipt in receipts:
        gains = receipt_vector(receipt)
        if version not in packets or not gains:
            continue
        for reward in reviewed:
            r = gains[reward["faction"]]
            if r["change"] != reward["amount"] or ("standingBelow" in reward and r["to"] - r["change"] >= reward["standingBelow"]):
                return set()
        confirmed.add(version)
    return confirmed


def build(root, catalog, db, table):
    records = json.loads((catalog / "quests.json").read_bytes())
    recurring = {r["id"] for r in json.loads((catalog / "repeatables.json").read_bytes()) if r["schedule"] != "once"}
    with sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True) as con:
        con.row_factory = sqlite3.Row
        members = family(con.execute("SELECT * FROM client_faction"))
    amounts = tiers(table)[1]
    packets = defaultdict(dict)
    for version, data in datasets(root, "quests.enUS"):
        for key, packet in data["quests"].items():
            packets[int(key)][version] = packet
    receipts = defaultdict(list)
    for version, data in datasets(root, "turn_ins"):
        for key, entries in data["quests"].items():
            receipts[int(key)].extend((version, entry) for entry in entries)
    for q in sorted(records, key=lambda r: r["id"]):
        key = q["id"]
        builds = packets[key]
        if key in recurring or len(builds) < 2 or not receipts[key]:
            continue
        pair = set()
        for packet in builds.values():
            rep = packet.get("rewards", {}).get("reputation", [])
            if (packet.get("sources", 0) < 1 or packet.get("title") != q["name"] or packet.get("level") != q["level"]
                    or packet.get("minLevel", 1) != q["minLevel"] or packet.get("flags", 0) & (0x1000 | 0x8000)
                    or len(rep) != 1 or rep[0].keys() != {"factionId", "tier"}):
                break
            town, tier = rep[0]["factionId"], rep[0]["tier"]
            if town not in MEMBERS - {CARTEL} or not 0 < tier < len(amounts) or amounts[tier] <= 0 or amounts[tier] % 2:
                break
            pair.add((town, amounts[tier]))
        else:
            if len(pair) != 1:
                continue
            (town, amount), = pair
            confirmed = confirmed_builds(receipts[key], builds, payouts(town, amount, members))
            if confirmed:
                yield (key, q["name"], town, amount, "|".join(sorted(builds)), "|".join(sorted(confirmed)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packets", type=Path)
    parser.add_argument("catalog", type=Path)
    parser.add_argument("database", type=Path)
    parser.add_argument("reward_table", type=Path)
    parser.add_argument("--out", type=Path, default=MANIFEST)
    args = parser.parse_args()
    records = list(build(args.packets, args.catalog, args.database, args.reward_table))
    with args.out.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(("quest", "name", "town", "amount", "packet_builds", "receipt_builds"))
        writer.writerows(records)
    print(f"{len(records)} quest hand-ins with all six payouts witnessed")
