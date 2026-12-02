"""Rebuild verified, no-log material exchanges from Forever quest query packets.

Input is the pinned EG Link build directories used by quest-packet-levels.py. The
packet questType is the wire quest method, not the client UI's questInfo tag.
"""
import argparse
import csv
import json
import math
import sqlite3
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
EVIDENCE = HERE / "forever-direct-exchanges.csv"


# Mathredis's arcanums are paid request-items exchanges. Their bound materials
# have independent sources (other quest rewards, herbs or the BRD Dark Coffer).
MATHREDIS_LIBRAMS = {4463, 4481, 4482, 4483, 4484}


def paid_libram(quest):
    return (quest["id"] in MATHREDIS_LIBRAMS and direct_contact(quest) == 9836
            and quest.get("rewardMoney") == -300000)


def materials(quest):
    objectives = quest.get("objectives") or []
    if not objectives or any(o["type"] != "item" or not o.get("target") or o["amount"] <= 0 for o in objectives):
        return None
    return sorted((o["target"], o["amount"]) for o in objectives)


def direct_contact(quest):
    start, end = quest.get("start") or {}, quest.get("end") or {}
    if start.get("type") != "npc" or end.get("type") != "npc" or start.get("id") != end.get("id"):
        return None
    if any(quest.get(k) for k in ("sourceItem", "itemOnAccept", "timeLimit", "activeParent", "orderedObjectives",
                                  "turnInHelpers", "liveTurnIn", "routeRestriction", "unresolvedRequirements")):
        return None
    return start["id"]


def load():
    with EVIDENCE.open(encoding="utf-8", newline="") as f:
        return {int(row["quest"]): row for row in csv.DictReader(f)}


def apply(quest, records):
    row = records.get(quest["id"])
    if not row or quest["name"] != row["name"] or direct_contact(quest) != int(row["npc"]):
        return
    if quest["id"] in MATHREDIS_LIBRAMS and not paid_libram(quest):
        return
    if materials(quest) != [tuple(pair) for pair in json.loads(row["materials"])]:
        return
    quest["instantTurnIn"] = True
    quest["requestItemsNpc"] = int(row["npc"])
    if row["xp"]:
        quest["xp"] = int(row["xp"])


def packet_matches(packet, quest, costs):
    objs = packet.get("objectives") or []
    if paid_libram(quest):
        fees = [o for o in objs if o.get("typeId") == 8]
        if (len(fees) != 1 or fees[0].get("amount") != -quest["rewardMoney"] or fees[0].get("objectId") != 0
                or packet.get("rewards", {}).get("money") != quest["rewardMoney"]):
            return False
        objs = [o for o in objs if o.get("typeId") != 8]
    return (packet.get("questType") == 0 and packet.get("title") == quest["name"]
            and not packet.get("startItemId") and not packet.get("timeLimitSeconds")
            and not packet.get("rewards", {}).get("spellId")
            and all(o.get("type") == "item" and o.get("objectId") and o.get("amount") for o in objs)
            and sorted((o["objectId"], o["amount"]) for o in objs) == costs)


def base_xp(packets, tables):
    """Client cache reward scaling, before the player's level penalty or bonuses."""
    bases = set()
    for packet in packets:
        rewards = packet.get("rewards") or {}
        difficulty, multiplier = rewards.get("xpDifficulty"), rewards.get("xpMultiplier")
        table = tables.get(packet.get("level"))
        if table is None or not isinstance(difficulty, int) or not 0 <= difficulty < len(table):
            return None
        if not isinstance(multiplier, (float, int)) or not math.isfinite(multiplier) or multiplier < 0:
            return None
        raw = int(table[difficulty] * multiplier)
        grid = 5 if raw <= 100 else 10 if raw <= 500 else 25 if raw <= 1000 else 50
        bases.add((raw + grid // 2) // grid * grid)
    return bases.pop() if len(bases) == 1 else None


def build(packets, catalog, database):
    quests = {q["id"]: q for q in json.loads(catalog.read_bytes()) if direct_contact(q) and materials(q)}
    observations = defaultdict(dict)
    for f in sorted(packets.glob("*/quests.enUS.json")):
        for key, packet in json.loads(f.read_bytes())["quests"].items():
            if int(key) in quests:
                observations[int(key)][f.parent.name] = packet
    if not observations:
        raise ValueError("No matching Forever quest packets")
    with sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True) as db:
        # Ordinary crafting materials, ammunition and consumables avoid
        # assuming that a quest-only drop is available before accepting a quest.
        ordinary = {i for (i,) in db.execute("SELECT id FROM m_item WHERE class IN (0,5,6,7) AND COALESCE(start_quest,0)=0")}
        xp = {i: (value, bool(observed)) for i, value, observed in db.execute("SELECT id,xp,xp_observed FROM m_quest")}
        tables = {r[0]: r[1:] for r in db.execute("SELECT * FROM client_questxp")}

    for i, obs in sorted(observations.items()):
        quest, samples = quests[i], list(obs.values())
        costs = materials(quest)
        if not paid_libram(quest) and any(item not in ordinary for item, _ in costs):
            continue
        if not all(packet_matches(p, quest, costs) for p in samples):
            continue
        if not all(p.get("rewards", {}).get("items") or p.get("rewards", {}).get("reputation")
                   or (paid_libram(quest) and p.get("rewards", {}).get("choices")) for p in samples):
            continue
        reward = base_xp(samples, tables)
        recorded, observed = xp[i]
        if observed and recorded != reward:
            # Actual base rewards take precedence; classification is independent.
            reward = None
        yield (i, quest["name"], direct_contact(quest), json.dumps(costs, separators=(",", ":")), reward,
               "|".join(obs))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packets", type=Path)
    parser.add_argument("database", type=Path)
    parser.add_argument("--quests", type=Path, default=HERE.parent / "public/data/forever/quests.json")
    parser.add_argument("--out", type=Path, default=EVIDENCE)
    args = parser.parse_args()
    entries = list(build(args.packets, args.quests, args.database))
    with args.out.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(("quest", "name", "npc", "materials", "xp", "builds"))
        w.writerows(entries)
