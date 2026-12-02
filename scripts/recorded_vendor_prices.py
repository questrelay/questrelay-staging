"""Rebuild ordinary Forever vendor lots using ItemSparse build 71139 and the same build's hotfix cache.

Captured open merchant windows: Efficient Games, CC BY 4.0,
https://github.com/JIVESCORP/eg-link-output-wowf/tree/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf .
Use the vendors.json files through 71139 and Forge's ItemSparse CSV and --status all hotfix CSV.
Classic VMaNGOS npc_vendor/template rows corroborate the specific seller's unconditional,
unlimited stock. A vendor listing, reputation discount, or an item's SellPrice alone proves no price.
"""
import argparse
import csv
import json
import sqlite3
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PRICES = Path(__file__).with_name("forever-vendor-prices.csv")


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def item_rows(base_csv, hotfix_csv):
    base = {int(row["ID"]): row for row in read_csv(base_csv)}
    records = base.copy()
    for row in sorted(read_csv(hotfix_csv), key=lambda r: int(r["PushID"])):
        item, status = int(row["RecordID"]), int(row["Status"])
        if status == 1:
            records[item] = row
        elif status == 3 and item in base:
            records[item] = base[item]
        else:
            records.pop(item, None)
    return records


def ordinary_sellers(connection):
    sales = defaultdict(set)
    # The default gossip menu (0) supplies the usual vendor option where
    # an NPC has no custom menu. Conditional gossip-only merchant windows
    # and conditional/limited/flagged inventory rows need separate handling.
    current = """WITH active_npcs AS (
        SELECT c.* FROM creature_template c JOIN
        (SELECT entry,max(patch) AS patch FROM creature_template GROUP BY entry) latest
        ON latest.entry=c.entry AND latest.patch=c.patch) """
    shops = connection.execute(current + """
        SELECT DISTINCT c.entry FROM active_npcs c JOIN gossip_menu_option g
        ON c.gossip_menu_id = g.menu_id WHERE c.npc_flags & 4
        AND g.option_id = 3 AND g.condition_id = 0 AND g.box_money = 0""")
    normal = {entry for entry, in shops}
    for sql in (
        "SELECT entry,item,condition_id,itemflags,maxcount FROM npc_vendor",
        current + """SELECT c.entry,v.item,v.condition_id,v.itemflags,v.maxcount FROM npc_vendor_template v
           JOIN active_npcs c ON c.vendor_id=v.entry""",
    ):
        for npc, item, condition, flags, limited in connection.execute(sql):
            sales[npc, item].add((condition, flags, limited))
    return {pair for pair, constraints in sales.items() if pair[0] in normal and constraints == {(0, 0, 0)}}


def matching_build(records, item, lot, copper):
    if not records:
        return
    builds = []
    for build, row in records:
        if row.get("itemId") != item or row.get("stack") != lot or row.get("limited") or row.get("stockMax") or row.get("costItems"):
            return
        prices = row.get("costs", {})
        if any(type(v) is not int or v <= 0 or v > copper for v in prices.values()):
            return
        # The recorder keeps Bartering quotes separately. Require an actual
        # regular merchant quote equal to the installed full-lot price.
        if any(prices.get(standing) == copper for standing in ("4", "5")):
            builds.append(build)
    return max(builds, default=None)


def standing_quotes(records, item, lot, copper):
    if not matching_build(records, item, lot, copper):
        return
    # These are client standing indices. "bartered" is a separate payment
    # context even when its numbers happen to match an ordinary shop window.
    for rank in (6, 7, 8):
        observations = [(build, row["costs"][str(rank)]) for build, row in records if str(rank) in row.get("costs", {})]
        prices = {price for _, price in observations}
        if len(prices) == 1 and next(iter(prices)) < copper:
            yield rank, prices.pop(), max(build for build, _ in observations)


def build_rows(packets, catalog, records, sellers):
    items = json.loads(catalog.read_bytes())
    wanted = {(s["id"], int(item)) for item, row in items.items() for s in row["sources"]
              if s["type"] == "vendor" and s.get("locations") and not s.get("maxCount") and (s["id"], int(item)) in sellers}
    sightings = defaultdict(list)
    files = sorted(packets.glob("1.60.1.*/vendors.json"))
    if not any(p.parent.name == "1.60.1.71139" for p in files):
        raise ValueError("Expected merchant captures for build 71139")
    for path in files:
        if int(path.parent.name.split(".")[-1]) > 71139:
            continue
        d = json.loads(path.read_bytes())
        if d["meta"]["product"] != "wowf" or d["meta"]["clientBuild"] != path.parent.name:
            raise ValueError(f"Unexpected merchant dataset: {path}")
        for npc, vendor in d["vendors"].items():
            for key, entry in vendor.get("entries", {}).items():
                if not key.startswith("item:"):
                    continue
                pair = int(npc), int(key[5:])
                if pair in wanted:
                    sightings[pair].append((path.parent.name, entry))
    for (npc, item), observed in sorted(sightings.items(), key=lambda e: (e[0][1], e[0][0])):
        info = records.get(item)
        if not info or int(info["MinFactionID"]) or int(info["MinReputation"]):
            continue
        copper, stack = int(info["BuyPrice"]), int(info["VendorStackCount"])
        if copper <= 0 or stack <= 0:
            continue
        build = matching_build(observed, item, stack, copper)
        if build:
            yield (item, npc, copper, stack, build), list(standing_quotes(observed, item, stack, copper))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--packets", type=Path, required=True, help="EG Link data/wowf")
    parser.add_argument("--itemsparse", type=Path, required=True)
    parser.add_argument("--hotfixes", type=Path, required=True)
    parser.add_argument("--vmangos", type=Path, required=True)
    parser.add_argument("--catalog", type=Path, default=ROOT / "public/data/forever/items.json")
    parser.add_argument("--out", type=Path, default=PRICES)
    parser.add_argument("--npcs", type=Path, default=ROOT / "public/data/forever/npcs.json")
    parser.add_argument("--standings-out", type=Path, default=PRICES.with_name("forever-vendor-standing-prices.csv"))
    args = parser.parse_args()
    with sqlite3.connect(args.vmangos.resolve().as_uri() + "?mode=ro", uri=True) as connection:
        sellers = ordinary_sellers(connection)
    rows = list(build_rows(args.packets, args.catalog, item_rows(args.itemsparse, args.hotfixes), sellers))
    if not rows:
        raise ValueError("No corroborated ordinary vendor prices")
    with args.out.open("w", encoding="utf-8", newline="") as target:
        writer = csv.writer(target, lineterminator="\n")
        writer.writerow(["item", "npc", "lot_copper", "lot_units", "build"])
        writer.writerows(base for base, _ in rows)
    npcs = json.loads(args.npcs.read_bytes())
    with args.standings_out.open("w", encoding="utf-8", newline="") as target:
        writer = csv.writer(target, lineterminator="\n")
        writer.writerow(["item", "npc", "faction", "lot_units", "standing", "lot_copper", "build"])
        for (item, npc, _, stack, _), quotes in rows:
            faction = npcs.get(str(npc), {}).get("reputationFaction")
            if faction:
                writer.writerows((item, npc, faction, stack, rank, price, build) for rank, price, build in quotes)
    print(f"{len(rows)} vendor offers across {len({base[0] for base, _ in rows})} items")


if __name__ == "__main__":
    main()
