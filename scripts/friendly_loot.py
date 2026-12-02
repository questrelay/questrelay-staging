"""Cross-check ordinary quest-material farms against Forever reactions and Classic creature records."""
import argparse
import csv
import json
import sqlite3
from collections import defaultdict
from pathlib import Path


HERE = Path(__file__).resolve().parent
RULES = HERE / "forever-friendly-loot.json"
LIVE = {"collector", "contrib_measure", "manual", "player_cache", "client_cache"}


def load_rules():
    data = json.loads(RULES.read_bytes())
    return ({(n, i, chance) for n, i, chance in data["unconfirmedDrops"]},
            {n: (template, side, faction, races) for n, template, side, faction, races in data["ambientPeace"]})


def is_unconfirmed(row, drops):
    return (row["from_type"] == "npc" and row["sources"] == "questie_drops"
            and (row["from_id"], row["item_id"], row["chance"]) in drops)


def friendly(a, b):
    if b["Faction"]:
        if b["Faction"] in [a[f"Enemies_{i}"] for i in range(8)]:
            return False
        if b["Faction"] in [a[f"Friend_{i}"] for i in range(8)]:
            return True
    return bool(a["FriendGroup"] & b["FactionGroup"] or a["FactionGroup"] & b["FriendGroup"])


def hostile(a, b):
    if b["Faction"]:
        if b["Faction"] in [a[f"Enemies_{i}"] for i in range(8)]:
            return True
        if b["Faction"] in [a[f"Friend_{i}"] for i in range(8)]:
            return False
    return bool(a["EnemyGroup"] & b["FactionGroup"])


def forced_peace(faction, bit):
    for i in range(4):
        low = faction[f"ReputationRaceMasks{i}_0"] & 0xffffffff
        high = faction[f"ReputationRaceMasks{i}_1"] & 0xffffffff
        if ((high << 32) | low) & bit:
            return (not faction[f"ReputationClassMask_{i}"] and faction[f"ReputationFlags_{i}"] & 16
                    and faction[f"ReputationBase_{i}"] >= -6000)
    return False


def audit(forever, classic, catalog):
    forever.row_factory = classic.row_factory = sqlite3.Row
    npcs = {n["id"]: n for n in forever.execute("SELECT * FROM m_npc")}
    templates = {t["ID"]: t for t in forever.execute("SELECT * FROM client_factiontemplate")}
    factions = {f["ID"]: f for f in forever.execute("SELECT * FROM client_faction")}
    races = {r["id"]: r for r in forever.execute("SELECT ID,FactionID,PlayableRaceBit FROM client_chrraces")}
    meta = json.loads((catalog / "meta.json").read_bytes())
    quests = json.loads((catalog / "quests.json").read_bytes())
    required = {o["target"] for q in quests for o in q["objectives"] if o["type"] == "item"}
    required.update(q.get("sourceItem") for q in quests)
    required.update(q["start"]["id"] for q in quests if (q.get("start") or {}).get("type") == "item")
    required.update(i for q in quests for o in q["objectives"] for i in o.get("assemblyParts", []))
    reference = {r["entry"]: r for r in classic.execute("SELECT * FROM creature_template WHERE patch<=10 ORDER BY patch")}
    seen, observed_npcs = defaultdict(list), set()
    for row in forever.execute("SELECT item_id,from_id,chance,sources FROM m_item_source WHERE from_type='npc'"):
        if LIVE.intersection((row["sources"] or "").split(",")):
            observed_npcs.add(row["from_id"])
        if row["item_id"] in required:
            seen[row["from_id"]].append(row)
    with (HERE / "forever-loot-observations.csv").open(encoding="utf8", newline="") as file:
        observations = {(int(r["npc"]), int(r["item"])) for r in csv.DictReader(file)}
    observed_npcs.update(npc for npc, _ in observations)
    ordinary = {r[0] for r in classic.execute("""SELECT id FROM creature GROUP BY id
            HAVING MIN(map) >= 0 AND MAX(map) <= 1""")}
    conditional = {r[0] for r in classic.execute("""SELECT DISTINCT c.id FROM creature c WHERE
            c.guid IN (SELECT guid FROM game_event_creature UNION SELECT guid FROM game_event_creature_data
                       UNION SELECT guid FROM creature_battleground)""")}
    conditional.update(r[0] for r in classic.execute("SELECT id FROM creature_questrelation UNION SELECT id FROM creature_involvedrelation"))
    conditional.update(r[0] for r in classic.execute("""SELECT DISTINCT e.creature_id FROM creature_ai_events e
            JOIN creature_ai_scripts s ON s.id IN (e.action1_script,e.action2_script,e.action3_script)
            WHERE s.command=22"""))
    unconfirmed, peace = [], []
    for npc_id, links in sorted(seen.items()):
        n, ref = npcs.get(npc_id), reference.get(npc_id)
        if not n or not ref or n["name"].casefold() != ref["name"].casefold() or n["faction_id"] != ref["faction"]:
            continue
        side, template = n["friendly_to"], templates.get(n["faction_id"])
        if not side or not template or template["Flags"] & 0x1000:
            continue  # Contested guards can turn hostile to PvP-active players.
        faction = factions.get(template["Faction"])
        if not faction:
            continue
        # A weak historical drop attribution to a service NPC has no supporting
        # loot channel. Keep any independent Forever observation of the pairing.
        # Vendor flag 4 and flightmaster flag 8 are present in both datasets.
        service = (n["npc_flags"] or 0) & ref["npc_flags"] & (4 | 8)
        always_friendly = side == "AH" and template["ID"] == 35 and (n["npc_flags"] or 0) & ref["npc_flags"] & 3
        if (service or always_friendly) and not (ref["loot_id"] or ref["skinning_loot_id"] or ref["pickpocket_loot_id"]):
            for link in links:
                if (link["sources"] == "questie_drops" and link["chance"] and (npc_id, link["item_id"]) not in observations):
                    unconfirmed.append([npc_id, link["item_id"], link["chance"]])
        # Stanley's quest despawns 2274 and spawns Enraged Stanley (2275).
        # Never generalize both-side friendly markers to scripted bosses or duels.
        if npc_id != 2274 and (side not in ("A", "H") or npc_id not in ordinary or npc_id in conditional
                               or ref["script_name"] or n["npc_flags"] or ref["npc_flags"]):
            continue
        if npc_id in observed_npcs:
            continue
        if faction["ParentFactionID"] in (67, 469):
            continue  # Already covered by the city forced-peace rules.
        mask = 0
        for player in meta["races"]:
            race = races[player["id"]]
            if player["faction"][0] not in side:
                continue
            other = templates[race["FactionID"]]
            bit = 1 << race["PlayableRaceBit"]
            if faction["ReputationIndex"] >= 0:
                if forced_peace(faction, bit):
                    mask |= bit
            elif (not hostile(template, other) and not hostile(other, template)
                  and (friendly(template, other) or friendly(other, template))):
                mask |= bit
        if mask:
            peace.append([npc_id, template["ID"], side, faction["ID"] if faction["ReputationIndex"] >= 0 else 0, mask])
    print(f"{len(required - {None})} quest items, {len(seen)} candidate NPCs, {len(peace)} ordinary-farm restrictions, "
          f"{len(unconfirmed)} uncorroborated drops from {len({r[0] for r in unconfirmed})} service NPCs")
    return {"unconfirmedDrops": sorted(unconfirmed), "ambientPeace": peace}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("forever", type=Path)
    parser.add_argument("classic", type=Path)
    parser.add_argument("--catalog", type=Path, default=HERE.parent / "public/data/forever")
    parser.add_argument("--out", type=Path, default=RULES)
    args = parser.parse_args()
    with sqlite3.connect(args.forever.resolve().as_uri() + "?mode=ro", uri=True) as f, \
         sqlite3.connect(args.classic.resolve().as_uri() + "?mode=ro", uri=True) as c:
        result = audit(f, c, args.catalog)
    args.out.write_text("{\n" + ",\n".join('  "' + k + '": [\n' + ",\n".join("    " + json.dumps(row) for row in v)
                                               + "\n  ]" for k, v in result.items()) + "\n}\n", encoding="utf8")
