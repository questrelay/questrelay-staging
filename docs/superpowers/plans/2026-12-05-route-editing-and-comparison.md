# Saved route comparison and manual step editing

**Goal** — Let a player compare two saved Forever routes, try an edit on a copy and see its effect on selected goals before using it in game.

**Implementation** — Deliver comparison first. Notes can ship independently of the planner changes needed for moves and exclusions. Use the existing TypeScript planner, React guide views, guide library and Lua addon import. The scope comes from the [project roadmap](../../../README.md#roadmap).

**Implementation status.** The library comparison, annotated copies and structural edits to independent quest blocks are implemented. The browser regression suite generates a real Northshire route, edits it, reopens the saved copy and reads it in addon Lua. A separate case exercises a storage failure and a copy with a manually selected cursor. Validation in a running Forever client is outstanding.

## 1. Compare two saved guides

- [x] Add **Compare** to My guides in `src/pages/GuidesPage.tsx`. Choose a saved baseline and candidate and allow swapping them. Opening a comparison is read-only and works for two existing guides without running a search.
- [x] Extend `src/core/guideComparison.ts` and reuse `src/components/RouteReputationComparison.tsx`. Start with the character and starting level for each guide. Show the level reached against the target, which mandatory dungeons appear in the route, and the final standing and shortfall for every selected faction. Show optional dungeons separately. Follow with predicted duration, XP, quest turn-ins and changed stops. Flag different starting profiles or settings so the player can tell when a shorter route had fewer goals to meet.
- [x] Match stops by action, quest and objective IDs, dungeon, or identified transit endpoints as available. Include repeated occurrences and batched objectives. Numbered step IDs are assigned during generation. Where a match is ambiguous, present the two lists without claiming a move. Render narrow screens as stacked baseline and candidate.
- [x] Add regression cases in `src/core/guideComparison.test.ts` for an insertion that renumbers later steps, repeated deliveries, changed faction targets and a snapshotless addon import. Those imports can contain default options, a zero time or empty reputation results. Mark unavailable metrics as unknown and compare the recorded steps. Preserve the existing distinction between recorded and estimated reputation sources.

## 2. Save an annotated copy

- [x] Add **Edit a copy** to the Steps view in `src/pages/GuidePage.tsx`. Let players attach, edit and delete a separate personal note on a step. Keep the generated instruction, map marker, objective IDs and completion rules intact. Include undo and discard in the draft.
- [x] Model optional notes in `src/core/types.ts`. Carry them through guide-file export, addon encoding and Lua import. Show them in step details. A note on a flight changes neither travel time nor its boarding location. Support annotation of a legacy playable guide with missing planner options.
- [x] Add an explicit copy-save operation to `src/state.tsx`. Today's `saveGuide` activates each new guide. For edits, use a distinct ID and addon-visible name, retain the source's active status and progress, and offer a separate **Use this copy** action. For notes alone, clone saved progress under the copy's ID. Check the source revision and library write result before reporting success.
- [x] Verify refresh, a storage write failure and an addon export/import round trip. The original and copy should retain independent progress, with exactly one added note and identical route estimates. Cover the browser flow in `scripts/guide-library-tabs.test.mjs` and the wire format in `tests/addon/guide-import.lua`.

## 3. Move or exclude planned work

- [x] Begin with whole, independently reproducible quest blocks. Add **Move earlier**, **Move later** and **Exclude** to drafts for supported blocks. Treat prerequisites, batched objectives and dungeon runs as linked work. Explain why an unavailable edit is blocked and identify the affected quest or goal. Keep structural edits on the unplayed portion of an in-progress route.
- [x] Record the ordered planner actions and their mapping to generated steps for supported blocks, along with the input and data version needed to replay them. Existing cards have optional group, time and travel fields. The authoritative XP breakdown and reputation totals are accumulated in `src/core/planner.ts`. Enable a structural edit only when the original run can be reproduced, including its selected options. Older guides can be compared and annotated, or regenerated into an editable copy.
- [x] Replay from the saved starting inputs with the requested order or exclusion. Recompute dependent pickups, inventory, combat levels, fare budget, known flights, hearth cooldowns, walk paths, XP and all faction payouts. Reuse the planner's travel finalization, summary and `src/core/routeValidation.ts`. Require the edited order to survive finalization. Surface the first failing dependency. A no-op replay must reproduce the route's steps and estimates before a block is offered for editing.
- [x] Preview the recalculated guide with the comparison from phase 1. Block invalid routes and edits that would reduce an already attained selected goal or further lower a selected faction that was short. Direct a deliberate goal change to the generation settings. Save a new guide, retaining progress only on the verified, identical played prefix.
- [x] Add fixtures for a legal reorder that changes the best flight, a hand-in preceding its prerequisite, a timed quest, a shared kill/collect stop, and a faster edit that sacrifices selected reputation. Verify copy, reload, Steps replay and addon import all agree on the new order, map destinations and current step.

## Verification

### Review requirements for implementation

- Protect the prefix through the last completion and preserve the selected cursor, including a manually selected step. Recheck source revision, library epoch and the latest progress under the library lock when saving. Reject a structural copy if played work changed or cannot be mapped. Give copied progress its new guide ID.
- Carry resume marks and cursor for an edited copy across clipboard imports and desktop data-addon writes. Seed once on first use. Existing local progress takes precedence on reimport. Carry notes losslessly (including percent, tildes, newlines and Unicode) outside itinerary equality, and update or remove them on a matching import.
- Remap notes using a verified action and occurrence after a structural edit. Report notes on removed or ambiguous work before saving. Package the updated addon and verify both the desktop template and downloadable ZIP.
- Give structural editing a versioned replay recipe from the winning generation. Record its options, starting point, evaluation clock, actual selected work and executable boundaries. The ordinary search trace can substitute unavailable actions. Edited replay must fail closed for a changed prerequisite, unrequested substitution or an excluded quest reintroduced by a batch, a dungeon or the reputation phase.
- Verify unchanged playback, protected prefix and requested order after the planner finishes. Compare mandatory dungeon identities, target level, and both projected and auction-independent standings for each selected faction. Apply the original evaluation time for reproduction and enforce live timed-start deadlines under the save lock. Test a real supported reorder and exclusion through save/reload.

Run `npm test`, `npm run build`, `node --test scripts/guide-library-tabs.test.mjs` and `npm run test:addon` for the implemented phases. Include a browser comparison of two long guides and an in-game test that switches between the source guide and its edited copy.
