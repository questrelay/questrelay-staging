"""Quest-local ground loot from versioned Forever opening windows.

Rebuild with: python scripts/recorded_ground_pickups.py RECORDER_CHECKOUT
The input is JIVESCORP/eg-link-output-wowf at 58ca87ef508e58bdf2b548f69d5609b75dd4bab7,
data/wowf/*/loot.json (Efficient Games, CC BY 4.0). Names and container types
were checked at https://nether.wowhead.com/forever/tooltip/object/<id>.
"""
import argparse
import csv
import json
import math
from collections import defaultdict
from functools import cache
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PINS = Path(__file__).with_name("forever-ground-pickups.csv")
# Quest, item, object name, outdoor area. Quest log text and named containers
# corroborate the witnessed item. An unrelated quest for the item inherits nothing.
PICKUPS = {
    587276: (93041, 255945, "Accursed Skull", 16651),
    616740: (93787, 262640, "Feed Satchel", 16591),
    626594: (94842, 266156, "Fresh Manure", 16591),
    624202: (94923, 266884, "Hollow Clam Shell", 16591),
    624265: (94931, 266897, "Stolen Tools", 16591),
    629451: (95123, 268346, "Powder Keg", 16591),
    629484: (95156, 268536, "Hay Bale", 16591),
    630588: (95261, 268664, "Rotflesh Mushroom", 16591),
    654618: (95426, 274975, "Rog'mar Supply Crate", 16591),
    645233: (95561, 271431, "Fresh Apple", 16591),
    648590: (95934, 271611, "Cubic Draconia", 16591),
    648994: (95975, 271823, "Wildflower", 16591),
    645516: (96009, 271877, "Bundle of Wood", 16591),
    649232: (96063, 272004, "Marsh Gas Vent", 16591),
    661518: (97328, 277953, "Stolen Shipment", 33),
    666694: (97534, 278191, "Gnomish Garbage", 440),
    668295: (97884, 278868, "Tremayne Family Blacksmithing Techniques", 16591),
}

# These are ordinary opening casts in the Forever spell tooltips. Include no
# profession cast, no key/item effect, and no window of unknown interaction.
OPENING = {3365, 6477, 6478, 22810, 1236393, 1308379, 1309310}


@cache
def confirmed():
    result = defaultdict(list)
    with PINS.open(encoding="utf-8", newline="") as source:
        for row in csv.DictReader(source):
            obj = int(row["object"])
            quest, item, _, zone = PICKUPS[obj]
            result[quest, item].append({"zone": zone, "area": zone, "x": float(row["x"]), "y": float(row["y"]),
                                        "source": "object", "sourceId": obj, "observedLoot": True})
    return result


def apply_quest(quest):
    for objective in quest["objectives"]:
        if objective["type"] != "item" or objective["locations"]:
            continue
        # A future scripted action, required tool or dungeon restriction must
        # never be replaced with the outdoor interaction.
        if objective.keys() - {"i", "type", "target", "name", "amount", "text", "locations"}:
            continue
        points = confirmed().get((quest["id"], objective["target"]))
        if points:
            objective["locations"] = points


def add_objects(objects):
    for points in confirmed().values():
        obj = points[0]["sourceId"]
        _, _, name, zone = PICKUPS[obj]
        entry = objects.setdefault(str(obj), {"id": obj, "zone": zone, "name": name, "locations": []})
        for point in points:
            pin = {key: point[key] for key in ("zone", "area", "x", "y")}
            if not any(all(p.get(k) == pin[k] for k in ("zone", "x", "y")) for p in entry["locations"]):
                entry["locations"].append(pin)


def reviewed_rows(recorder, catalog):
    zones = {z["id"]: z["map"] for z in json.loads((catalog / "zones.json").read_bytes()) if z.get("map")}
    accepted = defaultdict(list)
    files = sorted((recorder / "data/wowf").glob("*/loot.json"), reverse=True)
    for path in files:
        data = json.loads(path.read_bytes())
        if data["format"] != 3 or data["meta"]["product"] != "wowf" or data["meta"]["clientBuild"] != path.parent.name:
            raise ValueError(f"Unexpected recording format: {path}")
        for key, bucket in sorted(data["sources"].items()):
            parts = key.split("|")
            if len(parts) != 2 or not parts[0].startswith("object:") or not parts[1].startswith("spell:"):
                continue
            obj, spell = int(parts[0][7:]), int(parts[1][6:])
            if obj not in PICKUPS or spell not in OPENING:
                continue
            quest, item, _, zone = PICKUPS[obj]
            loot = bucket.get("items", {}).get(str(item), {})
            if not loot.get("quest") or loot.get("shared") or not loot.get("quantity") or not bucket.get("windows"):
                continue
            # Positions describe the whole bucket. Every window in the bucket
            # must have yielded the item to attach it to one of these positions.
            if loot.get("drops") != bucket["windows"]:
                continue
            frame = zones[zone]
            b = frame["bounds"]
            for p in bucket.get("positions", []):
                if p.get("uiMap") != frame["id"] or p.get("instance") != b["map"]:
                    continue
                x, y, n, w = (p.get(k) for k in ("mapX", "mapY", "worldX", "worldY"))
                if None in (x, y, n, w) or not (0 < x <= 1 and 0 < y <= 1):
                    continue
                north = b["maxX"] - y * (b["maxX"] - b["minX"])
                west = b["maxY"] - x * (b["maxY"] - b["minY"])
                if math.hypot(north - n, west - w) > 1:
                    continue
                # Nearby openings identify the same search area. Keep a real
                # witnessed point, never a synthetic centroid or a spawn count.
                if any(math.hypot(w - old[0], n - old[1]) <= 45 for old in accepted[obj]):
                    continue
                accepted[obj].append((w, n, (quest, item, obj, spell, path.parent.name, zone, f"{100*x:.2f}", f"{100*y:.2f}")))
    if missing := PICKUPS.keys() - accepted.keys():
        raise ValueError(f"No verified opening position for objects {sorted(missing)}")
    return sorted(row for pins in accepted.values() for _, _, row in pins)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recorder", type=Path)
    parser.add_argument("--catalog", type=Path, default=ROOT / "public/data/forever")
    parser.add_argument("--out", type=Path, default=PINS)
    args = parser.parse_args()
    rows = reviewed_rows(args.recorder, args.catalog)
    with args.out.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(("quest", "item", "object", "spell", "build", "zone", "x", "y"))
        writer.writerows(rows)
    print(f"{len(rows)} verified pickup locations for {len(PICKUPS)} quest items")
