# Quest items and available bag space

The planner uses the addon's count of empty ordinary slots, the quantities already carried and any extra slots occupied by split stacks. It checks the whole vendor lot against the space available before a hand-in. A turn-in that empties a carried ordinary stack can make room for a later purchase. Earlier profiles without a capacity measurement keep their previous planning behavior.

The Alliance and Horde “Sign Me Up!” applications must stay in the bags while the character receives the Massive Pile of Forms. The Dreadsteed ritual needs a slot for each missing personal tool, plus Mor'zul's Instructions on a new pickup. With 17 Enriched Manna Biscuits in a single stack and full bags, the paladin can buy the remaining three individually at auction. Two partly filled biscuit stacks can accommodate the quartermaster’s full lot of five.

Ordinary quest boxes occupy their slot while the player takes their loot. A new *Seeping Corruption* pickup needs space for the box and four distinct vials. A character who already carries some of the needed vials can take just the missing ones. *The Warsong Reports* also checks space for each signed reply before the courier takes the unsigned report. These checks use the Forever catalog's verified item sources and stack sizes and the Classic server's order of operations. The Forever server's inventory code is unpublished. [Loot storage](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Handlers/LootHandler.cpp#L191) · [Container removal](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Handlers/LootHandler.cpp#L559) · [Quest reward capacity](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Objects/Player.cpp#L12765)

Capital cloth donations use the space available at that point in the guide. Turning in 60 Mageweave frees three ordinary slots for the next trip. Seven Runecloth split between two ordinary stacks leave room for another 33, enough for two repeat donations in one visit.

## Evidence and limits

The Forever build 71139 ItemSparse table and its hotfix cache identify ordinary items with a positive stack limit and zero bag-family mask. The addon counts items in carried containers and counts only empty backpack or ordinary bag slots as general capacity. It can recognize multiple open stacks of the same item. The planner leaves specialty-compatible items and unknown records unrestricted by the ordinary-slot count. Bank contents and voluntary sales or discards have no assumed capacity value.

The Classic reference server checks the supplied item before admitting a quest, including when an item starts the offer. An already carried copy satisfies a single-item handout. [Quest handler](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Handlers/QuestHandler.cpp#L169) · [Quest inventory check](https://github.com/vmangos/core/blob/78b4ad2697fa1f7d769c15482f5ec7fff468652d/src/game/Objects/Player.cpp#L13677)

With the matching game installation and WoWDBDefs definitions, regenerate the numeric catalog using the same Forge release as the ground travel data. [Client extraction tools](ground-mount-travel.md)

```powershell
forge gamedata export --wow $game --product wowf --defs $defs --table ItemSparse --out work.local/ItemSparse.csv
forge gamedata hotfix --wow $game --product wowf --defs $defs --table ItemSparse --status all --out work.local/ItemSparse-hotfixes.csv
python scripts/forever_bag_stacks.py work.local public/data/forever
python scripts/extract-data.py --source $worldData --out public/data/forever
```
