# Wayfarer

A simpler, visual World of Warcraft leveling planner for **WoW Forever**.

Wayfarer turns the Forever quest world into a personal route: a character,
the content you choose, a map, a list of concrete steps and a dashboard that
shows how far you have come. A companion addon brings the same route into the
game.

This is an independent project. It reuses Factoruide's **quest data only** under
GPL-3.0; the app, planner and addon are new. See [NOTICE.md](NOTICE.md).

![Setup](docs/setup.png)

## What is in this first version

- **A short setup wizard** — game folder (desktop), addon, character, done.
- **A visual dashboard** — level and XP, guide progress, current step, next
  steps, route map, XP mix and level curve.
- **Guide generation** — character, professions, preferred/excluded zones,
  specific dungeons and reputation goals. It builds a greedy route first, then
  keeps trying variations and keeps the best one; **Save guide** takes what
  is on screen at any point.
- **A guide you can read** — every accept, kill, collect, use, turn-in, travel
  and dungeon step, grouped by zone, searchable and filterable.
- **Flight paths, boats and zeppelins** — the route compares walking with
  faction-accessible flight and transport connections. A trip can include a
  flight to Ratchet, a boat to Booty Bay and a walk to the quest giver.
- **Hearthstone** — the planner can bind during an earlier visit and hearth back
  when the return trip saves time, including the inn detour, cast, cooldown
  and walk to the destination.
- **Reputation goals**: pick factions and a target (Friendly, Honored, Revered
  or Exalted). Only factions your race can actually gain reputation with are
  offered, so a Horde character never sees Stormwind or Ironforge. Quests
  awarding them are favoured during leveling. At the selected level, the planner
  schedules remaining quests and repeatable turn-ins before grinding. It moves a
  grind earlier when waiting would lose points that later sources cannot recover.
- **Progress tracking** — mark steps done, jump to a step, reset, and sync your
  real level/quests from the addon.
- **Guide library** — set an active guide, clone, export/import `.wayfarer.json`,
  and keep every version you generate.
- **In-game addon** — current step, next steps, progress bar, compass,
  world-map pins, automatic quest progress, profile export, `/way` commands.
- **Local-first storage** — guides, progress and settings stay on your machine.
  Backup and restore as one JSON file.
- **Desktop + web** — one React app; Tauri adds the WoW folder, addon install and
  automatic profile sync. The browser build works without either.

![Dashboard](docs/dashboard.png)

![Preferences](docs/preferences.png)

![Guide](docs/guide.png)

![Addon](docs/addon.png)

## Quick start

### Browser build

Requirements: Node.js 22+.

```sh
npm install
npm run dev
```

Open the printed URL. The Forever data is already in `public/data/forever/`.
To build the static site:

```sh
npm run build
# serve dist/ with any static file server
npm run preview
```

The browser cannot read your WoW folder. Import a character profile by pasting
the text from `/way profile`, and download the addon zip from the Addon page.

### Desktop app

Download the Windows x64 installer from [Wayfarer releases](https://github.com/questrelay/questrelay.github.io/releases/latest). The desktop app can install the companion addon for you.

To build the desktop app from source, you'll need Node.js 22+, Rust 1.82+, and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS
(Windows: WebView2 and MSVC build tools).

```sh
npm install
npm run desktop:dev      # development with hot reload
npm run desktop:build    # release installers in src-tauri/target/release/bundle
```

On Windows the desktop app can find a World of Warcraft install containing
`_forever_` or `_classic_beta_`, install the addon into
`<client>/Interface/AddOns`, and read your profile from
`WTF/Account/.../SavedVariables/Wayfarer_Guide.lua`.

## Using the addon

### Desktop (automatic)

1. Settings → choose the World of Warcraft folder.
2. **Install / update addon**.
3. **Write guides to game** (also happens automatically when the active guide
   or progress changes).
4. Restart the game once if it was already running.
5. In game: `/way`.

### Browser

1. Addon page → **Download addon files** (a zip with
   `Wayfarer_Guide` and `Wayfarer_Data`).
2. Extract both folders into `Interface/AddOns`.
3. Addon page → **Download guide data** and replace
   `Wayfarer_Data/Guides.lua`; or create a guide and use
   **Copy addon string**, then `/way import` in game.

For an existing installation, update just the `Wayfarer_Guide` folder to keep
your exported guide data. In the desktop app, **Install / update addon** does this for you.

The tracker fits the current step and shows its live objective count. Open
**Details** to see other objectives, rewards, and upcoming steps. The compass
shows distance in yards, and the gold outer ring marks your current world-map pin.

### Addon says “incompatible”

1. Check the folder layout — the TOC must sit directly in the addon folder:

   ```text
   Interface\AddOns\Wayfarer_Guide\Wayfarer_Guide.toc
   Interface\AddOns\Wayfarer_Data\Wayfarer_Data.toc
   ```

   If you see `Interface\AddOns\Wayfarer_Addon\Wayfarer_Guide\...`, move the two folders up one level.

2. The shipped TOCs support interface versions `11508`, `11509`, `16001`,
   `20505` and `20506`. If your client uses another number, the addon list
   tooltip shows it. Replace the first line of both TOCs with that number, or
   enable **Load out of date AddOns** in the addon list.

3. Restart the game, not just `/reload`: the client reads addon folders at
   startup.

### Commands

| Command | What it does |
| --- | --- |
| `/way` | Show or hide the guide window |
| `/way next` / `/way prev` | Move between steps |
| `/way done` | Mark the current step done |
| `/way min` | Minimal window |
| `/way list` | List guides |
| `/way use <name>` | Follow a guide |
| `/way import` | Paste a guide string |
| `/way export` | Open a window with the active guide string, selected for copy |
| `/way profile` | Open a window with your profile JSON, selected for copy |
| `/way export chat` / `/way profile chat` | Print the same text to chat instead |

The export windows open with the text already selected. Click **Select all** if
needed, then press **Ctrl+C** to copy it. WoW blocks addons from writing to the
clipboard directly, so one click cannot do the copy itself.
| `/way compass` | Show or hide the compass |
| `/way minimap` | Reset the minimap button position |
| `/way way` | Set a waypoint to the current step (TomTom or the client waypoint) |
| `/way reset` | Reset the current guide's progress |

The addon also shows its own minimap button, drags anywhere, and saves its
window position, scale, minimal mode and compass settings per account.

## How the guide is generated

The planner is deliberately transparent and small:

1. Read the Forever quests from the extracted dataset.
2. Keep quests that fit the character's race/class, level, prerequisites,
   zone/dungeon choices and class/profession choices.
3. Score each quest by **XP per estimated minute**: travel, fights, loot,
   turn-in, plus bonuses for chains and class quests.
4. Work through one region at a time, then move to the next. City quests belong
   to the surrounding zone so the route does not alternate between Stormwind
   and Elwynn every second quest.
5. Compare promising quest batches using their shared objectives and actual travel.
   The search tries fresh routes and alternatives that reuse the beginning of its
   best route. It compares flight stations by walking and riding time and tries
   several hearthstone schedules against the same sequence of quests.

For reputation goals, the planner first follows the route through the selected
level, finishes available reputation quests and deliveries, and tries eligible
outdoor mobs. If a goal falls short, it tests grinding before a quest reward or
level change closes a source, or farming enough to unlock a needed quest.
Known reputation from required creature kills counts as the route progresses.
The planner keeps an early grind when it improves a selected
standing and preserves the other goals and required dungeon coverage. Equal
progress favors the shorter guide.

## Data

The committed data in `public/data/forever/` is extracted from Factoruide's
Forever database. To rebuild it:

```sh
# default source: E:\git\extern\factoruide\data (or set FG_DATA_DIR)
python scripts/extract-data.py

# or point at a clone
python scripts/extract-data.py --source "C:\path\to\factoruide\data"

# rebuild the browser addon zip
npm run addon:zip
```

Outputs:

- `quests.json`, `zones.json`, `dungeons.json`, `factions.json`,
  `repeatables.json`, `mobReputation.json`, `npcs.json`, `objects.json`,
  `items.json`, `maps.json`, `meta.json`
- `reputation` data is generated from Factoruide's Forever and Classic
  reputation catalogs; see `NOTICE.md`.
- `maps/*.webp`
- `LICENSE` (GPL-3.0 text for the data)

The extraction script lives in this repository. The source data and its license
are described in [NOTICE.md](NOTICE.md).

## Project layout

```
src/
  core/          data loading, planner, guide format, storage, desktop bridge
  components/    UI primitives, map, step list, editors, charts
  pages/         setup, dashboard, new guide, library, guide, addon, settings
  state.tsx      app state, persistence, addon sync, toasts
  styles.css     design system and responsive layout
addon/
  Wayfarer_Guide/   new Lua addon (UI, compass, profile, automation)
  Wayfarer_Data/    guide data written by the app
src-tauri/       Tauri 2 desktop shell (Rust)
scripts/         data extraction and addon packaging
public/          extracted data, maps, addon zip, fonts
docs/            screenshots
```

## Development

```sh
npm run typecheck
npm test                 # planner and guide-format tests
npm run test:addon       # in-game tracker, compass, pins and import behavior (requires LuaJIT)
npm run build            # web + desktop frontend
cd src-tauri && cargo check
python scripts/package-addon.py
```

The addon is syntax-checked in CI-friendly fashion with `luaparser` if you have
it installed; the Lua is written for the 1.15/1.16 and Classic-era APIs, using
guards for optional modern APIs.

## Known limits

- **Forever first.** Classic Era and TBC are not selectable yet.
- **English first.** The UI and guide data are English.
- **Heuristic routes.** The planner compares candidate routes within the
  search budget. A faster route may still exist.
- **Travel estimates.** Walking uses map distances. Taxi rides and transports
  use estimated durations. Actual paths, missed departures and undiscovered
  flight points can change travel time.
- **Dungeon choices.** By default the planner can use dungeons in the
  character's level range and higher that have quests for their race and class.
  Allowed dungeons compete with outdoor quests for a place in the route.
  Mark a dungeon as mandatory to prioritize including a run.
- **Reputation estimates are approximate.** The reputation phase uses remaining
  quests, repeatable/daily turn-ins and Factoruide's Classic-fallback mob-kill
  rules. Repeatable materials are listed but not farmed or crafted, and the
  guide uses catalog standing gates and signed rewards. Daily resets, material
  acquisition time and Forever-specific changes to Classic rates can affect
  the result. The guide reports remaining shortfalls for each target.
- **Professions are light.** Their quests can appear as optional steps; skill
  curves and trainers are not simulated.
- **Character sync is desktop-first.** The browser accepts a pasted profile.
- **No accounts, no cloud, no telemetry.** Guides are local; share them as
  files or addon strings.

## Roadmap

- Better zone scheduling and travel estimates (flight paths, boats).
- Professions, trainers and class unlock chains.
- Manual step editing and route comparison.
- More game versions and languages.
- Richer addon automation (quest log objective matching, dungeon entry, vendor
  and trainer helpers).

## License

Code: MIT (`LICENSE`). Quest data and maps: GPL-3.0 (`NOTICE.md` and
`public/data/forever/LICENSE`). Not affiliated with Blizzard Entertainment.
