"""Identify outdoor combat sources that exist only during documented world events.

GameEventMgr.cpp attaches a positive event GUID to its top-level spawn pool and
disables ordinary spawning for that pool. Negative events instead despawn a
normal GUID. Nights, rotating rares, and ordinary dungeon bosses are outside
this audit. All direct and alternate NPC IDs share the GUID's availability.
"""
import argparse
import csv
import json
import sqlite3
from collections import defaultdict
from pathlib import Path


def outdoor_event_farms(db, candidates, object_candidates=()):
    events = dict(db.execute("SELECT entry,description FROM game_event"))
    # Event 65 only runs in the opening phase, even though its spawns remain
    # in the patch-10 creature table. Keep historic activation requirements.
    seasonal = {i for i, in db.execute("SELECT entry FROM game_event WHERE holiday>0")}
    seasonal.update({13, 14, 17, 21, 22, 28, 34, 38, 39, 40, 41, 42, 43, *range(52, 66),
                     *range(68, 76), 85, *range(90, 100), 129, 130})
    active = "10 BETWEEN patch_min AND patch_max"
    creatures = list(db.execute(f"SELECT guid,map,id,id2,id3,id4,id5 FROM creature WHERE {active}"))
    objects = list(db.execute(f"SELECT guid,map,id FROM gameobject WHERE {active}"))
    pools = {p for p, in db.execute(f"SELECT entry FROM pool_template WHERE {active} AND max_limit>0")}
    parents = defaultdict(set)
    for child, parent in db.execute("SELECT pool_id,mother_pool FROM pool_pool"):
        if child in pools and parent in pools:
            parents[child].add(parent)

    def root(pool):
        seen = set()
        while parents[pool]:
            if pool in seen or len(parents[pool]) != 1:
                return None
            seen.add(pool)
            pool = next(iter(parents[pool]))
        return pool

    roots = {}
    direct = defaultdict(set)
    pool_events = defaultdict(set)
    for kind, rows in (("creature", creatures), ("gameobject", objects)):
        spawns = [(row[0], row[2]) for row in rows]
        available = {guid for guid, _ in spawns}
        members = defaultdict(set)
        templates = defaultdict(set)
        for entry, pool in db.execute(f"SELECT id,pool_entry FROM pool_{kind}_template WHERE {active}"):
            if pool in pools:
                templates[entry].add(pool)
        for guid, entry in spawns:
            if entry in templates:
                members[guid].update(templates[entry])
        for guid, pool in db.execute(f"SELECT guid,pool_entry FROM pool_{kind} WHERE {active}"):
            if pool in pools and guid in available:
                members[guid].add(pool)
        for guid, choices in members.items():
            tops = {root(pool) for pool in choices}
            if len(tops) == 1 and None not in tops:
                roots[kind, guid] = next(iter(tops))
        for guid, event in db.execute(f"SELECT guid,event FROM game_event_{kind}"):
            if guid not in available or event <= 0 or event not in events:
                continue
            direct[kind, guid].add(event)
            pool = roots.get((kind, guid))
            if pool is not None:
                pool_events[pool].add(event)

    def collect(kind, rows, wanted):
        slots = defaultdict(list)
        for guid, map_id, *entries in rows:
            own = direct.get((kind, guid), set())
            pooled = pool_events.get(roots.get((kind, guid)), set())
            # Conflicting root pool links are invalid. Only infer a restriction
            # from pool membership when every member identifies the same event.
            gated = own or (pooled if len(pooled) == 1 else {None})
            for entry in set(entries).intersection(wanted):
                slots[entry].extend((guid, map_id, event, bool(event and not own)) for event in gated)
        return slots

    by_npc = collect("creature", creatures, candidates)
    by_object = collect("gameobject", objects, object_candidates)
    maps = {row[0]: row[1] for row in creatures}
    # Alternate templates in creature_data are active only during their
    # specified event. Costume, equipment or spell-only changes do not
    # restrict the underlying creature's existence.
    for guid, npc, event in db.execute("""
        SELECT guid,entry_id,event FROM game_event_creature_data c WHERE entry_id>0 AND patch=(
            SELECT MAX(patch) FROM game_event_creature_data d WHERE d.guid=c.guid AND d.event=c.event AND d.patch<=10)
    """):
        if guid in maps and npc in candidates:
            by_npc[npc].append((guid, maps[guid], event, False))

    def event_only(entries):
        result = {}
        for entry, slots in entries.items():
            if not any(m in (0, 1) for _, m, _, _ in slots) or any(e not in seasonal for _, _, e, _ in slots):
                continue
            result[entry] = (sorted({e for _, _, e, _ in slots}), len({g for g, _, _, _ in slots}),
                             len({g for g, _, _, inherited in slots if inherited}))
        return result

    return event_only(by_npc), event_only(by_object), events


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("world", type=Path)
    parser.add_argument("--catalog", type=Path, default=Path(__file__).resolve().parents[1] / "public/data/forever")
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("forever-world-event-farms.csv"))
    args = parser.parse_args()
    items = json.loads((args.catalog / "items.json").read_text(encoding="utf-8"))
    objects = json.loads((args.catalog / "objects.json").read_text(encoding="utf-8"))
    reputation = json.loads((args.catalog / "mobReputation.json").read_text(encoding="utf-8"))
    candidates = {s["id"] for item in items.values() for s in item["sources"]
                  if s["type"] in ("npc", "pickpocket") and s["locations"]
                  and (s["chance"] or s.get("observedLoot") or s.get("documentedLoot"))}
    candidates.update(mob["creatureId"] for mob in reputation)
    pickups = {s["id"] for item in items.values() for s in item["sources"]
               if s["type"] in ("object", "fishing") and s["locations"]
               and (s["chance"] or s.get("observedLoot") or s.get("documentedLoot"))}
    with sqlite3.connect(args.world.resolve().as_uri() + "?mode=ro", uri=True) as db:
        farms, event_objects, events = outdoor_event_farms(db, candidates, set(map(int, objects)))
        names = dict(db.execute("SELECT entry,name FROM creature_template"))
        templates = {i for i, in db.execute("SELECT DISTINCT entry FROM gameobject_template")}
        permanent = {i for i, in db.execute("""SELECT DISTINCT id FROM gameobject
            WHERE 10 BETWEEN patch_min AND patch_max AND spawntimesecsmin>=0""")}
    with args.out.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(("npc", "name", "events", "spawn_guids", "inherited_pool_guids", "controllers"))
        for npc, (ids, guids, pooled) in sorted(farms.items()):
            writer.writerow((npc, names[npc], "|".join(map(str, ids)), guids, pooled,
                             " | ".join(events[i] for i in ids)))
    for obj, (ids, guids, pooled) in sorted(event_objects.items()):
        print(f"{objects[str(obj)]['name']} ({obj}): {guids} event GUIDs, {pooled} inherited, {ids}")
    for obj in sorted(pickups - permanent):
        if obj not in templates:
            reason = "outside the reference catalog"
        elif objects[str(obj)].get("requiresActivation"):
            reason = "requires a documented player action or event"
        else:
            reason = "review: no normal spawn in the reference catalog"
        print(f"{objects[str(obj)]['name']} ({obj}): {reason}")


if __name__ == "__main__":
    main()
