# Regional quest loot and individual chest placements

The audit compared the 3,253 distinct item IDs used by quest objectives, starters, supplied parcels, disguises, tools, exchanges and repeatable turn-ins in the Forever catalog with patch 10 Classic loot records. Across nine loot table types, 707 direct rows applied a condition to one of those items. The audit follows nested condition expressions and reference tables. It also compares same-name chest and vein templates, since some zones use visually identical objects with different loot. [Classic condition definitions](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Conditions.h) · [Forever data sources](forever-data-audit.md)

| Quest or material | What the planner uses |
| --- | --- |
| Blood Shards of Agamaggan | Bristleback drops and the regional Copper and Tin Vein templates 3763 and 3764. Forever recordings include 24 shard-bearing mining windows on those two templates in the Barrens. The ordinary Tirisfal Tin Vein uses a different loot table. An older report mentions Skull Rock in Durotar, but gives no exact vein ID. A future independently observed source there can be added. [Blood Shard reports](https://www.wowhead.com/forever/item=5075/blood-shard) · [Forever recording methodology](https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/DATASETS.md) |
| Salve via Mining | Four beacon-qualified ore templates in Felwood can provide Tainted Vitriol. The miner needs the Cenarion Beacon and the skill for that particular vein. Twelve historical listings for ordinary or ooze-covered ore had different loot tables. [Salve via Mining](https://www.wowhead.com/forever/quest=4109/salve-via-mining) |
| Knowledge in the Deeps | Only the Pitted Iron Chest in Blackfathom Deeps passes the Lorgalis Manuscript source condition. The outdoor Document Chest shares Classic loot table 2774 with it. [Knowledge in the Deeps](https://www.wowhead.com/forever/quest=971/knowledge-in-the-deeps) |
| Grimtotem Spying | On Darkcloud Pinnacle, Secret Note 1 is at 31.79, 32.58, Note 2 at 33.76, 39.99, and Note 3 at 39.34, 41.53. Classic conditions 966–968 check each individual chest placement. Players independently recorded the three sites. [Grimtotem Spying field reports](https://www.wowhead.com/forever/quest=5064/grimtotem-spying#comments) |
| Gordunni Cobalt | The quest issues Orwin's Shovel. Use it at the blue glows at Gordunni Outpost, then loot the mounds. A character who still needs cobalt requires the shovel. A character carrying all twelve pieces can go straight to the hand-in. [Gordunni Cobalt](https://www.wowhead.com/forever/quest=2987/gordunni-cobalt) |

The input check also found five conditioned Frostsaber drops for Sacred Frostsaber Meat. All five require *Shy-Rotam* to be active. The guide collects the meat during that quest before taking it to the summoning stone. [Shy-Rotam](https://www.wowhead.com/forever/quest=5056/shy-rotam)

The remaining same-name comparisons include Jade, Mageweave, Agamand weapon racks and two Dire Maul books. They lack enough current item-and-object-specific evidence to assign a different location. The condition report also lists non-spatial checks such as active quests, auras and faction. Their presence alone does not establish the rules on Forever.

## Personal loot requirements

The guide checks the remaining quantity before asking the player to prepare for a farm. A stack the player already owns can pay for a hand-in. Where the item is tradeable, a route can also use an accessible auction house.

| Material | Requirement to loot it personally |
| --- | --- |
| Seven Winterspring E'ko | Carry the Cache of Mau'ari. Witch Doctor Mau'ari awards it for quest 975 and can replace a lost cache afterward. Each of the seven quest texts explicitly instructs the player to carry it. [Frostsaber E'ko](https://www.wowhead.com/forever/quest=4801/frostsaber-eko) |
| Three cauldron reagents | Carry a Vitreous Focuser. Alchemist Arbington at Chillwind Camp gives Alliance players one after quest 5237. Apothecary Dithers at the Bulwark does the same for Horde players after quest 5238. The loot condition applies to the reagent. The other hand-in supplies come from their normal sources. [Vitreous Focuser and replacement reports](https://www.wowhead.com/forever/item=13370/vitreous-focuser) |
| Silithid Carapace Fragments | Accepting *The Path of the Righteous* provides the Agent of Nozdormu badge. Another player can grant a badge with a Proxy of Nozdormu. A proxy held for someone else does not grant personal loot. The fragments themselves can be traded. [Agent of Nozdormu](https://www.wowhead.com/forever/item=20402/agent-of-nozdormu) · [Proxy of Nozdormu](https://www.wowhead.com/forever/item=20403/proxy-of-nozdormu) |
| Minion's, Invader's and Corruptor's Scourgestones | Equip an Argent Dawn Commission, Seal of the Dawn, Rune of the Dawn, or either Mark of the Champion. These five trinkets apply spells accepted by the Classic commission-aura check. The addon exports worn trinkets separately from carried items. With a commission quest complete, the quartermasters at Chillwind Camp, the Bulwark and Light's Hope Chapel can replace the base trinket. Existing stacks can be turned in repeatedly without the trinket. [Dispelling Evil](https://www.wowhead.com/forever/quest=8414/dispelling-evil) · [Replacement reports](https://www.wowhead.com/forever/item=12846/argent-dawn-commission) · [Classic aura check](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Conditions.cpp#L221) |

For the cache and focuser, Classic replacement gossip also checks the bank. If the tool is banked, retrieve the existing copy. Quest Relay's character sync covers carried items and worn trinkets.

To print the condition inventory and same-name source comparisons from two offline snapshots, run the following command from the repository.

```sh
python scripts/audit-local-loot.py PATH_TO_FOREVER_SQLITE PATH_TO_VMANGOS_SQLITE
```
