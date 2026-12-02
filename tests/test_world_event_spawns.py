"""Check pool, template and alternate-spawn rules against a small world snapshot."""
import sqlite3
import unittest

from scripts.world_event_spawns import outdoor_event_farms


class EventSpawnTests(unittest.TestCase):
    def test_only_gate_creatures_with_exclusively_event_locations(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.executescript("""
            CREATE TABLE game_event(entry,description,holiday);
            INSERT INTO game_event VALUES (65,'Opening',0),(27,'Night',0);
            CREATE TABLE creature(guid,map,id,id2,id3,id4,id5,patch_min,patch_max);
            INSERT INTO creature VALUES
              (1,0,100,200,0,0,0,0,10),(2,0,101,0,0,0,0,0,10),
              (3,0,102,0,0,0,0,0,10),(4,0,103,0,0,0,0,0,10),
              (5,33,200,0,0,0,0,0,10),(6,0,104,0,0,0,0,0,10),
              (7,0,105,0,0,0,0,0,10),(8,0,106,0,0,0,0,0,10);
            CREATE TABLE gameobject(guid,id,map,patch_min,patch_max);
            INSERT INTO gameobject VALUES (20,900,0,0,10);
            CREATE TABLE pool_template(entry,max_limit,patch_min,patch_max);
            INSERT INTO pool_template VALUES (10,1,0,10),(11,1,0,10),(12,1,0,10);
            CREATE TABLE pool_pool(pool_id,mother_pool);
            INSERT INTO pool_pool VALUES (11,10),(12,10);
            CREATE TABLE pool_creature(guid,pool_entry,patch_min,patch_max);
            INSERT INTO pool_creature VALUES (1,11,0,10);
            CREATE TABLE pool_creature_template(id,pool_entry,patch_min,patch_max);
            INSERT INTO pool_creature_template VALUES (101,11,0,10),(102,11,0,7);
            CREATE TABLE pool_gameobject(guid,pool_entry,patch_min,patch_max);
            CREATE TABLE pool_gameobject_template(id,pool_entry,patch_min,patch_max);
            INSERT INTO pool_gameobject_template VALUES (900,12,0,10);
            CREATE TABLE game_event_creature(guid,event);
            INSERT INTO game_event_creature VALUES (3,-65),(4,27),(6,65),(7,65),(7,27);
            CREATE TABLE game_event_gameobject(guid,event);
            INSERT INTO game_event_gameobject VALUES (20,65);
            CREATE TABLE game_event_creature_data(guid,entry_id,event,patch);
            INSERT INTO game_event_creature_data VALUES (8,107,65,0),(8,108,65,7);
        """)
        farms, objects, _ = outdoor_event_farms(db, set(range(100, 109)) | {200}, {900})
        self.assertEqual(farms, {100: ([65], 1, 1), 101: ([65], 1, 1),
                                 104: ([65], 1, 0), 108: ([65], 1, 0)})
        self.assertEqual(objects, {900: ([65], 1, 0)})


if __name__ == "__main__":
    unittest.main()
