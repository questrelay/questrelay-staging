import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset, sameQuestCamp } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { createRoutePlanner, planRoute } from "./planner";
import { PlannerQuestIndex } from "./plannerIndex";
import { validateRoute } from "./routeValidation";
import * as validation from "./routeValidation";
import * as shoppingTrips from "./shoppingTrips";
import type { CharacterProfile, Dataset, GuideStep, Location, StepKind } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});
const step = (id: number, kind: StepKind, time = 1, extra: Partial<GuideStep> = {}): GuideStep =>
  ({ id: `${id}-${kind}-${time}`, kind, questId: id, title: "", zone: 33, zoneName: "Stranglethorn Vale", level: 48, time, ...extra });
function replay(steps: GuideStep[], patch: Partial<CharacterProfile> = {}, deadlines = new Map<number, number>()) {
  const character = { ...emptyCharacter(6, 1, 48), ...patch };
  const index = new PlannerQuestIndex(data, { character, preferences: defaultPreferences(60) });
  return validateRoute(data, character, index, steps, deadlines);
}

it("rejects a reordered Bloodsail chain, a missing pickup and a fight before its safe level", () => {
  expect(replay([step(597, "accept")])).toMatch(/prerequisite/i);
  expect(replay([step(595, "turnin")])).toMatch(/log/i);
  expect(replay([step(595, "accept"), step(595, "turnin", 2), step(597, "accept", 3)])).toBeUndefined();
  expect(replay([step(595, "kill", 1, { minCombatLevel: 49 })])).toMatch(/level/i);
});

it("checks the item use level on an accepted scroll separately from the quest level", () => {
  const accept = step(95384, "accept", 1, { level: 34, sourceItem: 213127 });
  expect(replay([accept], { level: 34, bagItems: { 213127: 1 } })).toMatch(/starter.*level/i);
  expect(replay([{ ...accept, level: 35 }], { level: 35, bagItems: { 213127: 1 } })).toBeUndefined();
});

it("reserves unidentified and failed log slots, while allowing a carried late stage to be handed in", () => {
  const unknown = Array.from({ length: 39 }, () => ({ title: "Unknown quest" }));
  const failed = { questId: 452, title: "Pyrewood Ambush", failed: true };
  expect(replay([step(595, "accept")], { questLog: [...unknown, failed] })).toMatch(/log/i);
  expect(replay([step(452, "turnin")], { questLog: [failed] })).toMatch(/log/i);
  expect(replay([step(604, "turnin"), step(608, "accept", 2)], {
    questLog: [{ title: "The Bloodsail Buccaneers", objectives: [{ text: "Bloodsail Orders: 1/1", done: true }] }],
  })).toBeUndefined();
});

it("requires an identified quest on hand-ins and checks every objective at a shared stop", () => {
  expect(replay([step(595, "accept", 1, { questId: undefined })])).toMatch(/quest ID/i);
  const questLog = [{ title: "Akiris by the Bundle", questId: 617 }];
  const refs = [{ questId: 617, index: 1 }, { questId: 95773, index: 1 }];
  expect(replay([step(617, "collect", 1, { objectiveRefs: refs })], { questLog })).toMatch(/95773.*missing/i);
  expect(replay([step(617, "collect", 1, { objectiveRefs: [refs[0]] })], { questLog })).toBeUndefined();
  expect(replay([step(617, "collect", 1, { shoppingItem: { id: 4029, bagTarget: 10, quantity: 10 } })])).toBeUndefined();
  expect(replay([step(617, "kill", 1, { objectiveIndex: 1 })])).toMatch(/missing/i);
  expect(replay([step(617, "collect", 1, { objectiveRefs: [{ questId: 9999999, index: 1 }] })])).toMatch(/9999999/i);
});

it("matches a dungeon run's objective references to its own quest and log line", () => {
  const profile = { questLog: [{ questId: 1838, title: "Brutal Armor" }, { questId: 617, title: "Akiris by the Bundle" }] };
  const run = step(491, "dungeon", 1, { questId: undefined, dungeonId: 491,
    questRewards: [{ id: 1838, name: "Brutal Armor", xp: 0, money: 0 }] });
  const check = (questId: number, index: number) => replay([{ ...run, objectiveRefs: [{ questId, index }] }], profile);
  expect(check(1838, 4)).toBeUndefined();
  expect(check(1838, 5)).toMatch(/unknown dungeon objective 1838\/5/);
  expect(check(617, 1)).toMatch(/unknown dungeon objective 617\/1/);
});

it("replays real client offer gates and preserves a quest already taken while the event was available", () => {
  expect(replay([step(808, "accept")], { questLog: [{ questId: 805, title: "Report to Sen'jin Village" }] })).toMatch(/active quest/i);
  expect(replay([step(3802, "accept")])).toMatch(/live offer/i);
  expect(replay([step(3802, "turnin")], { questLog: [{ questId: 3802, title: "Dark Iron Legacy" }] })).toBeUndefined();
  expect(replay([step(5122, "turnin")], { questLog: [{ questId: 5122, title: "The Medallion of Faith", readyForTurnIn: true }] })).toMatch(/hand-in contact/i);
  const engineer = { professions: [{ id: 202, name: "Engineering", skill: 300, max: 300 }], questsDone: [3639] };
  expect(replay([step(3644, "accept")], engineer)).toMatch(/spell/i);
  expect(replay([step(3644, "accept")], { ...engineer, knownSpells: [20222] })).toBeUndefined();
});

it("rejects shared loot markers when one quest can only be farmed elsewhere", () => {
  const quests = [617, 95773].map(id => data.questById.get(id)!);
  const refs = quests.map(q => ({ questId: q.id, index: 1 }));
  const questLog = quests.map(q => ({ title: q.name, questId: q.id }));
  for (const q of quests) {
    const pin = q.objectives[0].locations[0];
    expect(replay([step(q.id, "collect", 1, { ...pin, group: "batch:617:0", objectiveRefs: refs })],
      { questLog })).toMatch(/shared stop/i);
  }
});

it("separates nearby markers across a one-way cliff and checks height with missing terrain", () => {
  const a = { zone: 33, x: 26, y: 62, z: 75 }, b = { ...a, x: 26.1, z: 60 };
  const cliff = { ...data, terrain: { distance: (from: Location) => from.z === 75 ? 22 : 450, path: () => undefined } };
  expect(sameQuestCamp(cliff, a, b)).toBe(false);
  expect(sameQuestCamp(cliff, b, a)).toBe(false);
  expect(sameQuestCamp({ ...data, terrain: undefined }, a, b)).toBe(true);
  expect(sameQuestCamp({ ...data, terrain: undefined }, a, { ...b, z: 220 })).toBe(false);
});

it("permits an inline repeatable delivery and checks that it really is eligible", () => {
  const q = data.questById.get(822)!;
  const chain = { questsDone: [...q.preAll, ...q.preAny, 822] };
  expect(replay([step(822, "reputation"), step(822, "reputation", 2)], chain)).toBeUndefined();
  expect(replay([step(822, "reputation", 1, {level: 1})], chain)).toMatch(/level/i);
});

it("checks imported and new deadlines, the unknown occupied timer, and available quest money", () => {
  const alliance = { race: 1 };
  const timed = step(3364, "accept");
  expect(replay([timed, step(3364, "turnin", 6)], alliance)).toBeUndefined();
  expect(replay([timed, step(3364, "turnin", 6.2)], alliance)).toMatch(/expired/i);
  expect(replay([timed, step(3364, "travel", 2, { manualTransfer: true }), step(3364, "turnin", 3)], alliance)).toMatch(/unknown duration/i);
  expect(replay([timed], alliance, new Map([[0, 2]]))).toMatch(/another timed/i);
  expect(replay([step(3364, "turnin", 1.1)], { ...alliance, questLog: [{ questId: 3364, title: "Delivery" }] },
    new Map([[3364, 1]]))).toMatch(/expired/i);
  const fee = [step(2945, "turnin")];
  const questLog = [{ questId: 2945, title: "Grime-Encrusted Ring" }];
  expect(replay(fee, { questLog, moneyCopper: 299 })).toMatch(/fee/i);
  expect(replay(fee, { questLog, moneyCopper: 300 })).toBeUndefined();
});

it("keeps a validated incumbent when a later search variation fails validation", async () => {
  const q = data.questById.get(595)!;
  const world = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const generate = createRoutePlanner(world, { character: emptyCharacter(6, 1, 42), preferences: defaultPreferences(43) });
  const initial = await generate();
  const invalid = vi.spyOn(validation, "validateRoute").mockReturnValue("Injected invalid ordering");
  try {
    expect(await generate({ variation: { seed: 43 } })).toBe(initial);
    expect(invalid).toHaveBeenCalled();
  } finally { invalid.mockRestore(); }
});

it("discards an invalid final travel edit and keeps the original route and duration", async () => {
  const q = data.questById.get(595)!;
  const world = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const request = { character: { ...emptyCharacter(6, 1, 42), zone: q.zone, x: q.start!.x!, y: q.start!.y! },
    preferences: defaultPreferences(43) };
  const original = await planRoute(world, request);
  expect(original.steps.some(s => s.questId === q.id && s.kind === "turnin")).toBe(true);
  const edit = vi.spyOn(shoppingTrips, "combineAuctionTrips").mockImplementationOnce((_world, _character, steps) =>
    [step(q.id, "turnin", 0), ...steps]);
  try {
    const repaired = await planRoute(world, request);
    expect(edit).toHaveBeenCalled();
    expect(repaired.steps).toEqual(original.steps);
    expect(repaired.summary).toEqual(original.summary);
  } finally { edit.mockRestore(); }
});

it("requires carried gear before accepting a stale ready flag on a restricted hand-in", () => {
  const q = data.questById.get(93450)!;
  const questLog = [{ title: q.name, questId: q.id, readyForTurnIn: true }];
  const steps = [step(q.id, "turnin")];
  expect(replay(steps, { questLog, bagItems: {} })).toMatch(/confirmation from the client/i);
  expect(replay(steps, { questLog, bagItems: { 258735: 1 } })).toBeUndefined();
  expect(replay(steps, { questLog })).toBeUndefined();
});
