# Notice and attribution

Wayfarer is an independent project. Its application code is original and
released under the MIT license (see `LICENSE`).

## Quest data and maps

The Forever quest database, zone metadata, NPC/object/item records, dungeon
records, reputation catalogs and map images under `public/data/forever/` are
derived from the [Factoruide](https://github.com/brouznouf/factoruide) project's
Forever data (`data/forever.sqlite`, `data/maps/forever/` and
`data/reputation/`).

Factoruide distributes its database compilation under **GPL-3.0**. Individual
contributions retain their original terms. The bundled license and upstream
notice describe the sources, including VMaNGOS, pfQuest, Questie and Blizzard.
[Bundled data license](public/data/forever/LICENSE) · [Upstream source credits and terms](https://github.com/brouznouf/factoruide/blob/main/NOTICE.md)

The data is transformed by `scripts/extract-data.py` into compact JSON. The
transformation is part of this repository; the source project and its authors
are credited here.

## Factoruide

Factoruide is a separate project by Joël Wurtz and contributors:
<https://github.com/brouznouf/factoruide>. Wayfarer does not include
Factoruide's Rust planner, its Tauri app or its Lua addon. It only reuses the
game data described above, with a new planner and a new companion addon written
from scratch.

## World of Warcraft

World of Warcraft, Warcraft and Blizzard Entertainment are trademarks or
registered trademarks of Blizzard Entertainment, Inc. in the U.S. and/or other
countries. This project is not affiliated with or endorsed by Blizzard
Entertainment. Map artwork originates from the game data and is used here for
the planner's route display.
