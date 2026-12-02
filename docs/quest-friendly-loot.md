# Friendly NPCs and quest-material farms

The loot audit checked 2,508 items used by quests, their starters or their component requirements. The Forever input listed 5,023 distinct creature IDs for these items. It found 34 historical drop listings for 22 friendly service NPCs with no corresponding corpse, skinning or pickpocket loot table in the Classic reference. These listings had only Questie drop evidence. The extractor checks the item, source, reported chance and provenance before withholding them. An independent Forever report can restore an item source. [Reviewed rows and faction masks](../scripts/forever-friendly-loot.json)

For example, Samuel Hawke is the League of Arathor supply officer. The historical listing assigned him a 100% Light Leather drop. Replaying *Gathering Leather* at his position with eleven of twelve leathers reproduced the bad instruction. The corrected guide sends a skinner to a beast with a verified skinning table. The same check caught Liferoot attributed to flight masters and Rugged Leather attributed to Duke Hydraxis. [Samuel Hawke](https://www.wowhead.com/forever/npc=15127/samuel-hawke)

The audit also identified 47 creature entries whose ordinary camp is friendly to particular playable races. Stanley in Hillsbrad is friendly to both factions. Turning in *Elixir of Pain* makes the quest script despawn Stanley and summon Enraged Stanley under a different creature ID. At Dun Garok, the mountaineers can supply Silk Cloth to Horde characters. An Alliance guide chooses another camp. [Stanley](https://www.wowhead.com/forever/npc=2274/stanley) · [Enraged Stanley](https://www.wowhead.com/forever/npc=2275/enraged-stanley)

The checks read the Forever client faction templates and racial reputation flags. For factions with reputation, an explicit At War state or Hated standing can override a forced-peace restriction. For fixed reactions, the audit compares enemy and friend lists and masks in both directions. It leaves contested guards, battleground and event spawns, known quest encounters, and creatures with independent Forever observations available for separate evaluation. An ordinary neutral animal such as a Young Goretusk remains a valid target. [Classic attack-target rules](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Objects/Object.cpp#L3745) · [Classic At War handling](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/ReputationMgr.cpp#L328)

Run the following command against the two local database snapshots to regenerate the reviewed rows. Changes to Forever's server-side scripts or loot tables can require new observations.

```sh
python scripts/friendly_loot.py PATH_TO_FOREVER_SQLITE PATH_TO_VMANGOS_SQLITE
```
