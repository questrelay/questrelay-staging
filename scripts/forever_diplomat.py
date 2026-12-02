"""Match ordinary quest gains with and without the Forever Diplomat talent."""
import argparse
import csv
import json
import math
from collections import defaultdict
from pathlib import Path

from forever_quest_xp import datasets

MANIFEST = Path(__file__).with_name("forever-diplomat.csv")


def fits(receipt, rewards, rank):
    for reward in rewards:
        base = reward["amount"]
        amount = base * (50 + rank) / 50 if base > 0 else base
        event = receipt[reward["faction"]]
        if not math.floor(amount) <= event["change"] <= math.ceil(amount):
            return False
        if "standingBelow" in reward and event["to"] - event["change"] >= reward["standingBelow"]:
            return False
    return True


def clean(entry, quest, trained):
    rank = entry.get("diplomat", 0)
    if (type(rank) is not int or not 0 <= rank <= 5 or bool(rank) != trained
            or not entry.get("race") or entry["race"] == "Human" or entry.get("repFrom") != "event"
            or entry.get("sources", 0) < 1 or type(entry.get("level")) is not int
            or not max(quest["minLevel"], quest["level"] - 7) <= entry["level"] <= min(60, quest["level"] + 7)):
        return
    rows = entry.get("rep", [])
    rewards = quest["reputationRewards"]
    if (len(rows) != len(rewards) or {r.get("factionId") for r in rows} != {r["faction"] for r in rewards}
            or any(r.get("bonus") or type(r.get("to")) is not int or type(r.get("change")) is not int for r in rows)):
        return
    return rank, {r["factionId"]: r for r in rows}


def verify(root, catalog):
    world = {q["id"]: q for q in json.loads((catalog / "quests.json").read_bytes())}
    deliveries = {r["id"] for r in json.loads((catalog / "repeatables.json").read_bytes())}
    packets = defaultdict(set)
    for version, data in datasets(root, "quests.enUS"):
        if not 70888 <= int(version.rsplit(".", 1)[1]) <= 71139:
            continue
        for key, packet in data["quests"].items():
            q = world.get(int(key))
            if (q and q["id"] not in deliveries and packet.get("title") == q["name"] and packet.get("level") == q["level"]
                    and packet.get("sources", 0) > 0 and packet.get("rewards", {}).get("reputation")
                    and not packet.get("flags", 0) & (0x1000 | 0x8000)
                    and any(r["amount"] > 0 for r in q["reputationRewards"]) and not any(r.get("races") for r in q["reputationRewards"])):
                packets[q["id"]].add(version)
    plain, boosted, ranks, conflicts = defaultdict(set), defaultdict(set), defaultdict(set), set()
    for version, data in datasets(root, "turn_ins"):
        for group in ("quests", "withLegacy"):
            for key, entries in data.get(group, {}).items():
                qid = int(key)
                if version not in packets.get(qid, ()):
                    continue
                rewards = world[qid]["reputationRewards"]
                for entry in entries:
                    matched = clean(entry, world[qid], group == "withLegacy")
                    if not matched:
                        continue
                    rank, rows = matched
                    if not fits(rows, rewards, rank):
                        conflicts.add(qid)
                    elif not rank:
                        plain[qid].add(version)
                    elif not fits(rows, rewards, 0):
                        # A rounded +1 alone cannot distinguish the perk from the base.
                        boosted[qid].add(version)
                        ranks[qid].add(rank)
    for qid in sorted(plain.keys() & boosted.keys() - conflicts):
        if len(plain[qid] | boosted[qid]) >= 2:
            q = world[qid]
            base = "|".join(f'{r["faction"]}:{r["amount"]:g}' for r in sorted(q["reputationRewards"], key=lambda r: r["faction"]))
            yield qid, q["name"], base, "|".join(map(str, sorted(ranks[qid]))), "|".join(sorted(plain[qid])), "|".join(sorted(boosted[qid]))


def load():
    with MANIFEST.open(encoding="utf-8", newline="") as f:
        return {int(row["quest"]): {int(k): float(v) for k, v in (s.split(":") for s in row["rewards"].split("|"))}
                for row in csv.DictReader(f)}


def apply(quest, rewards, manifest):
    if quest not in manifest:
        return
    if {r["faction"]: r["amount"] for r in rewards} != manifest[quest]:
        raise ValueError(f"Review the changed Diplomat reward for quest {quest}")
    for reward in rewards:
        if reward["amount"] > 0:
            reward["diplomat"] = True


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recordings", type=Path)
    parser.add_argument("catalog", type=Path)
    parser.add_argument("--out", type=Path, default=MANIFEST)
    args = parser.parse_args()
    rows = list(verify(args.recordings, args.catalog))
    if not rows:
        raise ValueError("No matched turn-ins")
    with args.out.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(("quest", "name", "rewards", "ranks_seen", "ordinary_builds", "diplomat_builds"))
        writer.writerows(rows)
    print(f"{len(rows)} verified quest payouts")
