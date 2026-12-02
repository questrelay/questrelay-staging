"""Corroborate unresolved outdoor loot sources against direct Forever corpse windows.

The exported counts are observations, not a per-kill probability. A reported
death, a looted window and an eligible quest-item roll are different events.
See docs/quest-loot-farms.md for the revision and interpretation.
"""
import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path


def compare(review, recorder, catalog):
    requested = defaultdict(set)
    labels = {}
    with review.open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            pair = (int(row["npc_id"]), int(row["item_id"]))
            requested[pair].add(int(row["quest_id"]))
            labels[pair] = (row["npc"], row["item"])
    objectives = defaultdict(set)
    for q in json.loads((catalog / "quests.json").read_bytes()):
        for o in q["objectives"]:
            if o["type"] == "item":
                objectives[o["target"]].add(q["id"])
    items_by_npc = defaultdict(set)
    for npc, item in requested:
        items_by_npc[npc].add(item)

    counts = defaultdict(Counter)
    raw_pairs = set()
    occupied = set()
    files = sorted((recorder / "data/wowf").glob("*/loot.json"))
    if not files:
        raise ValueError("No Forever build loot.json files in the recorder checkout")
    for file in files:
        data = json.loads(file.read_bytes())
        if data["format"] != 3 or data["meta"]["product"] != "wowf":
            raise ValueError(f"Unexpected loot format in {file}")
        for npc, items in items_by_npc.items():
            for key in (f"npc:{npc}", f"npc:{npc}|quest"):
                source = data["sources"].get(key, {})
                kills = data["kills"].get(key, {})
                if source.get("windows"):
                    occupied.add(npc)
                for item in items:
                    raw = source.get("items", {}).get(str(item), {})
                    if raw.get("quantity", 0) and raw.get("drops", 0) and not raw.get("shared"):
                        raw_pairs.add((npc, item))
                    if key.endswith("|quest"):
                        scopes = [(qid, source.get("quests", {}).get(str(qid), {}),
                                   kills.get("quests", {}).get(str(qid), {}))
                                  for qid in requested[npc, item] | objectives[item]]
                    else:
                        scopes = [(0, source, kills)]
                    for qid, windows, deaths in scopes:
                        entry = windows.get("items", {}).get(str(item), {})
                        if not qid and entry.get("quest"):
                            continue
                        total = counts[npc, item, qid]
                        total["windows"] += windows.get("windows", 0)
                        total["deaths"] += deaths.get("deaths", 0)
                        total["empty"] += deaths.get("empty", 0)
                        total["unknown"] += deaths.get("unknown", 0)
                        if raw.get("shared") or entry.get("shared") or not entry.get("quantity", 0) or not entry.get("drops", 0):
                            continue
                        total["drops"] += entry["drops"]
                        total["units"] += entry["quantity"]
                        total["positive_builds"] += 1

    rows = []
    for (npc, item, qid), totals in sorted(counts.items()):
        if totals["drops"]:
            name, item_name = labels[npc, item]
            requested_quests = "|".join(map(str, sorted(requested[npc, item])))
            rows.append((npc, name, item, item_name, requested_quests, qid or "ordinary",
                         *(totals[k] for k in ("positive_builds", "drops", "units", "windows", "deaths", "empty", "unknown"))))
    scoped_pairs = {(row[0], row[2]) for row in rows}
    print(f"{len(files)} builds, {len(requested)} reviewed NPC/item pairs, {len(occupied)} NPCs with solo corpse windows, "
          f"{len(raw_pairs)} pairs with direct solo drops, {len(scoped_pairs)} pairs with quest-specific or ordinary evidence")
    return rows


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recorder", type=Path)
    parser.add_argument("--review", type=Path, default=root / "docs/quest-loot-review.csv")
    parser.add_argument("--catalog", type=Path, default=root / "public/data/forever")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    rows = compare(args.review, args.recorder, args.catalog)
    with args.out.open("w", encoding="utf-8", newline="") as output:
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(("npc_id", "npc", "item_id", "item", "reviewed_quests", "observed_quest_or_ordinary",
                         "builds_with_drops", "positive_drops", "item_units", "loot_windows", "reported_deaths",
                         "empty_deaths", "unknown_deaths"))
        writer.writerows(rows)
