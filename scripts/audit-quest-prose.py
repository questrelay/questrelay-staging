"""Reconcile quests lacking upstream objective rows with the shipped route data."""
import argparse
import csv
import json
import sqlite3
from collections import Counter
from pathlib import Path


def classify(quest, classic):
    reasons = []
    for field in ("liveOffer", "liveTurnIn", "unresolvedRequirements", "routeRestriction", "requiredParcel",
                  "requiredWrit", "turnInHelpers", "repObjectives", "preCount", "requiredSpell"):
        if quest.get(field):
            reasons.append(f"{field}={quest[field]}")
    if quest["objectives"]:
        reasons.append("work=" + ", ".join(o.get("actionTitle") or o.get("name") or o["type"] for o in quest["objectives"]))
    if reasons:
        return "represented condition or work", " | ".join(reasons)
    if not quest.get("end") or not quest["end"].get("locations"):
        return "raw collector missing", "Check effective faction overrides and per-side outcome in quest-route-coverage.csv"
    if classic is not None:
        if classic["SpecialFlags"] & 2:
            return "review scripted contact", "Classic records an exploration or event flag"
        if any(classic[f"Req{field}{n}"] for field in ("ItemId", "CreatureOrGOId", "SpellCast") for n in range(1, 5)):
            return "review Classic requirement", "Classic has explicit work that needs Forever corroboration"
        return "contact", "Classic template has no item, creature, cast or event requirement"
    return "Forever contact", "No structured work in this source; see quest text and per-side route outcome"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--forever", type=Path, required=True)
    parser.add_argument("--classic", type=Path, required=True)
    parser.add_argument("--quests", type=Path, default=Path("public/data/forever/quests.json"))
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    counts = Counter()
    with sqlite3.connect(args.forever.resolve().as_uri() + "?mode=ro", uri=True) as forever, \
         sqlite3.connect(args.classic.resolve().as_uri() + "?mode=ro", uri=True) as classic, \
         args.out.open("w", encoding="utf-8", newline="") as output:
        with_rows = {r[0] for r in forever.execute("SELECT DISTINCT quest_id FROM m_quest_objective")}
        classic.row_factory = sqlite3.Row
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(("quest_id", "name", "classic_reference", "source_disposition", "evidence"))
        for q in json.loads(args.quests.read_bytes()):
            if q["id"] in with_rows:
                continue
            reference = classic.execute("SELECT * FROM quest_template WHERE entry=?", (q["id"],)).fetchone()
            status, evidence = classify(q, reference)
            counts[status] += 1
            writer.writerow((q["id"], q["name"], "yes" if reference else "no", status, evidence))
    print(sum(counts.values()), "quests without source objective rows", dict(counts))


if __name__ == "__main__":
    main()
