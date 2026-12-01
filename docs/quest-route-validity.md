# Quest validity in generated routes

The route audit covers every quest shipped with Quest Relay. It distinguishes a quest the planner can complete from pickup, a quest it can finish using the character's inventory or log, and a quest it withheld in the tested conditions.

## November 30 snapshot

The per-quest run exercised 60,781 scenarios and replayed 82,123 emitted steps across 4,769 quest IDs and 6,286 eligible quest/faction pairs. It found zero violations of the checked rules. Each ID appears once in the breakdown below, using its earliest successful scenario on either eligible faction.

| First scenario that produced a hand-in | Quest IDs |
| --- | ---: |
| Starting at pickup with the required character eligibility | 3,729 |
| Starting with the needed materials | 602 |
| Starting with the quest already active | 19 |
| Planning alongside a parent quest or dungeon | 3 |
| Starting with an explicit client-ready hand-in | 209 |
| No hand-in in the tested scenarios | 207 |

Of the 207 IDs without a hand-in, 148 have a live offer or collector condition, 40 fall outside the simulated endgame goals, six lack a mapped collector, six are parent/helper exchanges, three have unresolved work, three are restricted or disabled, and one fell outside the sampled dungeon/level window. The coverage table records the reason for each affected faction.

The mixed-route sweep generated 340 guides across all 56 playable race/class combinations and replayed 53,626 steps covering 1,634 distinct quests. It found zero violations of the checked rules.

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
