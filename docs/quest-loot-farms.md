# Outdoor quest loot in Forever

## December 2 audit

Quest Relay screened all 4,769 shipped quests, including 3,565 item objectives and 202 item-started quests. Of these, 1,495 objectives or starters had an eligible outdoor creature source. For 919 vulnerable objectives or starters across 704 quests, the audit generated routes starting directly at a scarce source.

Across 58,690 route replays (30,180 Alliance and 28,510 Horde), 42,080 routes selected another mob or camp. The checks found zero instances of a missing measured respawn wait or of a demonstrably faster measured camp being overlooked. The remaining unrated object selected by these replays was a Peacebloom pickup.

For 91 quests, 286 combinations of faction, NPC and waypoint lacked a drop rate, local spawn count or timer. These rows can still represent real sources. Live Forever rates, temporary events and competition can change the best choice. [Remaining cases by quest and waypoint](quest-loot-review.csv)

## Why some waypoints changed

A recorded drop tells us that a creature can supply the item. Farming ten copies also depends on how many creatures a player can reach, whether they respawn on their own, how often the item drops and which other quest items the same kills can supply.

| Quest | What changed for the player |
| --- | --- |
| Venture Company Mining | Farm Venture Co. Strip Miners near Crystalvein Mine at 41.55, 43.48. The original guide picked the rare Verifonix for ten crystals. |
| Bonescythe Digs and Bone Fragments | Older Eastern Plaguelands guides that sent players to Lord Darkscythe for 30 fragments now use a Scourge Soldier camp at 14.28, 25.26. The planner can choose a different camp for a new route. |
| The Mark of Quality and Improved Quality | The Lurking Feral Scar can drop hides during the OOX-22/FE escort. Ordinary hide farms now use the resident yetis. |
| Caught! | From two old Hillsbrad pins, the Alliance test guide farms Boulderfist Enforcers in Arathi and the Horde guide farms Hillsbrad Miners. An event ambusher and an unsupported Silk Cloth link on an Alterac Granite node had both produced misleading directions. |
| Snickerfang Jowls and The Decisive Striker | A character carrying both Blasted Lands quests needs three Blasted Boar Lungs. The planner prices all three when comparing camps. |

The extract counts separately attributable spawn positions within a 175-yard walk each way, using the same terrain as the planner. Multiple sightings of a patrol can describe one creature. When the outdoor camp size is unknown, the planner budgets one available spawn. It uses a recorded respawn time when available. For missing timers it estimates five minutes for an ordinary mob or the reference catalog median for that rare rank.

Documented quest-triggered fights keep their own directions. Generic farming excludes mobs known to require a summon or an active world event. An older exported guide receives an in-place correction only when the quest, original coordinates and loot instructions match a known bad waypoint. Regenerating a guide compares all available camps against the character's current location, level, inventory and options.

The data build added 238 alternative farming waypoints and reduced the estimated number of reachable spawns at 1,128 older pins. At 100 of those pins the data no longer supports an ordinary spawn count. For example, the old Bloodsail Sea Dog pin had no independently attributable slots nearby. The southern camp at 30.65, 89.57 has five. The world database also identifies 106 summoned loot sources and nine whose availability depends on a world event.

The original quest text identifies the Forgotten Coast elementals and the northern Feralas yeti cave. The scripted encounter table records the VMaNGOS controllers used to distinguish quest-triggered creatures from permanent camps. [Fuel for the Zapping](https://www.wowhead.com/forever/quest=7721/fuel-for-the-zapping) · [Improved Quality](https://www.wowhead.com/forever/quest=7734/improved-quality) · [Reviewed encounter records](../scripts/forever-triggered-loot.csv)

## Reproduce the checks

```sh
npm run audit:loot -- --review-csv=docs/quest-loot-review.csv
npm run audit:loot -- --ids=600,4449
npm run audit:routes -- --catalog
npm run audit:routes -- --all-levels
```

The focused loot replay starts the character directly on a scarce candidate, so the trip to a better camp costs time. It tests eligible factions, combat settings and levels, exports the route through the addon format and checks the resulting instructions. The broader route audits also exercise quests that have no outdoor loot objective.
