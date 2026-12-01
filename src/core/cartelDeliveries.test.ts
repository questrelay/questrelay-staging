import { fetchForeverFixture } from "../../tests/foreverFixture";
import { beforeAll, expect, it, vi } from "vitest";
import { loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset, PlanPreferences } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function route(id: number, value: number, profile: Partial<CharacterProfile> = {}, prefs: Partial<PlanPreferences> = {}, include: number[] = []) {
  const quest = world.questById.get(id)!;
  const quests = [quest, ...include.map(other => world.questById.get(other)!)];
  const questById = new Map(quests.map(q => [q.id, q]));
  const data = { ...world, quests, questById, children: new Map(),
    repeatables: world.repeatables.filter(r => questById.has(r.id)), mobReputation: [] };
  const character: CharacterProfile = { name: "Miner", race: 6, class: 1, level: 60, xp: 0, zone: quest.zone,
    questsDone: quest.preAny, questLog: [], professions: [], source: "addon",
    reputations: [{ id: 369, name: "Gadgetzan", standing: 6, min: 9000, max: 21000, value }], ...profile };
  return planRoute(data, { character, preferences: { ...defaultPreferences(60), dungeons: [], mandatoryDungeons: [],
    reputationGoals: [{ factionId: 369, target: "exalted" }], ...prefs } }, { background: true });
}

it("pays ten Gadgetzan per five pouches beyond fifty turn-ins, stopping at the estimated Honored ceiling", async () => {
  const guide = await route(1878, 20389, { bagItems: { 8483: 305 } });
  const steps = guide.steps.filter(s => s.reputationFarm);
  expect(steps.map(s => s.reputationFarm?.gain)).toEqual([610]);
  expect(steps[0].reputationTarget?.points).toBe(20999);
  expect(steps[0].detail).toMatch(/Honored/);
  expect(guide.steps.at(-1)?.detail).toMatch(/Water Pouch Bounty.*Revered/);
  expect(guide.summary.reputations[0].reached).toBe(false);
  expect(guide.summary.reputations[0].sources).toEqual([
    { key: "delivery/1878", name: "Water Pouch Bounty", points: 610 },
  ]);
});

it("counts both Zorbin repeatables for each original town and requires a feasible source", async () => {
  for (const id of [7725, 7726]) {
    const record = world.repeatables.find(r => r.id === id);
    expect(record?.rewards.filter(r => [21,369,470,577].includes(r.faction)).map(r => r.amount)).toEqual([25,25,25,25]);
    expect(record?.requiredItems[0].amount).toBe(id === 7726 ? 6 : 10);
  }
  const guide = await route(7726, 41950);
  expect(guide.steps.find(s => s.reputationFarm)?.reputationFarm?.gain).toBe(50);
  expect(guide.steps.find(s => s.reputationFarm)?.detail).toMatch(/Classic/);
  expect(guide.steps.find(s => s.reputationFarm)?.detail).toMatch(/6× Water Elemental Core per turn-in/);
  expect((await route(7726, 41950, { questsDone: [] })).steps.some(s => s.reputationFarm)).toBe(false);
  expect((await route(7726, 41950, {}, { excludedZones: [357] })).steps.some(s => s.reputationFarm)).toBe(false);
});

it("turns in Zorbin's introductory quest once to unlock repeated deliveries and preserves a legacy ready log", async () => {
  const guide = await route(7726, 41800, { questsDone: [], questLog: [{ questId: 7721, title: "Fuel for the Zapping",
    objectives: [{ text: "Water Elemental Core: 10/10", done: true }] }] }, {}, [7721]);
  const steps = guide.steps.filter(s => s.reputationFarm);
  expect(steps.map(s => s.reputationFarm?.gain)).toEqual([150, 50]);
  expect(steps[0].xp).toBeGreaterThan(0);
  expect(steps[0].detail).toMatch(/Deliver/);
});

it("requires a selected North run for Free Knot and prices a missing key above a carried key", async () => {
  for (const dungeons of [[], [10023]]) {
    const guide = await route(7429, 41850, { bagItems: { 18250: 1 } }, { dungeons });
    expect(guide.steps.some(s => s.reputationFarm)).toBe(false);
  }
  const held = await route(7429, 41850, { bagItems: { 18250: 1 } }, { dungeons: [10022] });
  const missing = await route(7429, 41850, {}, { dungeons: [10022] });
  const heldStep = held.steps.find(s => s.reputationFarm);
  const missingStep = missing.steps.find(s => s.reputationFarm);
  expect(heldStep?.reputationFarm?.gain).toBe(150);
  expect(missingStep?.reputationFarm?.seconds).toBeGreaterThan(heldStep!.reputationFarm!.seconds);
  expect(missingStep?.detail).toMatch(/Dire Maul North/);
});

it("limits suit deliveries to the bolts, leather and thread actually available", async () => {
  const bags = { 14048: 4, 8170: 8, 14341: 2 };
  const guide = await route(5519, 41850, { bagItems: bags }, { dungeons: [10022] });
  expect(guide.steps.filter(s => s.reputationFarm).map(s => s.reputationFarm?.gain)).toEqual([50]);
});

it("waypoints Zorbin, a physical giant spawn and the return, and prices the shrinker's cooldown", async () => {
  const guide = await route(7725, 41975, { zone: 357, x: 44.81, y: 43.42 });
  const pickup = guide.steps.find(s => s.kind === "accept" && s.questId === 7725);
  const collect = guide.steps.find(s => s.kind === "collect" && s.questId === 7725);
  const turnIn = guide.steps.find(s => s.reputationFarm);
  expect(pickup).toMatchObject({ x: 44.81, y: 43.42 });
  expect(collect?.title).toMatch(/shrink|zap/i);
  expect(collect?.objectiveIndex).toBe(1);
  expect(collect?.x).not.toBe(pickup?.x);
  expect(turnIn).toMatchObject({ x: 44.81, y: 43.42 });
  expect(turnIn?.reputationFarm?.seconds).toBeGreaterThan(9 * 30);
  expect(guide.steps.indexOf(collect!)).toBeLessThan(guide.steps.indexOf(turnIn!));
});
