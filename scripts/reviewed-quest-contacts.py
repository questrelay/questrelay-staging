"""Rebuild the offline quest contact snapshot from an EG Link checkout and cached Wowhead tooltips."""
import argparse
import csv
import json
import re
from collections import defaultdict
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[1]
REVISION = "58ca87ef508e58bdf2b548f69d5609b75dd4bab7"


def representative(points):
    mx, my = map(median, zip(*points))
    return min(points, key=lambda p: (round((p[0] - mx) ** 2 + (p[1] - my) ** 2, 8), p))


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path, help=f"EG Link output revision {REVISION}")
    parser.add_argument("tooltips", type=Path, help="cache directory used by check-wowhead.py")
    args = parser.parse_args()
    maps = {m["id"]: m for m in json.loads((ROOT / "public/data/forever/maps.json").read_text(encoding="utf-8"))
            if m["kind"] == 3 and m.get("area") and m.get("bounds")}
    missing = {(int(r["id"]), r["finding"].removeprefix("no_mapped_")): r["name"]
               for r in read_csv(ROOT / "docs/forever-data-findings.csv") if r["finding"] in ("no_mapped_start", "no_mapped_end")}
    contacts = defaultdict(set)
    names = defaultdict(set)
    points = defaultdict(set)
    for path in sorted((args.checkout / "data/wowf").glob("*/npcs.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        for kind, key in (("npc", "npcs"), ("object", "objects")):
            for eid, entity in data.get(key, {}).items():
                for role, field in (("start", "offers"), ("end", "takes")):
                    for qid, quest in entity.get(field, {}).items():
                        ident = (int(qid), role)
                        if ident not in missing or quest.get("title", "").casefold() != missing[ident].casefold():
                            continue
                        contact = (kind, int(eid))
                        contacts[ident].add(contact)
                        if entity.get("name") and entity["name"].isascii():
                            names[contact].add(entity["name"])
                        for p in entity.get("positions", []):
                            m = maps.get(p.get("uiMap"))
                            if not m or p.get("instance") != m["bounds"]["map"]:
                                continue
                            b = m["bounds"]
                            x, y = p.get("mapX"), p.get("mapY")
                            if None in (x, y, p.get("worldX"), p.get("worldY")) or not (0 < x < 1 and 0 < y < 1):
                                continue
                            if (abs(b["maxX"] - y * (b["maxX"] - b["minX"]) - p["worldX"]) <= 3 and
                                    abs(b["maxY"] - x * (b["maxY"] - b["minY"]) - p["worldY"]) <= 3):
                                points[(*contact, m["area"])].add((round(100*x, 2), round(100*y, 2)))
    if not contacts:
        raise ValueError("No recorded quest contacts found in checkout")
    # These recipients are explicitly named in the hand-in instructions. The first
    # conversation in The Malfunctioning Construct is an intermediate objective.
    deliveries = {78823, 79236, 92707, 92814, 92858, 92872, 93045, 93072, 93129, 93188,
                  93443, 93678, 94841, 94928, 94930, 95033, 95254, 95294, 97420}
    entities = {("object", i) for i in (656405, 672334, 672336, 672337)}
    entities.update(("npc", i) for i in (258574, 257861, 261711, 262473, 262477))
    for r in read_csv(ROOT / "docs/wowhead-map-check.csv"):
        qid = int(r["quest_id"])
        if qid in deliveries and r["finding"] == "no_mapped_end" and r["mapped_entity_facts"]:
            match = re.fullmatch(r"https://nether\.wowhead\.com/forever/tooltip/npc/(\d+)", r["map_tooltips"])
            if not match:
                raise ValueError(f"Ambiguous recipient for quest {qid}")
            entity = ("npc", int(match[1]))
            contacts[qid, "end"].add(entity)
            entities.add(entity)
    for kind, eid in entities:
        tooltip = json.loads((args.tooltips / f"{kind}-{eid}.json").read_text(encoding="utf-8"))
        area = tooltip["map"]["zone"]
        positions = tooltip["map"]["coords"]["0"]
        points[kind, eid, area].update((x, y) for x, y in positions if 0 < x < 100 and 0 < y < 100)
    if any(len(v) != 1 for v in contacts.values()):
        raise ValueError("Conflicting quest contacts require review")
    output = ROOT / "scripts/forever-quest-contacts.json"
    records = [[*key, *next(iter(value))] for key, value in sorted(contacts.items())]
    locations = [[*key, *representative(value)] for key, value in sorted(points.items()) if value]
    labels = [[*key, next(iter(value))] for key, value in sorted(names.items()) if len(value) == 1]
    with output.open("w", encoding="utf-8", newline="\n") as out:
        out.write('{\n"revision": ' + json.dumps(REVISION) + ',\n')
        for key, values in (("contacts", records), ("names", labels), ("locations", locations)):
            out.write(json.dumps(key) + ': [\n' + ',\n'.join(json.dumps(v) for v in values) + ']')
            out.write('\n}\n' if key == "locations" else ',\n')


if __name__ == "__main__":
    main()
