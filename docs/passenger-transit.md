# Passenger routes in Forever

The passenger graph has separate boarding and arrival pins for each service. Taxi IDs stay associated with their flight masters. A change at Menethil, Auberdine, Grom'gol, or a capital can involve walking to another pier or platform.

| Service | Boarding evidence |
| --- | --- |
| Booty Bay – Ratchet | Forever client path 241, with shipmasters Grizzlowe and Grimble standing on the docks. Both factions use the same passenger stops. |
| Orgrimmar – Undercity – Grom'gol | Paths 285, 301 and 302. The six zeppelin masters identify the correct side and floor of each tower. |
| Menethil – Theramore, Rut'theran – Auberdine, Feathermoon – Forgotten Coast | Paths 292, 293 and 303. Dockside attendants, sentinels, signal triggers and the Rut'theran pier placements locate the landward side. The Feathermoon ferry takes a different course in each direction. |
| Menethil → Southshore → Auberdine → Menethil | Path 11167 stops at nodes 7, 20 and 34, in that order. Menethil's other pier goes to Theramore. |
| Stormwind Harbor – Auberdine, Steamwheedle Port – Powderfuse Port | Paths 11616 and 11391. Quest 97894 identifies the south pier in Stormwind Harbor. Both factions can use the Steamwheedle route. |
| Valanaar – Dalaran or Skywatcher Plateau | Skycutter paths 11398 and 11457, the two Valanaar dockmasters and the shore-side floors next to the docked vehicles. Quests 94946 and 95349 ask players to board different skycutters. |
| Ironforge – Stormwind tram | City entrance triggers 2175 and 2173 lead to map 369. The return portals place the player at the city-side landings (VMaNGOS `areatrigger_teleport` rows 2166 and 2171). Both areas have a traversable approach. |

These sailing routes are corroborated by Blizzard's description of the new shipping lanes and the player-observed Forever timetable. Durations are planning estimates. For outdoor stops, the extractor checks the shore pin against the stationary Forever client vessel. A zero-height ship origin can sit in water and a zeppelin origin can hang above its tower. [Blizzard's Forever overview](https://worldofwarcraft.blizzard.com/en-gb/news/24304071) · [Forever transport map](https://www.wowhead.com/forever/guide/flight-points-zeppelins-and-ships)

Monty, the rats and Nipsy occupy the separate Deeprun Tram instance. The city maps mark the station entrances and the instructions identify the platform inside. The Dalaran skydock connects to the island by skycutter; an onward walk across the city walls to Southshore is unverified. [Deeprun Rat Roundup](https://www.wowhead.com/forever/quest=6661/deeprun-rat-roundup) · [Me Brother, Nipsy](https://www.wowhead.com/forever/quest=6662/me-brother-nipsy)

The raised pier in Auberdine has a small missing connection at the inn. VMaNGOS `creature_movement` records Auberdine Sentinel 38996 walking from point 31 to point 32. For a walking route that needs this doorway, the planner joins those positions and uses the sampled floors on either side for both cost and map directions.

When loading a saved guide, the planner recognizes the former passenger cards by their generated title, departure and landing. It moves those pins to the actual terminals, clears the superseded walking paths and preserves step IDs and completion. A saved Menethil-to-Auberdine card tells the player to stay aboard at Southshore. Regenerating recalculates the travel times. Older addon-only imports that did not record a landing keep manual completion.
