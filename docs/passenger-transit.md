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

## Timing sources for zone scheduling

The current taxi estimate uses the length of the Forever flight path at 30 yards per second plus delays recorded at path nodes. Recorded flights can validate it. InFlight publishes player-contributed Forever timings. A completed ride with a known sequence of flight masters provides one observation for that direction and itinerary. A through-ticket can follow a different path from two separately booked flights. [InFlight's Forever timing update](https://www.curseforge.com/wow/addons/inflight-taxi-timer/files/10024026)

The Sepulcher to Tarren Mill is a calibration case. InFlight's Forever table gives 74 seconds each way, matching observed one-hop rides. The path model gives about 96 seconds outbound and 100 seconds returning. Record the character's Frequent Flier perk when comparing observations, since it changes flight speed. [Forever taxi timings](https://github.com/LudiusMaximus/InFlight/blob/38c6a71a612f9dc0b0fa756f985bc518f21d36e4/Defaults.lua#L22935-L22960) · [Forever flight speed adjustment](https://github.com/LudiusMaximus/InFlight/blob/38c6a71a612f9dc0b0fa756f985bc518f21d36e4/Converter.lua#L374-L401)

For passenger routes, Azeroth Tripview lists a **4 min 31 sec round trip** for the Steamwheedle Port–Powderfuse Port ship. MapUtils' Forever stop table splits that loop into about 78 seconds sailing toward Powderfuse, 73 seconds sailing back and 60 seconds docked at each end. The planner currently assigns three minutes each way. DockWatch also tracks arrivals and departures as players ride. [Azeroth Tripview timetable](https://www.curseforge.com/wow/addons/tripview) · [DockWatch](https://www.curseforge.com/wow/addons/dockwatch)

When scheduling future zone visits, prefer measured times for the matching Forever itinerary and keep the path estimate for missing samples. Count walking to and from the terminal separately. For a boat or zeppelin, calculate the wait at the dock from the predicted arrival there if a recent timetable observation applies to the player's realm and layer. Otherwise use the expected wait over a service cycle, accounting for time already docked. For multi-stop voyages, include each intermediate stop where the player stays aboard. Verify the change with routes where an earlier or later arrival at the dock changes whether walking, flying or sailing is fastest.
