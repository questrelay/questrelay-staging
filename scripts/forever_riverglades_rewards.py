"""Reconstruct positive Riverglades quest rewards from matching Forever quest packets and client reward tiers."""
import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path


def reviewed_rewards():
    """Read reviewed standard base awards, keyed by actual quest and faction."""
    result = defaultdict(dict)
    with Path(__file__).with_name("forever-riverglades-rewards.csv").open(encoding="utf-8", newline="") as file:
        for row in csv.DictReader(file):
            quest, faction, amount = (int(row[key]) for key in ("quest", "faction", "amount"))
            if amount <= 0 or faction in result[quest]:
                raise ValueError(f"Invalid or duplicate reward for quest {quest}, faction {faction}")
            result[quest][faction] = amount
    return result


def merge_rewards(rewards, quest, reviewed):
    """Preserve other source rewards and reject conflicting data for the same faction."""
    for faction, amount in reviewed.get(quest, {}).items():
        previous = [r["amount"] for r in rewards if r["faction"] == faction]
        if previous and previous != [amount]:
            raise ValueError(f"Conflicting reward for quest {quest}, faction {faction}: {previous} versus {amount}")
        if not previous:
            rewards.append({"faction": faction, "amount": amount})


def tiers(file):
    with file.open(encoding="utf-8-sig", newline="") as source:
        return {int(row["ID"]): tuple(int(row[f"Difficulty_{n}"]) for n in range(10)) for row in csv.DictReader(source)}


def matches(catalog, packets, earlier, later):
    rewards = tiers(earlier)
    if rewards != tiers(later):
        raise ValueError("The Forever client reward tables disagree")
    quests = {q["id"]: q for q in json.loads(catalog.read_bytes()) if 16591 in (q["area"], q["zone"])}
    evidence = defaultdict(lambda: defaultdict(list))
    for file in sorted(packets.glob("*/quests.enUS.json")):
        data = json.loads(file.read_bytes())
        for key, packet in data["quests"].items():
            quest = int(key)
            if quest not in quests:
                continue
            # A missing Rewards block cannot corroborate an empty reward vector.
            info = packet.get("rewards")
            if info is None:
                continue
            entries = tuple(sorted((r["factionId"], r.get("tier", 0), r.get("override", 0),
                                    bool(r.keys() - {"factionId", "tier", "override"}))
                                   for r in info.get("reputation", [])))
            evidence[quest][entries].append(file.parent.name)
    receipts = defaultdict(set)
    for file in sorted(packets.glob("*/turn_ins.json")):
        for key, submissions in json.loads(file.read_bytes()).get("quests", {}).items():
            quest = int(key)
            if quest not in quests:
                continue
            for s in submissions:
                # Avoid attributing racial bonuses or possible low-level changes
                # to the standard base reward. Receipts only corroborate it.
                if not s.get("race") or s["race"] == "Human" or s.get("repFrom") != "event":
                    continue
                level = s.get("level")
                if not isinstance(level, int) or abs(level - quests[quest]["level"]) > 2:
                    continue
                gains = defaultdict(list)
                for r in s.get("rep", []):
                    if isinstance(r.get("factionId"), int) and isinstance(r.get("change"), int):
                        gains[r["factionId"]].append(r["change"])
                # Back-to-back turn-ins can attach different gains for the same
                # faction to a single window. Neither identifies this quest.
                for faction, values in gains.items():
                    if len(values) == 1:
                        receipts[quest, faction].add(values[0])
    rows = []
    for quest, votes in sorted(evidence.items()):
        if len(votes) != 1:
            continue
        (vector, builds), = votes.items()
        if len(set(builds)) < 2:
            continue
        for faction, tier, override, extra_conditions in vector:
            # All supported records are ordinary positive tiers. Special fixed
            # values, negative rewards and rank caps need their own interpretation.
            if extra_conditions or override or not (0 < tier < len(rewards[1])):
                continue
            amount = rewards[1][tier]
            if amount > 0:
                rows.append((quest, faction, tier, amount, len(set(builds)), int(amount in receipts[quest, faction])))
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packets", type=Path, help="EG Link data/wowf directory")
    parser.add_argument("earlier", type=Path, help="QuestFactionReward CSV from the earlier client")
    parser.add_argument("later", type=Path, help="QuestFactionReward CSV from the later client")
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    rows = matches(args.catalog, args.packets, args.earlier, args.later)
    with args.out.open("w", encoding="utf-8", newline="") as output:
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(("quest", "faction", "tier", "amount", "client_builds", "confirmed_turnin"))
        writer.writerows(rows)
    print(f"{len(rows)} quest/faction rewards, {sum(row[-1] for row in rows)} with a matching base-value event receipt")
