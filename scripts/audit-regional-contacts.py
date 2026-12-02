"""Inventory multizone quest contacts and check reviewed offers against the source relations."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import sqlite3

from reviewed_regional_contacts import TRAINERS


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path,
                        default=Path(__file__).resolve().parents[1] / "public/data/forever/quests.json",
                        help="generated quests.json file to inspect")
    parser.add_argument("--forever", type=Path, help="optional upstream forever.sqlite")
    parser.add_argument("--classic", type=Path, help="optional VMaNGOS world SQLite snapshot")
    args = parser.parse_args()
    quests = {q["id"]: q for q in json.loads(args.catalog.read_text(encoding="utf-8"))}
    contacts = defaultdict(list)
    for q in quests.values():
        for role in ("start", "end"):
            ref = q.get(role)
            if not ref or ref["type"] not in ("object", "npc"):
                continue
            zones = tuple(sorted({p["zone"] for p in ref["locations"]}))
            if len(zones) > 1:
                contacts[ref["type"], ref["id"], ref["name"], zones].append((q["id"], role))
    ambiguous = {qid for group in contacts.values() for qid, _ in group}
    print(f"{len(quests)} quests, {sum(map(len, contacts.values()))} multizone contact roles, "
          f"{len(ambiguous)} distinct quests, {len(contacts)} distinct contact/region combinations")
    for key, group in sorted(contacts.items()):
        kind, eid, name, zones = key
        print(f"{kind} {eid} {name} | maps {','.join(map(str, zones))} | "
              + ", ".join(f"{qid} {role}" for qid, role in group))

    if args.forever:
        with sqlite3.connect(args.forever.resolve().as_uri() + "?mode=ro", uri=True) as db:
            starters = defaultdict(set)
            for qid, npc in db.execute("SELECT quest_id,entity_id FROM m_quest_relation "
                                       "WHERE entity_type='npc' AND role='start'"):
                starters[qid].add(npc)
            recipients = defaultdict(dict)
            for qid, npc, name in db.execute("SELECT q.quest_id,n.id,n.name FROM m_quest_relation q "
                                              "JOIN m_npc n ON q.entity_id=n.id "
                                              "WHERE q.role='end' AND q.entity_type='npc'"):
                recipients[qid][npc] = name
        for qid, trainers in TRAINERS.items():
            if not set(trainers) <= starters[qid]:
                raise ValueError(f"Forever offer evidence no longer matches for {qid}")
        print("All reviewed trainer pairs match the Forever offer relations.")
        for qid, names in sorted(recipients.items()):
            q = quests.get(qid)
            if not q or len(names) < 2 or not q["end"] or q["end"]["type"] != "npc":
                continue
            text = (q.get("objectivesText") or "").casefold()
            if q["end"]["name"].casefold() in text:
                continue
            for npc, name in names.items():
                if npc != q["end"]["id"] and name and name.casefold() in text:
                    print(f"Review named alternative recipient: {qid} {q['name']} | "
                          f"journal mentions {name} | selected {q['end']['name']}")
    if args.classic:
        with sqlite3.connect(args.classic.resolve().as_uri() + "?mode=ro", uri=True) as db:
            for qid, trainers in TRAINERS.items():
                verified = {row[0] for row in db.execute(
                    "SELECT id FROM creature_questrelation WHERE quest=? AND 10 BETWEEN patch_min AND patch_max", (qid,))}
                if not set(trainers) <= verified:
                    raise ValueError(f"Classic offer evidence no longer matches for {qid}")
        print("All reviewed trainer pairs match the final Classic offer relations.")


if __name__ == "__main__":
    main()
