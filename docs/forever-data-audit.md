# Forever route data audit

November 30, 2026

The [full-catalog route audit](quest-route-validity.md) contains the latest per-quest results, including withheld hand-ins and checks on generated step order.

The [Wowhead follow-up](wowhead-findings.md) checks the uncertain quest requirements, item sources and map locations identified below.

The [December quest-loot audit](quest-loot-farms.md) revisits outdoor farming locations, including the earlier Silk Cloth finding.

The northern Brinescale camp was recorded as a source for both Brinescale Tridents and Akiris Reed. That let the planner combine two objectives that belong at different ends of Stranglethorn Vale. A regenerated guide sends the player to Brinescale Skirmishers at **23.07, 26.12** for tridents and Naga Explorers at **26.20, 62.42** for reeds. A route test also starts with ten tridents in the bags and checks that only the southern collection survives export to the addon.

## Initial catalog check

| Catalog | Audit coverage |
| --- | --- |
| Quests | 5,123 upstream records after filtering hidden and removed quests. The guide includes 4,721, with 4,621 structured objectives, including 3,380 item objectives. |
| Items and sources | 4,488 items and all 44,600 exported source links. NPC, vendor, object, container and quest-reward links were compared with the upstream table. |
| World and travel | 7,371 NPCs, 1,011 world objects, 57 bind contacts, 95 flight points, 306 directed taxi links and 28 boat or other transport links. All taxi and transport endpoints resolve. |
| Maps and dungeons | 60 map catalog entries, 133 shipped map textures, 1,796 terrain tiles and 35 dungeon catalog records. Every dungeon quest and dungeon contact reference resolves. |
| Characters and reputation | 56 playable race/class combinations, 4,200 client starting-standing entries, 51 selectable factions, 310 reputation mobs and 68 modeled reputation turn-ins. |

The comparison used the Forever catalog in [Factoruide](https://github.com/brouznouf/factoruide/tree/1a08abf935e9f61575d2d76381d1186551b203ea) and solo corpse-loot observations from 17 recorded Forever builds. A recorded drop establishes that the mob dropped the item under those conditions. A drop rate requires additional evidence, and a reputation ceiling requires observations at the relevant standing. [EG Link collection methodology](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/DATASETS.md)

## Corrections that affect a guide

- **Item sources.** Removing the twelve-source limit and incorporating verified additions brought the export from 8,876 to 44,600 item-source links. The observed-loot supplement corroborates 106 item–NPC links for 62 quest items, including 27 links missing upstream. Quest-specific observations apply to the witnessed quest. An eligible vendor, documented drop or dedicated quest object takes priority over an unconfirmed NPC pin.
- **Coordinates and eligibility.** A representative spawn uses an actual source coordinate in the appropriate map frame. The planner checks the character's ability to fight a source and respects excluded zones. For *Caught!*, a later check found that Kurzen's Agent spawns during an event. The planner now looks for an accessible cloth farm. All ten Warlock *Binding* quests use the appropriate summoning circle.
- **Quest contacts and work.** Removed the general fallback that supplied the pickup NPC for a missing turn-in. Recovered seven omitted quests, including *Arcane Refreshment*, and 13 exploration objectives. Recovered 52 explicit material or kill objectives across 36 quests. Both factions' Druid aquatic-form chains now visit their own lockboxes before the shrine. Outdoor work without a supported destination no longer gets placed at the center of the zone. A confirmed completed quest in the player's log can still be delivered to a known recipient.
- **Procurement.** Inventory containers no longer borrow map coordinates from unrelated world objects sharing their numeric IDs. Restored 14 object names and locations for five containers. Checking the binding text for 197 quest items whose names matched spells identified 26 restrictions that rule out an auction purchase, including Crystal Restore and the Top Piece of Lord Valthalak's Amulet. Frost Oil remains a valid auction purchase.
- **Character and world data.** Race/class choices and starting standings use the client's records, including both Skyborne factions. Four inn assistants were removed from the bind list. The source distinguishes a dungeon entrance from an exact indoor contact when only the entrance can be mapped.
- **Reputation deliveries.** A repeatable hand-in such as *Additional Runecloth* used to credit reputation as soon as a material source existed. The guide now directs the player to acquire the missing quantity and includes acquisition and travel time. Materials already in the bags count toward the delivery.

## Findings before the follow-up checks

The counts below describe the original scan. Categories can overlap. The regenerated [findings CSV](forever-data-findings.csv) lists the current records by game ID.

| Finding | How to interpret it |
| --- | --- |
| 129 item objectives across 112 quests have only unconfirmed mapped NPC sources | These are the highest-priority loot checks for another Akiris-type error. A vendor, dedicated object or other route can still exist. Another 255 objectives have both supported and unconfirmed NPC pins. |
| 249 unresolved requirement labels across 173 quests | The record describes work such as rescuing captives but lacks a trustworthy target ID, action or standing threshold. The planner withholds projected completion until the imported quest log confirms it. |
| 838 objectives across 665 quests have no direct mapped source in the export | This includes 270 craftable-item objectives, 162 with an item also awarded by a quest, and 224 instance objectives. Those categories overlap. A bag item, recipe, quest giver or instance can supply some of them. |
| 302 quests lack a mapped pickup and 229 lack a mapped turn-in | Some start from a held item, some contacts are inside instances, and some locations remain unknown. |
| 402 upstream quests fall outside the guide catalog | This includes 127 battleground-area records. Across the 402, the upstream database marks 137 incomplete. The CSV includes every ID. Ten shipped quests also have a total of 34 prerequisite links outside the guide catalog. A player may have completed one of these in game. |
| 296 quests have a repeat flag and positive reputation outside the modeled turn-in list | The flag alone does not establish indefinite repeats, reset cadence, material availability or a maximum standing. The simulator therefore cannot promise Exalted from these records. |
| One unresolved source entity | Flintfire's Shipment lists an unmapped object, ID 7983211. A separately identified, mapped shipment object, ID 672508, is available. |
| One deliberately omitted upstream item link | Akiris Reed from Brinescale Skirmisher was the contradictory link that caused the original wrong waypoint. Every other upstream item-source link for the exported items is present. |

## Reproduce the checks

Run from the project root. The first command checks a shipped dataset on its own. The second also compares raw quest and item records and writes the per-ID findings.

```sh
python scripts/audit-data.py
python scripts/audit-data.py --database PATH_TO_FOREVER_SQLITE --csv findings.csv
```

The [source notes](../NOTICE.md) identify the external observations and how to regenerate them. The [planner tests](../src/core) exercise actual guide generation, including faction, inventory, dungeon and excluded-zone cases that basic reference checking cannot catch.

The audited `forever.sqlite` has SHA-256 `64b05f5c05046ca404a4b81a3585a29fffbea674fdc7168a6d93c8c768ed2d14`.

### Generated route coverage

The [quest coverage table](quest-route-coverage.csv) records each quest ID on each eligible faction. Its assessment states the earliest tested condition that produced a hand-in. The remaining columns show outcomes for individual probes. A blank cell means that probe does not apply. Candidate checks record why the planner withheld work in a particular snapshot.

```sh
npm run audit:routes -- --catalog --csv=docs/quest-route-coverage.csv
npm run audit:routes -- --all-levels
```

The catalog run keeps real contacts, materials, terrain and instance assignments while isolating the quest and its helpers. It exercises fresh, stocked, carried and client-confirmed quests, as applicable, along with blocked offers, closed choices, full logs, faction and class restrictions, and zone exclusions. The second command generates multi-quest routes across every supported race/class combination and sampled level band. Both replay the resulting steps in order and check the objectives exported to the addon. Realm events, random drops and current NPC availability still depend on the live game.
