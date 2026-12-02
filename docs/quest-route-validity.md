# Quest validity in generated routes

The route audit covers every quest shipped with Quest Relay. It distinguishes a quest the planner can complete from pickup, a quest it can finish using the character's inventory or log, and a quest it withheld in the tested conditions.

## December 2 route replay

The per-quest run exercised 60,820 scenarios and replayed 81,502 emitted steps across 4,770 quest IDs and 6,288 eligible quest/faction pairs. It found zero violations of the checked rules. Each ID appears once in the breakdown below, using its earliest successful scenario on either eligible faction.

| First scenario that produced a hand-in | Quest IDs |
| --- | ---: |
| Starting at pickup with the required character eligibility | 3,721 |
| Starting with the needed materials | 617 |
| Starting with the quest already active | 19 |
| Planning alongside a parent quest or dungeon | 3 |
| Starting with an explicit client-ready hand-in | 203 |
| No hand-in in the tested scenarios | 207 |

The 207 IDs without a hand-in include event-dependent contacts, level-60 quests outside the selected goals, missing collectors, encounter helpers and restricted quests. The coverage table records the conditions for each faction.

The mixed-route sweep generated 340 guides across all 56 playable race/class combinations and replayed 48,134 steps covering 1,483 distinct quests. It found zero violations of the checked rules.

## December 2 contact and fishing checks

The terrain check compared 2,367 distinct mapped pickup and hand-in positions across 4,769 quests with up to eight nearby quest, flight or inn locations in the same zone. Twelve positions had a one-way barrier against every tested neighbor. Of 21 quests using those positions, 14 failed to generate from a nearby town or tunnel with terrain enabled and completed with terrain disabled. All 14 now generate from those same starting positions with terrain enabled. Three level-60 warlock exchanges remained unavailable under both settings. That comparison does not establish their offer or disguise requirements.

| Place | Directions used by the guide |
| --- | --- |
| Tower of Azora | Enter at the foot of the ramps and go upstairs to Theocritus or Kitta Firewind. The Forever spawn records place them at elevation 99 and the guards on multiple floors below them. [Theocritus](https://www.wowhead.com/forever/npc=313/theocritus) |
| Auberdine | Approach the inn from town. The guide distinguishes the outdoor wanted poster, Laird downstairs, Wizbang upstairs and Cerellean on the raised dock. A beach-to-pier segment on the original mesh only allowed dropping into the water. [Auberdine contacts in the World of Warcraft Atlas](https://ptgmedia.pearsoncmg.com/imprint_downloads/brady/connected/wowatlas/RegionalIndices_hr.pdf#page=17) |
| Shadow Hold | Follow the outer tunnel to the equipment room, then use the quest directions for the inner rooms. Arko’narin's escort in the original database walks to the chest and back out. The terrain showed a 95-yard drop through the ceiling on the way to the inner rooms. [Rescue From Jaedenar](https://www.wowhead.com/forever/quest=5203/rescue-from-jaedenar) · [Ulathek's room](https://www.wowhead.com/forever/npc=14523/ulathek) |
| Mazthoril | Take the cobalt rune in the back chamber at 52.65, 55.78 to Haleh's summit. The two VMaNGOS rune objects, 176164 and 176165, cast the reciprocal teleport spells 17159 and 17160. The route keeps the separate lower and upper floors. [The Matron Protectorate](https://www.wowhead.com/forever/quest=5160/the-matron-protectorate) |
| Blackrock Mountain | Loot Blackhand's Command from the Scarshield Quartermaster in the hallway outside Blackrock Spire. The former Stranglethorn pin was a recorded player kite. The current Classic database spawn projects to 34.94, 27.86 on the Burning Steppes map. [Quartermaster location](https://www.wowhead.com/forever/npc=9046/scarshield-quartermaster) |

The local terrain scan also found 206 positions without an unambiguous sampled floor and 71 contact records without a mapped position. Those cases need other evidence to distinguish missing map coverage from a genuine obstacle. The route continues to use estimates where the walking mesh cannot identify the floor.

Fishing stops now require the learned skill. *The Family and the Fishing Pole* awards its named pole at turn-in. A player without Fishing can bring or buy the tradeable Darkshore Grouper. Wizbang's two quests require Fishing 30. Nat Pagle's four catches retain their own named waters. For the Stonescale Eel writ, the guide checks the mapped ordinary fishing pools against the minimum Fishing rank for the water. The seasonal School of Tastyfish is omitted from normal routes. [Darkshore Grouper](https://www.wowhead.com/forever/item=12238/darkshore-grouper) · [Nat Pagle quest](https://www.wowhead.com/forever/quest=6607/nat-pagle-angler-extreme) · [Stonescale Eel](https://www.wowhead.com/forever/item=13422/stonescale-eel)

## December 2 spawn map checks

Of 196,630 Forever spawn records, 178,673 name a zone with its own map. None of the remaining records has a mapped parent in the client's area hierarchy. The extractor preserves known instance coordinates on their original map. An outdoor waypoint from a separate interior map needs a verified coordinate transform or an identified entrance.

Deadwind Pass has a Forever map and outdoor spawns, even though no route quest lists it as its home zone. The planner can now start in the pass and compare its camps for quests from other zones. A character carrying three Buzzard Wings can finish *Barbecued Buzzard Wings* at the Sky Shadow camp near 43.2, 44.9. [Forever map and zone level ranges](https://www.wowhead.com/forever/classicplus-world-map-outro)

Two off-map destinations illustrate the limit of a zone pin. VMaNGOS places Mistress Natalia next to the Hive'Regal crystal beyond the southern edge of the Silithus map. *Into the Maw of Madness* marks the southwest tunnel at 55, 87 and identifies the final chamber. The outdoor combat limit still applies to the level-62 elite. The dirt for *Draconic for Dummies* and *rAnS0m* lies on the southernmost island across fatigue water. The collector remains unpinned because the island is outside the Tanaris map. Meridith offers her swim-speed song after *Love Song for Narain*. [Into the Maw of Madness](https://www.wowhead.com/classic/quest=8306/into-the-maw-of-madness) · [Freshly Dug Dirt](https://www.wowhead.com/classic/object=180652/freshly-dug-dirt) · [Scepter quest guide](https://www.wowhead.com/classic/guide/scepter-of-the-shifting-sands-scarab-lord-legendary-mount)

## Check a particular quest

- Search its ID in the [route replay results](quest-route-coverage.csv). Each eligible faction has a row. Read the assessment, the individual scenarios and any reason the candidate was withheld.
- Look up its giver, collector and objective sources in the [quest evidence table](quest-evidence.csv). The [offer comparison](quest-offer-gates.csv) records source-specific prerequisites and availability conditions.
- For quests with no upstream objective rows, the [text-objective review](quest-text-check.csv) records the work represented in Quest Relay or the evidence for a contact-only step. Named events, costs, missing recipients and supplied parcels can all affect a quest with zero raw counters.
- The [catalog findings](forever-data-findings.csv) include references to quests outside the guide, unmapped sources, unknown yields and repeatables whose farming rules have yet to be established.
- The [outdoor loot audit](quest-loot-farms.md) records which repeat-drop waypoints were replayed, which camps changed and where Forever spawn or yield evidence is incomplete.
- The [intermediate material review](quest-source-materials.csv) covers keys, bait, tools and other inputs that can be missing even when the final quest counter is present.

## What the route checks caught

*A Bijou for Zanza* used to credit a hand-in at Vinchaxa without sending the player to the altar. The planner now checks for any of the nine Hakkari Bijou colors, directs the player to use one on Yojamba Isle and consumes that copy. A player who has already destroyed it can use the completion reported by the game. [Forever quest record](https://www.wowhead.com/forever/quest=8240/a-bijou-for-zanza)

*Locating the Lost City* had the same NPC at both ends. Its new objective sends the player to the Vile Reef cavern before returning. *Philmor's Favor* directs the player upstairs to place the shipment and then downstairs to Elaine. [Locating the Lost City](https://www.wowhead.com/forever/quest=95770/locating-the-lost-city) · [Philmor's Favor](https://www.wowhead.com/forever/quest=97220/philmors-favor)

The planner checks supplied items, trainer tools, hand-in fees, mutually exclusive chains, timers, and the outdoor work attached to dungeon quests. Taming, curing and resurrection now have distinct instructions. For quests with unverified work, the addon must report the quest ready before the planner can assume the work is complete. A known, accessible collector is still required.

In *A Shred of Hope*, General Angerforge and Golem Lord Argelmach each drop a signed document. Both items display the same name. A synced bag distinguishes the two copies and the route retains the boss whose document is missing. The same ID check covers the two Bindings of the Windseeker and the four Nightmare fragments. For rescues, towers and ships that share an object name, the tracker follows the individual quest-log instruction. [Angerforge’s document](https://www.wowhead.com/forever/item=11464/marshal-windsors-lost-information) · [Argelmach’s document](https://www.wowhead.com/forever/item=11465/marshal-windsors-lost-information)

## Running the checks

```sh
npm run audit:routes -- --catalog --csv=docs/quest-route-coverage.csv
npm run audit:routes -- --all-levels
node scripts/audit-quest-evidence.mjs --out docs/quest-evidence.csv
python scripts/audit-quest-prose.py --forever PATH_TO_FOREVER_SQLITE --classic PATH_TO_CLASSIC_WORLD_SQLITE --out docs/quest-text-check.csv
python scripts/audit-offer-gates.py --source PATH_TO_FOREVER_SQLITE --classic-db PATH_TO_CLASSIC_WORLD_SQLITE --csv docs/quest-offer-gates.csv
python scripts/audit-data.py --database PATH_TO_FOREVER_SQLITE --csv docs/forever-data-findings.csv
```

The single-quest run uses real quest data, terrain, contacts and helpers, and exercises each quest on every eligible faction. The mixed-route run covers playable race/class combinations, level windows, complete routes and imported logs. Both replay the generated guide after addon export. The app also checks the final step order before offering a route to save.

The Pages workflow runs both replays before publishing the web planner.

The Forever SQLite input has SHA-256 `64b05f5c05046ca404a4b81a3585a29fffbea674fdc7168a6d93c8c768ed2d14`. The CMaNGOS Classic world SQLite reference has SHA-256 `2a26513e22e617946c2a751c68d6c787931f2896a2b248c0bb8f2d63c7d69ffc`. Classic coverage applies only to IDs present in both sources.

World events, temporary NPC availability, market stock, server scripts and character changes since the last sync can still affect a live route. A successful replay means the guide satisfied the checks against that data and snapshot. An unverified prerequisite or source can also leave a selected reputation goal open.
