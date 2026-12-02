"""Extract scripted-only loot sources from a VMaNGOS world SQLite dump.

Run after regenerating the item catalog. Keep the reviewed export in source
control so normal data builds work without a second source database.
"""
import argparse
import csv
import json
import sqlite3
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# These quest encounters are created in C++ rather than SQL (VMaNGOS 78b4ad2).
# Questie and player sightings locate the fight, but do not start the event.
QUEST_ENCOUNTERS = (
    ("loch_modan.cpp", "AreaTrigger_at_huldar_miran", "Resupplying the Excavation ambush", (1981,)),
    ("loch_modan.cpp", "npc_miranAI", "Protecting the Shipment escort", (2149,)),
    ("darkshore.cpp", "npc_prospector_remtravelAI", "The Absent Minded Prospector escort", (2158, 2159, 2160)),
    ("ashenvale.cpp", "npc_feero_ironhandAI", "Supplies to Auberdine escort", (3898, 3899, 3900)),
    ("stonetalon_mountains.cpp", "npc_piznikAI", "Gerenzo's Orders defense", (3998, 4001)),
    ("desolace.cpp", "npc_melizza_brimbuzzleAI", "Get Me Out of Here! escort", (4660,)),
    ("westfall.cpp", "npc_daphne_stilwellAI", "The Tome of Valor defense", (6180,)),
    ("burning_steppes.cpp", "npc_grark_lorkrubAI", "Precarious Predicament escort", (9522, 9605)),
    ("ashenvale.cpp", "npc_torekAI", "Torek's Assault escort", (12860,)),
    ("western_plaguelands.cpp", "npc_the_scourge_cauldronAI", "Approach the cauldron on its Target quest", (11075, 11076, 11077, 11078)),
    ("desolace.cpp", "GOHello_go_hand_of_iruxos_crystal", "Activate the Hand of Iruxos Crystal", (11876,)),
    ("hinterlands.cpp", "GOHello_go_lards_picnic_basket", "Open Lard's Picnic Basket", (14748,)),
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("forever-triggered-loot.csv"))
    args = parser.parse_args()
    catalog = json.loads((ROOT / "public/data/forever/items.json").read_text(encoding="utf-8"))
    sources = {s["id"] for item in catalog.values() for s in item["sources"] if s["type"] == "npc"
               and s["locations"] and (s["chance"] or s.get("observedLoot") or s.get("documentedLoot"))}
    with sqlite3.connect(args.database.resolve().as_uri() + "?mode=ro", uri=True) as db:
        spawned = {npc for row in db.execute("SELECT id, id2, id3, id4, id5 FROM creature") for npc in row}
        summons = defaultdict(list)
        for filename, controller, note, enemies in QUEST_ENCOUNTERS:
            for npc in enemies:
                if npc in sources and npc not in spawned:
                    summons[npc].append((filename, controller, note))
        # TEMP_SUMMON_CREATURE (10) and UPDATE_ENTRY (27) both name the
        # resulting creature in datalong. A transformed form is no more an
        # independently available farm than a summoned creature.
        for table, in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%scripts'"):
            columns = {r[1] for r in db.execute(f"PRAGMA table_info({table})")}
            if {"id", "command", "datalong", "comments"} <= columns:
                for script, npc, note in db.execute(f"SELECT id, datalong, comments FROM {table} WHERE command IN (10, 27)"):
                    if npc in sources and npc not in spawned:
                        summons[npc].append((table, script, note))
        scripted = set(summons)
        # SpellEffects.cpp: summon, wild, guardian, pet, critter and demon use
        # effectMiscValue as the creature entry. Keep a specific script record
        # when both systems document the same encounter.
        for slot in (1, 2, 3):
            for npc, spell, name in db.execute(f"""
                SELECT DISTINCT effectMiscValue{slot}, entry, name FROM spell_template
                WHERE effect{slot} IN (28, 41, 42, 56, 97, 112)"""):
                if npc in sources and npc not in spawned and npc not in scripted:
                    summons[npc].append(("spell_template", spell, name))
        names = dict(db.execute("SELECT entry, name FROM creature_template"))
        with args.out.open("w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f, lineterminator="\n")
            writer.writerow(("npc", "name", "kind", "controller", "description"))
            for npc, triggers in sorted(summons.items()):
                table, script, note = min(triggers, key=lambda t: (not t[2], t))
                writer.writerow((npc, names[npc], "summon", f"{table}/{script}", note))
            for npc, event, note in db.execute("""
                SELECT DISTINCT c.id, e.entry, e.description FROM creature c
                JOIN game_event_creature ec ON ec.guid=c.guid JOIN game_event e ON e.entry=ec.event
                WHERE c.spawntimesecsmin=999999999 AND c.spawntimesecsmax=999999999 AND e.hardcoded=1
                ORDER BY c.id"""):
                if npc in sources:
                    writer.writerow((npc, names[npc], "event", f"game_event/{event}", note))
            # PallidHorrorAI in src/scripts/world/scourge_invasion.cpp summons
            # this minion during the capital invasions. There is no spawn GUID.
            if 16383 in sources and 16383 not in spawned and db.execute("""
                    SELECT 1 FROM creature_template WHERE entry=16383
                    AND script_name='scourge_invasion_minion'""").fetchone():
                writer.writerow((16383, names[16383], "event", "scourge_invasion.cpp/PallidHorrorAI",
                                 "Summoned in Stormwind or Undercity during the Scourge Invasion"))


if __name__ == "__main__":
    main()
