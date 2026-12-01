# Outdoor quest chest respawns

Quest Relay prices the wait between openings at 151 verified outdoor waypoints for 89 object types. The estimate uses the local number of reachable chests and the respawn timer. This affects quest-item pickups, item-started quests and comparisons against vendors and other sources.

For **Look to the Stars**, a Bronze Tube occupies one of three equally weighted slots in a loot group after a 6% scope roll. Each Box of Assorted Parts has a 31⅓% chance to contain one. The reference world gives these boxes a five-minute respawn and assigns different caps to their spawn pools. Starting directly at the marked box with this quest in the log gives the following results in the route test.

| Starting point | Local chest capacity | Step for the Bronze Tube |
| --- | ---: | --- |
| Westfall, 41.27, 66.41 | 2 reachable out of a pool capped at 3 | Buy from Herble Baubbletump in Darkshire |
| Northern Barrens, 61.34, 4.70 | 1 out of 4 candidate placements | Buy from Gagsprocket in Ratchet |
| Southern Barrens, 47.38, 85.21 | 3 out of 8 candidate placements | Search the box sites in the area |

The limit applies to the pool as a whole. Even when the entire pool fits inside the search area, another player can loot a box before you arrive. In Elwynn, Clara's Fresh Apples has a single fixed placement with a ten-second respawn. **Items of Some Consequence** includes one respawn wait for two apples, and drops that wait if the character already has one.

## Evidence and coverage

The reference export considers Classic patch 1.12 placements in Kalimdor and the Eastern Kingdoms. A qualifying pin matches a single-use chest by template ID, name, world position within three yards and elevation when available. Both the outgoing and return terrain paths to each credited placement must fit within 175 yards. The count is capped separately for each simple spawn pool. The data build accepts the result only when the Forever respawn table agrees with the reference timer. [Reference export](../scripts/quest-object-camps.py) · [Verified waypoints](../scripts/forever-object-camps.csv)

The Classic core deactivates an ordinary chest when it is fully looted. It handles mining veins, reusable chests and fishing pools separately. A pool can replace a depleted chest at another member position after its respawn delay. Server configuration and player activity can change the observed wait. [Loot handler](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Handlers/LootHandler.cpp#L437-L495) · [Game object respawn](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Objects/GameObject.cpp#L630-L725) · [Pool replacement](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Maps/Pool/PoolManager.cpp#L501-L550)

Instance chests, profession gathering nodes, event placements and mixed or nested pools fall outside this timing model. It also leaves unverified coordinates and timers open. For pooled chests the local capacity is an upper bound. A qualifying position can be empty while the live member of the pool is elsewhere. When a container's average yield is known but its stack-size distribution is unknown, the planner uses an optimistic wait estimate.

To refresh the reference after a world or catalog update, run `python scripts/quest-object-camps.py path/to/vmangos.sqlite --catalog public/data/forever` and then rebuild the Forever catalog. The normal build uses the checked-in export.
