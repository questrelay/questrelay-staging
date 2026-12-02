# Outdoor quest loot in Forever

## December 2 audit

Quest Relay screened all 4,770 shipped quests, including 3,568 item objectives and 269 quests with a recognized item pickup in the farm check. The ordinary farm check found an eligible outdoor creature source for 1,435 objectives or starters. For 1,007 of these across 773 quests, the audit generated routes starting at a scarce source, a shared spawn, or a camp where another creature in the same zone could supply more items. The replay included 37 item-started quests. Scripted encounters have separate targeted tests.

Across 160,250 route replays (83,946 Alliance and 76,304 Horde), 105,997 routes selected another mob or camp. In 36,970 replays, the guide produced no separate outdoor step for the objective. The checks found zero violations of the measured camp comparisons or modeled supply bounds. Among these, 25,098 selected shared-camp stops passed an independent check against the spawn rate of eligible occupants. The two selected object pickups with unmeasured yields were Peacebloom and the Naxxramas Crystal Fragment in Tirisfal Glades. The quest text and players' reports confirm the fragments can be gathered from the ground. [Remnants of War](https://www.wowhead.com/forever/quest=96898/remnants-of-war)

For 82 quests, 137 selected combinations of faction, item, NPC and waypoint lacked a drop rate, local spawn count or timer. These rows can still represent real sources. Live Forever rates, temporary events and competition can change the best choice. [Remaining cases by quest and waypoint](quest-loot-review.csv)

## Why some waypoints changed

A recorded drop tells us that a creature can supply the item. Farming ten copies also depends on how many creatures a player can reach, whether they respawn on their own, how often the item drops and which other quest items the same kills can supply.

| Quest | What changed for the player |
| --- | --- |
| Venture Company Mining | Farm Venture Co. Strip Miners near Crystalvein Mine at 41.55, 43.48. The original guide picked the rare Verifonix for ten crystals. |
| Heart of Disruption and Source of Power | Both factions loot the Arcane Mote from Shade of the Archmage inside the City of Dalaran. Horde characters collect Cracked Sentry Cores from Fragmented Sentries and Unstable Sentinels in the same dungeon. The old pins were on the Alterac Mountains map. [Horde quest log](https://www.wowhead.com/forever/quest=96984/heart-of-disruption) · [Source of Power](https://www.wowhead.com/forever/quest=96988/source-of-power) |
| Important Heirlooms | Collect the eight heirlooms in the Hall of Thanes beneath Ironforge, as the quest requests. A same-name object in Western Plaguelands also has reported drops. Its reports do not establish where each sample was collected. [Quest log](https://www.wowhead.com/forever/quest=96403/important-heirlooms) · [Western Plaguelands object](https://www.wowhead.com/forever/object=457387/dwarven-heirloom) |
| Horrors in the Highland | Fight Highland Horror inside Excavation Site: Wetlands for the rootcore. The same creature has outdoor sightings, but the available drop reports do not distinguish the two locations. A player already carrying the rootcore can turn it in immediately. [Quest log](https://www.wowhead.com/forever/quest=95646/horrors-in-the-highland) |
| The Theramore Docks | Swim under the eastern docks to the Captain's Footlocker at 71.53, 51.19. The separate low-rate Coral Shark drop remains in the item data. [Captain's Documents](https://www.wowhead.com/forever/item=5882/captains-documents) |
| The Nightmare's Corruption | Look for the Ashenvale fragment near the Dream portal at Bough Shadow. Reports of players kiting an Emeraldon Boughguard into Orgrimmar explain why a city sighting appeared among the farms. [Emeraldon Boughguard](https://www.wowhead.com/forever/npc=12474/emeraldon-boughguard) |
| The Hunter's Way | For four Flatland Prowler Claws in Mulgore, a Tauren starting at 48.56, 28.22 walks to the denser camp at 51.92, 31.26. At the estimated 40% drop rate, the ten local prowlers have a 38% chance to leave the player short. The larger camp has 25 prowlers. |
| Arugal's Folly | For six Glutton Shackles in Silverpine Forest, a Horde character starting at 46.63, 28.36 moves to the 20 Moonrage Gluttons near 42.15, 29.40. The ten closer spawns have a 29% chance of falling short on the first pass. |
| Look to the Stars | Both Boxes of Assorted Parts now use the reference chance of about 31% for a Bronze Tube. The planner compares opening boxes against buying the tube. |
| Bonescythe Digs and Bone Fragments | Older Eastern Plaguelands guides that sent players to Lord Darkscythe for 30 fragments now use a Scourge Soldier camp at 14.28, 25.26. The planner can choose a different camp for a new route. |
| The Mark of Quality and Improved Quality | The Lurking Feral Scar can drop hides during the OOX-22/FE escort. Ordinary hide farms now use the resident yetis. |
| Caught! | From two old Hillsbrad pins, the Alliance test guide farms Boulderfist Enforcers in Arathi and the Horde guide farms Hillsbrad Miners. An event ambusher and an unsupported Silk Cloth link on an Alterac Granite node had both produced misleading directions. |
| Snickerfang Jowls and The Decisive Striker | A character carrying both Blasted Lands quests needs three Blasted Boar Lungs. The planner prices all three when comparing camps. |

The extract counts separately attributable spawn positions within a 175-yard walk each way, using the same terrain as the planner. Multiple sightings of a patrol can describe one creature. When the outdoor camp size is unknown, the planner budgets one available spawn. It uses a recorded respawn time when available. For missing timers it estimates five minutes for an ordinary mob or the reference catalog median for that rare rank.

An additional instance check examined the 73 creature IDs in the previous review list. All 22 with Classic spawn records have outdoor placements. Anvilrage Warden, for example, has seven overworld placements and 35 inside Blackrock Depths. The other 51 IDs lack matching Classic placements, so we compared Forever quest instructions and dungeon records. Where those establish the dungeon but omit the floor coordinates, the guide identifies the entrance and names the target inside. Outdoor access for the Season of Discovery incursion creatures Dreamhunter Hound and Nightmare Weaver still lacks direct Forever confirmation. [City of Dalaran encounter journal](https://www.wowhead.com/forever/dungeon-journal/city-of-dalaran) · [Reviewed instance objectives](../scripts/reviewed_instance_objectives.py)

At 324 mapped camps across 305 creature types, the Classic spawn record rolls one occupant from several possible creatures. Near 45.92, 38.00 in Stranglethorn, 15 matching Skullsplitter spots each roll a Warrior, Axe Thrower or Mystic. That gives an expected five Mystics across the first wave. The reference timer ranges from five to eight minutes, with a 390-second mean. Quest Relay prices repeated clearing, and the guide names other eligible occupants when their known item yield is at least as good. A requirement to kill Mystics still counts Mystics. [Classic species roll and timer](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Objects/Creature.cpp#L57-L76)

Each estimated camp uses reachable physical spawn IDs, matching Forever map positions for each occupant, a common roll table and an agreeing imported timer for the primary occupant. Modeled occupancy and wait times can differ on the live server. Patrols, scripted or pooled placements, capped creature groups, conflicting timers and mixed roll tables retain separate evidence gaps. [Matched camps](../scripts/forever-creature-camps.csv) · [Matching procedure](../scripts/quest-creature-camps.py)

The wait estimate starts with a full camp. For a single-unit drop, the planner carries the number of items still needed from one wave to the next. It assumes independent rolls at the catalog rate. That rate and the number of creatures present can differ on a live server. For 10,986 creature/item pairs across 1,030 items, the patch-10 Classic VMaNGOS world (migration `20261127164610`) has exactly one direct loot row awarding one unit per success. Items present in reference loot tables are excluded from this set, because a separate roll could award an additional unit. [Single-unit records](../src/core/questUnitDrops.json) · [Reference extraction](../scripts/quest-loot-stack-sizes.py)

For a fractional yield with unknown stack size, even receiving the first item can require a respawn. For instance, an average of half an item per kill means the probability of receiving any item can be at most one half. The planner uses that probability as an optimistic estimate for the first drop, and budgets the remaining quantity from the measured mean. It applies the same approach to item-started quests and outdoor repeatable deliveries. When several different items can drop during the same kills, their joint drop rates are unknown and the planner credits overlapping progress.

Documented quest-triggered fights keep their own directions. Generic farming excludes mobs known to require a summon or an active world event. An older exported guide receives an in-place correction only when the quest, original coordinates and loot instructions match a known bad waypoint. Regenerating a guide compares all available camps against the character's current location, level, inventory and options.

The data build added 238 alternative farming waypoints and reduced the estimated number of reachable spawns at 1,128 older pins. At 100 of those pins the data no longer supports an ordinary spawn count. For example, the old Bloodsail Sea Dog pin had no independently attributable slots nearby. The southern camp at 30.65, 89.57 has five. The current catalog flags 138 summoned loot sources and 43 whose availability depends on a world event.

For *Ineptitude + Chemicals = Fun*, the Qiraji Officer has a reported 48% Minor Mana Potion drop rate in Darkshore. Its sole reference spawn requires the opening of Ahn'Qiraj. The same check found 38 outdoor creatures across 40 quest items, with 346 spawn records controlled by the Ahn'Qiraj war, invasions, the fishing tournament or Winter Veil. Four had already been flagged. The planner has no live event calendar and uses permanent alternatives, including the regular Southsea pirates in Tanaris for reputation. The six *Investigate the Scourge* quests also require the invasion for their hand-in. [Event spawn records](../scripts/forever-world-event-farms.csv) · [VMaNGOS event and pool behavior](https://github.com/vmangos/core/blob/development/src/game/GameEventMgr.cpp)

Sixteen loot containers require a quest action, encounter or timed event. For *Raene's Cleansing*, kill Rotting Slimes at Dor'danil Barrow Den and open the Rusty Chests they leave. The reference gives each kill a 75% chance to create a chest, which has a 13% chance to contain the Iron Pommel. For the mage containment quests, collect the two tools behind your trainer before trapping Rift Spawns at the Blue Recluse in Stormwind or Algernon's shop in Undercity. For *Arena Master*, the guide can use a trinket already in your bags. Winning the Gurubashi chest depends on the timed event and the other players in the arena. [Raene's Cleansing](https://www.wowhead.com/classic/quest=1027/raenes-cleansing) · [Reviewed object triggers](../scripts/reviewed_triggered_objects.py)

General Rajaxx has two reference spawns. The one in Silithus belongs to the opening event. Ring and cloak quests can still use his ordinary encounter inside the Ruins of Ahn'Qiraj.

Araj's phylactery requires defeating the lich in central Andorhal. Forging the Seal of Ascension requires weakening Emberstrife and controlling his breath with the orb from Vaelan's Gift. Both are level 61 elites. The planner's current outdoor group setting requires the group to reach the elite's level, which exceeds Forever's level cap. A character who already holds the quest reward can still deliver it. [Araj's Scarab](https://www.wowhead.com/forever/quest=5803/arajs-scarab) · [Seal of Ascension](https://www.wowhead.com/forever/quest=4743/seal-of-ascension)

The original quest text identifies the Forgotten Coast elementals and the northern Feralas yeti cave. The scripted encounter table records the VMaNGOS controllers used to distinguish quest-triggered creatures from permanent camps. [Fuel for the Zapping](https://www.wowhead.com/forever/quest=7721/fuel-for-the-zapping) · [Improved Quality](https://www.wowhead.com/forever/quest=7734/improved-quality) · [Reviewed encounter records](../scripts/forever-triggered-loot.csv)

An audit compared all 84,711 imported creature and object sources with the Classic loot tables. Six entries had mistaken a loot group's ID for an item with the same number. Three affected shipped items. The Ring of Forlorn Spirits is still a reward for *The Legend of Stalvan*, and Limb Cleaver is still a choice for *Hurley Blackbreath* and *Lost Thunderbrew Recipe*. Their listings for Baron Bloodbane and the Cache of the Firelord have been removed, as has the listing for a Seasoned Wolf Kabob in Floating Wreckage. The filter matches the original source and rate so a separate Forever observation remains available for review. [Reference-loot audit](../scripts/loot_reference_aliases.py)

The planner distinguishes 204 Pick Pocket rolls across seven quest items. For example, the Syndicate Thief's Classic tables have about an 80% chance of an emblem in its pocket and about a 0.08% chance on its corpse. A rogue can steal Foreman Silixiz's key while he is alive. The route credits no kill XP for either theft. It estimates an interaction per attempt and about ten minutes before the same living target can be picked again. The live Forever refill time and rates remain unmeasured. Characters carrying five unopened Heavy Junkboxes can use those for their recorded hand-in. [Pick Pocket spell](https://www.wowhead.com/forever/spell=921/pick-pocket) · [Foreman Silixiz quest](https://www.wowhead.com/forever/quest=2478/mission-possible-but-not-probable) · [Classic pocket refill observations](https://www.wowhead.com/classic/guide/pickpocketing-classic-wow) · [Forever junkbox hand-in](https://www.wowhead.com/forever/quest=98529/junkboxes-needed)

## Using a quest item at a location

Quest Relay also cross-checks items created by using a supplied tool at a specific location. All 29 matching objectives have a map pin within the casting radius of the corresponding Classic spell focus. This includes the orange crystal pool at 33.22, 65.67 in Desolace. Both factions fill the supplied vial in the caverns before crossing Maraudon's orange portal. A character carrying the filled vial goes straight to the vines. These checks verify the coordinates and cast radius. Access to a particular floor still depends on the available terrain and entrance data. [Vyletongue Corruption](https://www.wowhead.com/forever/quest=7029/vyletongue-corruption)

Both factions now collect the two Thorium Bars for *Fire Plume Forged* before taking the Skeleton Key Mold to the lava lake. For *Seeping Corruption*, the guide opens the box once and directs each numbered vial to its own pool. A character carrying a mix of empty and filled vials sees only the remaining casts. [Fire Plume Forged](https://www.wowhead.com/forever/quest=5801/fire-plume-forged) · [First tide pool vial](https://www.wowhead.com/forever/item=10687/empty-vial-labeled-1)

## Skinning quest materials

The audit identified 860 source links for ten materials across 29 quests where the matching Classic table requires Skinning. The planner checks the creature's level and the character's effective skill before selecting those sources. A character without sufficient skill can still use an eligible trade or auction source for unbound materials. [Worn Dragonscale](https://www.wowhead.com/forever/item=8165/worn-dragonscale) · [Core Leather](https://www.wowhead.com/forever/item=17012/core-leather)

## Reproduce the checks

```sh
npm run audit:loot -- --review-csv=docs/quest-loot-review.csv
npm run audit:loot -- --ids=600,4449
npm run audit:loot -- --specialist-farms
python scripts/quest-loot-stack-sizes.py PATH_TO_VMANGOS_SQLITE
python scripts/quest-creature-camps.py PATH_TO_VMANGOS_SQLITE PATH_TO_FOREVER_SQLITE
python scripts/loot_reference_aliases.py PATH_TO_FOREVER_SQLITE PATH_TO_VMANGOS_SQLITE
python scripts/reviewed_pickpockets.py PATH_TO_FOREVER_SQLITE PATH_TO_VMANGOS_SQLITE
python scripts/world_event_spawns.py PATH_TO_VMANGOS_SQLITE
python scripts/quest-skinning.py PATH_TO_FOREVER_SQLITE PATH_TO_VMANGOS_SQLITE --out VERIFIED_SKINS.csv
python scripts/audit-quest-focus.py PATH_TO_FOREVER_SQLITE PATH_TO_VMANGOS_SQLITE
npm run audit:routes -- --catalog
npm run audit:routes -- --all-levels
```

The focused loot replay starts the character directly on a scarce candidate, so the trip to a better camp costs time. It tests eligible factions, combat settings and levels, exports the route through the addon format and checks the resulting instructions. To check random drops independently, the audit counts the chance of still needing items after each camp wave. It bounds the remaining tail and compares the selected stop against alternatives with a verified quantity per drop. The broader route audits also exercise quests that have no outdoor loot objective.

The additional specialist replay tested 4,595 routes across 28 quests with an eligible rogue or trained skinner, including 2,180 Alliance and 2,415 Horde routes. Of those, 964 chose another source and 2,840 produced no separate outdoor step. Sixteen used a matched shared spawn camp. The replay found zero violations of the checked camp and timing bounds.
