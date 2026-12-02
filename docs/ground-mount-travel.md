# Ground mount travel

The addon first records a usable mount on dry outdoor ground. It stores the character GUID, client build, journal mount ID and spell ID. During an inn or instance export, it can report a previously seen mount for later outdoor travel if the same journal entry is still collected, visible to that character, and usable when the client ignores the indoor restriction. If the client still refuses, that export uses walking pace. Swimming, flying and taxi snapshots also use walking pace. The planner checks the client build against its terrain index and prices only eligible outdoor stretches. [Forever mount journal API](https://github.com/Gethe/wow-ui-source/blob/d9c22e32cb240afb82bb2ecefbb78ef935333f59/Interface/AddOns/Blizzard_APIDocumentationGenerated/MountJournalDocumentation.lua)

The shipped Forever 1.60.1.71139 index recognizes 121 spells with a single unrestricted ground capability and a three-second cast. For example, Brown Kodo (18990) uses mount type 463, capability 547 and speed aura 86457 (+60%). Great Brown Kodo (23249) uses type 464, capability 548 and aura 86458 (+100%). Map-restricted and conditional capabilities require additional evidence. [Brown Kodo spell](https://www.wowhead.com/forever/spell=18990/brown-kodo) · [Great Brown Kodo spell](https://www.wowhead.com/forever/spell=23249/great-brown-kodo)

Ride times cover dry terrain that allows ground mounts on map 0 or 1. The extractor rejects forced-indoor or dungeon areas, every chunk with liquid, and every placed world-model footprint with a one-cell margin. The walking graph must also identify a traversable, dry ground floor. Direct ground paths and indexed trips qualify. The index covers flight-station approaches, travel between a quest's pickup, objective sites and hand-in, and travel from a prerequisite hand-in to the next pickup. It includes trips across zone boundaries on the same continent. Each direction follows its own legal floor path. A winding route to an unindexed location retains its walking estimate. On an indexed route the planner credits the longest continuous eligible stretch and allows three seconds to mount and 1.5 seconds to dismount or interact. Flights, boats, lifts and instance travel keep their own timings. [Area flags](https://github.com/TrinityCore/TrinityCore/blob/master/src/server/game/DataStores/DBCEnums.h) · [Classic outdoor checks](https://github.com/vmangos/core/blob/development/src/game/Maps/GridMap.cpp)

## Rebuild the travel index

Use a local Forever install, an ANSI CascLib shared library and the same build's client tables and hotfix cache. The build tools store only permission bits, mount speed bonuses and numbers of eligible yards. The map models, client DB2s and raw tables stay on the build machine. [CascLib](https://github.com/ladislav-zezula/CascLib/tree/6b889ec8f421cbc9baccec296c582362ab917887) · [WoWDBDefs schemas](https://github.com/wowdev/WoWDBDefs) · [Forge gamedata commands](https://github.com/fitzforge/polestar/blob/b35471cc807a807a1104d5a96c121d8eb175361b/rust/crates/forge/src/cli/gamedata.rs)

The following PowerShell commands use Forge with a WoWDBDefs checkout. Set `$game`, `$defs` and `$cascLibrary` to your local paths and create `work.local` first.

```powershell
$tables = 'AreaTable','Mount','MountCapability','MountTypeXCapability','SpellEffect','SpellMisc','SpellCastTimes'
foreach ($table in $tables) {
  forge gamedata export --wow $game --product wowf --defs $defs --table $table --out "work.local/$table.csv"
  forge gamedata hotfix --wow $game --product wowf --defs $defs --table $table --status all --out "work.local/$table-hotfixes.csv"
}
python scripts/mount-terrain.py --game $game --casclib $cascLibrary --tables work.local --output scripts/forever-ground-mount-cells.bin
node scripts/mount-stations.mjs scripts/forever-ground-mount-cells.bin public/data/forever
```

The normal data extraction rebuilds the travel index from the checked-in permission cells, walking graph and quest locations. Run the station command again after changing path reconstruction. Workers compare the index’s SHA-256 walking-graph fingerprint before using any precomputed floor IDs.

## Class travel observed by the addon

On Forever build 71139, the addon can record a trained outdoor movement spell and the mana available for it. The player must be alive, on dry outdoor ground, out of combat, off a mount and outside vehicles. An active effect needs a permanent helpful aura cast by that player and a running speed consistent with the spell. For an inactive effect the client must report a ready cooldown, a usable spell, and enough mana for its current cost. A discounted cast uses the cost and cast time reported for that character. An active toggle proves only the current effect. Older profiles carry no class travel observation. [Forever spell API](https://github.com/Gethe/wow-ui-source/blob/d9c22e32cb240afb82bb2ecefbb78ef935333f59/Interface/AddOns/Blizzard_APIDocumentationGenerated/SpellDocumentation.lua) · [Player aura API](https://github.com/Gethe/wow-ui-source/blob/d9c22e32cb240afb82bb2ecefbb78ef935333f59/Interface/AddOns/Blizzard_APIDocumentationGenerated/UnitAuraDocumentation.lua)

| Spell | Outdoor run speed bonus | Base mana cost | Base cast |
| --- | ---: | ---: | ---: |
| Travel Form (783) | 40% | 20% of base mana | Instant |
| Ghost Wolf (2645) | 40% | 100 mana | 3 seconds |
| Aspect of the Cheetah (5118) | 30% | 40 mana | Instant |

In the installed build, all three spells have indefinite duration (SpellDuration 21), zero mana upkeep and a 1.5-second global cooldown (start recovery category 133). A global cooldown limits the next action and overlaps an existing cast. SpellPower entries 169455, 171027 and 173225 give the base mana costs. SpellEffect gives Ghost Wolf and Cheetah their movement bonuses. Druid Travel Form selects shapeshift form 3, whose Travel Form passive (5419) supplies the speed effect. Cheetah can trigger Dazed (15571) on damage for four seconds, so a combat or slowed snapshot cannot establish its normal travel speed. [Travel Form](https://www.wowhead.com/forever/spell=783/travel-form) · [Ghost Wolf](https://www.wowhead.com/forever/spell=2645/ghost-wolf) · [Aspect of the Cheetah](https://www.wowhead.com/forever/spell=5118/aspect-of-the-cheetah)

The planner compares walking, riding, and the confirmed spell on the first trip from the recorded outdoor position. A fresh cast pays the player's cast time. An active form can continue immediately. Only the continuous dry stretch from departure gets the speed bonus. The first interaction, including boarding a flight, uses up the observation. The step details identify the spell when it saves time.

To inspect these records locally, use the export and hotfix commands above for SpellPower, SpellCooldowns, SpellCategories, SpellDuration, SpellShapeshiftForm, SpellLevels, SpellEffect, SpellMisc and SpellCastTimes. Apply hotfix rows by increasing PushID before reading the spell entries.
