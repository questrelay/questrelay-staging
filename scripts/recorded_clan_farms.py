"""Forever kill receipts matched by creature ID to both signed Classic reward slots.

Verify the reviewed rows against the original files with:
python scripts/recorded_clan_farms.py vmangos.sqlite data/wowf forever.sqlite
The EG Link source revision and the Classic snapshot are credited in NOTICE.md.
"""
from collections import Counter
from pathlib import Path
import argparse
import csv
import math
import json
import sqlite3

MAGRAM = {
    4638: "Magram Scout", 4639: "Magram Outrunner", 4640: "Magram Wrangler",
    4641: "Magram Windchaser", 4642: "Magram Stormer",
    4644: "Magram Marauder", 4645: "Magram Mauler",
}
DEADWOOD = {7153: "Deadwood Warrior", 7154: "Deadwood Gardener", 7155: "Deadwood Pathfinder"}
WINTERFALL = {7438: "Winterfall Ursa", 7439: "Winterfall Shaman", 7440: "Winterfall Den Watcher"}

# group, outdoor zone, client faction template, ordered (faction, base, inclusive rank), receipt builds
GROUPS = [
    (MAGRAM, 405, 133, ((92, 20, 4), (93, -100, 4)), (70888, 71139)),
    (DEADWOOD, 361, 82, ((576, 5, 5),), (70959, 71037)),
    (WINTERFALL, 618, 82, ((576, 5, 5),), (71037,)),
]


SITES = Path(__file__).with_name("forever-clan-farm-sites.csv")


def with_recorded_farms(records, npcs, farm_points):
    with SITES.open(encoding="utf8", newline="") as file:
        verified = {}
        for row in csv.DictReader(file):
            verified.setdefault(int(row["npc"]), set()).add((float(row["x"]), float(row["y"])))
    merged = {record["creature_id"]: record for record in records}
    for names, zone, template, slots, _ in GROUPS:
        for creature, name in names.items():
            npc = npcs.get(creature, {})
            points = farm_points.get(creature, ())
            if (npc.get("name") != name or npc.get("zone_id") != zone or npc.get("faction_id") != template
                    or npc.get("rank") != 0 or npc.get("friendly_to") or npc.get("npc_flags") != 0
                    or len(points) < 2 or any(p["zone"] != zone for p in points)):
                continue
            existing = merged.get(creature)
            if existing and (existing.get("team_dependent") or any(a.get("is_team_award") or a.get("side") for a in existing["awards"])
                    or tuple((a["faction"], a["base_value"], a["max_standing_rank_inclusive"]) for a in existing["awards"]) != slots):
                continue
            fixed = verified.get(creature, set())
            merged[creature] = {
                # No permanent named slot still allows credit for explicit quest kills.
                "fixed_spawns": [p for p in points if (p["x"], p["y"]) in fixed],
                "creature_id": creature, "outdoor_farming_candidate": True, "recorded_amounts": True,
                "awards": [{"faction": f, "base_value": value, "max_standing_rank_inclusive": rank}
                           for f, value, rank in slots],
            }
    return merged.values()


def reviewed_sites(classic, forever):
    # Match one unambiguous live map point to one active reference spawn.
    # Exclude alternate species, formations, pools, scripts and roaming patrols.
    zones = json.loads((Path(__file__).resolve().parents[1] / "public/data/forever/zones.json").read_bytes())
    bounds = {z["id"]: z["map"]["bounds"] for z in zones if (z.get("map") or {}).get("bounds")}
    result = ["npc,zone,x,y,classic_guid"]
    with sqlite3.connect(classic.resolve().as_uri() + "?mode=ro", uri=True) as db, \
         sqlite3.connect(forever.resolve().as_uri() + "?mode=ro", uri=True) as live:
        for names, zone, _, _, _ in GROUPS:
            b = bounds[zone]
            mapped = {}
            for npc, x, y in live.execute("""
                SELECT entity_id,x,y FROM m_spawn WHERE entity_type='npc' AND zone_id=?
                  AND instr(',' || sources || ',', ',questie,') > 0 AND x BETWEEN 0 AND 100 AND y BETWEEN 0 AND 100
            """, (zone,)):
                mapped.setdefault((round(x, 2), round(y, 2)), set()).add(npc)
            for npc in names:
                points = [p for p, occupants in mapped.items() if occupants == {npc}]
                approved = []
                for guid, north, west in db.execute("""
                    SELECT c.guid,c.position_x,c.position_y FROM creature c
                    WHERE c.id=? AND c.map=? AND c.id2=0 AND c.id3=0 AND c.id4=0 AND c.id5=0
                      AND c.patch_min<=10 AND c.patch_max>=10 AND c.spawn_flags=0 AND c.movement_type IN (0,1)
                      AND NOT EXISTS (SELECT 1 FROM pool_creature p WHERE p.guid=c.guid AND p.patch_min<=10 AND p.patch_max>=10)
                      AND NOT EXISTS (SELECT 1 FROM pool_creature_template p WHERE p.id=c.id AND p.patch_min<=10 AND p.patch_max>=10)
                      AND NOT EXISTS (SELECT 1 FROM creature_groups g WHERE g.leader_guid=c.guid OR g.member_guid=c.guid)
                      AND NOT EXISTS (SELECT 1 FROM creature_linking l WHERE l.guid=c.guid OR l.master_guid=c.guid)
                """, (npc, b["map"])):
                    nearby = [(x, y) for x, y in points if math.hypot(
                        b["maxY"] - (b["maxY"]-b["minY"])*x/100-west,
                        b["maxX"] - (b["maxX"]-b["minX"])*y/100-north) <= 12]
                    if len(nearby) == 1:
                        approved.append((*nearby[0], guid))
                matches = Counter((x, y) for x, y, _ in approved)
                for x, y, guid in sorted(approved):
                    if matches[x, y] == 1:
                        result.append(f"{npc},{zone},{x:.2f},{y:.2f},{guid}")
    return "\n".join(result) + "\n"


def verify(classic, recordings):
    builds = {}
    with sqlite3.connect(classic.resolve().as_uri() + "?mode=ro", uri=True) as db:
        for names, _, _, slots, versions in GROUPS:
            for creature, name in names.items():
                row = db.execute("""
                    SELECT RewOnKillRepFaction1, RewOnKillRepValue1, MaxStanding1,
                           RewOnKillRepFaction2, RewOnKillRepValue2, MaxStanding2,
                           IsTeamAward1, IsTeamAward2, TeamDependent
                      FROM creature_onkill_reputation WHERE creature_id = ? AND patch <= 10
                      ORDER BY patch DESC LIMIT 1
                """, (creature,)).fetchone()
                if row is None or tuple(row[i:i+3] for i in (0, 3) if row[i]) != slots or any(row[6:]):
                    raise ValueError(f"Classic does not support the listed award slots for {name}")
                expected = {str(f): str(value) for f, value, _ in slots}
                witnessed = False
                for version in versions:
                    if version not in builds:
                        path = recordings / f"1.60.1.{version}" / "creatures.json"
                        builds[version] = json.loads(path.read_bytes())["creatures"]
                    record = builds[version].get(str(creature), {})
                    for race, factions in record.get("rep", {}).items():
                        # Require an ordinary receipt for every signed slot in the same race/build.
                        if "|" in race or race == "Human" or record.get("name") != name:
                            continue
                        if set(factions) != set(expected) or any(
                            set(factions[f]) != {amount} or factions[f][amount] <= 0 for f, amount in expected.items()
                        ):
                            raise ValueError(f"Conflicting payout for {name} on {version}")
                        witnessed = True
                if not witnessed:
                    raise ValueError(f"No matching Forever receipt for {name}")
    print(f"Verified {sum(len(names) for names, *_ in GROUPS)} creature reward records")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("classic", type=Path)
    parser.add_argument("recordings", type=Path)
    parser.add_argument("forever", type=Path)
    parser.add_argument("--write-sites", action="store_true")
    args = parser.parse_args()
    verify(args.classic, args.recordings)
    sites = reviewed_sites(args.classic, args.forever)
    if args.write_sites:
        SITES.write_text(sites, encoding="utf8")
    elif SITES.read_text(encoding="utf8") != sites:
        raise ValueError("Spawn positions differ from the reviewed manifest")
    print(f"Verified {len(sites.splitlines()) - 1} independent spawn positions")
