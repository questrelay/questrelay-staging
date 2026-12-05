# Forever trainer and profession evidence

Quest Relay covers all nine playable classes and the twelve professions observed in the Forever skill-cap records. Apprentice, Journeyman, Expert and Artisan raise the skill cap to 75, 150, 225 and 300. The character's base skill and current cap determine the next lesson. A profession bonus can help gather a resource but does not itself advance a profession target. [Forever skill-cap observations](https://github.com/JIVESCORP/eg-link-output-wowf/blob/0b2a341c4e28f2a8a1e1bced558f52327f9ed82c/data/wowf/1.60.1.71139/game_rules.json)

## Class visits

The catalog matches a trainer's named services with the same spell and class in Factoruide's Forever class-spell table. Quest Relay uses the spell's acquisition level because an offer the captured character already qualifies for can report zero. A named lesson requires a recorded offer at that NPC. Faction, class-trainer title and a position on the trainer's own outdoor map are required for every stop. For Alliance rogues, paladins and warriors, those records identify where to review the trainer window, although the capture set has no individual lesson list for their instructors. [Native trainer menus](https://github.com/JIVESCORP/eg-link-output-wowf/blob/0b2a341c4e28f2a8a1e1bced558f52327f9ed82c/data/wowf/1.60.1.71139/trainers.json)

A synced profile supplies observed class spells and recipes for learned professions. When an instructor only teaches starter ranks, other recorded lessons can still be scheduled at a later stop. A hostile standing or an at-war flag can rule out a trainer or book vendor. A skill book already in the character’s bags can be read directly.

## Profession practice

A crafting action gives the recipe name, the quantities for **one craft**, and the required tools or station recorded by the client. SkillLineAbility supplies the yellow and grey thresholds. The trainer's skill requirement or the recipe item's skill gate can be higher than the base skill printed on the spell. The catalog retains up to three alternatives per faction at each skill, preferring orange recipes, then starter and trainer recipes, then fewer materials. A named recipe manual is something to acquire or already own. For manuals found in a recorded vendor inventory or stock relation, the guide can direct the player to the seller to check availability. Unobserved manual sources require player confirmation. Specialization, racial, class and reputation restrictions on recipe items exclude them from the general practice options. [Skill and difficulty](https://wago.tools/db2/SkillLineAbility?build=1.60.1.71139) ﾂｷ [Ingredients](https://wago.tools/db2/SpellReagents?build=1.60.1.71139) ﾂｷ [Tools](https://wago.tools/db2/SpellTotems?build=1.60.1.71139) ﾂｷ [Recipe item effects](https://wago.tools/db2/ItemEffect?build=1.60.1.71139)

For example, the Forever First Aid recipe for Minor Healing Potion uses one Empty Vial, one Mild Spices and one Peacebloom. The Triage doctors teach Heavy Mageweave Bandage at skill 240, Runecloth Bandage at 260 and Heavy Runecloth Bandage at 290. Their follow-up lessons come through conversation. [First Aid route and doctor lessons](https://www.wow-professions.com/forever/first-aid-leveling-guide)

Herb and ore stops use actual spawns of the named resource and the project's reviewed gathering thresholds. Skinning stops combine documented skin loot with ordinary creatures' level ranges and outdoor spawns. The recommended skill interval can end before the resource turns grey. A skinning stop uses the highest creature level at that camp to determine the skill needed. Fishing can continue in accessible low-skill water as the player's skill rises. The bank pins identify Crystal Lake, Stonebull Lake, the Stormwind canals and Thunder Bluff's pond. Spawn availability, player level and combat can affect which stop is practical. [Reviewed gathering resources](../scripts/forever-gathering-nodes.csv) ﾂｷ [Skin loot sources](../scripts/forever-skinning.csv) ﾂｷ [Mithril Deposit difficulty](https://azeroth.wiki/forever/map/winterspring/mithril-deposit) ﾂｷ [Fishing waters and ranks](https://www.warcrafttavern.com/forever/guides/fishing-leveling)

## Rank exceptions

| Profession | Expert | Artisan |
| --- | --- | --- |
| Cooking | Read the Expert Cookbook from Shandrina or Wulan. | Complete *Clamlette Surprise* for Dirge Quikcleave. |
| First Aid | Read *Expert First Aid - Under Wraps* from Deneb Walker or Balai Lok'Wein. | Complete *Triage* with Doctor Gregory Victor for the Horde or Doctor Gustaf VanHowzen for the Alliance. |
| Fishing | Read *Expert Fishing - The Bass and You* from Old Man Heming. | Complete *Nat Pagle, Angler Extreme*. |
| Enchanting | Kitta Firewind and Hgarth teach Expert. | Visit Annora inside Uldaman after clearing her chamber. The guide describes this instance stop without assigning an outdoor trainer pin. |

The recipes' books require 125 skill. The fishing book also requires level 20. The three Artisan quests require level 35 and 225 base skill. Kitta Firewind and Hgarth both offer Enchant Bracer - Intellect at skill 210. Captures identify Wulan, Balai Lok'Wein and Old Man Heming as vendors for their respective books. The Alliance vendors and the missing trainer ranks have been cross-checked against Forever guides. [Captured vendor inventories](https://github.com/JIVESCORP/eg-link-output-wowf/tree/0b2a341c4e28f2a8a1e1bced558f52327f9ed82c/data/wowf) ﾂｷ [Secondary professions](https://hearthproof.com/professions/secondary/) ﾂｷ [Enchanting trainers](https://www.wow-professions.com/forever/enchanting-trainers) ﾂｷ [Tailoring trainers](https://www.wow-professions.com/forever/tailoring-trainers) ﾂｷ [Engineering trainers](https://www.warcrafttavern.com/forever/guides/profession-trainers)

## What can interrupt a route

A level-60 character starting Blacksmithing without plans may need an independently obtained plan from about skill 260. The catalog can identify the required item, its ingredients and its skill band. Several plans have no verified vendor. The route can also stop when a rank trainer is inside a dungeon, on a floor disconnected in the terrain graph or in an excluded zone. Enchanting is especially affected by the upper-floor trainers and the Artisan visit inside Uldaman.

## Regeneration

Run `python scripts/forever-training.py --database <path-to-forever.sqlite>` from the repository root. Set `--cache` to reuse a directory of input files. The script downloads the Forever client tables for build 1.60.1.71139 and nine builds of Efficient Games trainer and vendor captures from build 70790 to 71139. A populated cache supports offline regeneration. The shipped application reads the committed catalog offline. The reference Factoruide database SHA-256 is `64b05f5c05046ca404a4b81a3585a29fffbea674fdc7168a6d93c8c768ed2d14`.

The native cap and trainer observations are from Efficient Games and are licensed under CC BY 4.0. Quest Relay selects services, links spell IDs to ranks and coordinates, and combines those results with the Forever client records. The source data and maps retain their original attributions. [Efficient Games recordings](https://github.com/JIVESCORP/eg-link-output-wowf/tree/0b2a341c4e28f2a8a1e1bced558f52327f9ed82c) ﾂｷ [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ﾂｷ [Project data credits](../NOTICE.md)
