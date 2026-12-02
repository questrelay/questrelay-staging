import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { eligibleItemLocations } from "./combat";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset, Quest } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});
const scoped = (q: Quest) => ({ ...world, quests: [q], questById: new Map([[q.id, q]]), children: new Map(), dungeons: [], repeatables: [], mobReputation: [] });

it("never sends a Blood Shard miner to a generic Tirisfal vein, including a cached quest pin", async () => {
  const q = world.questById.get(5052)!;
  const p = { zone: 85, area: 85, x: 85.57, y: 35.05 };
  const old = { ...q.objectives[0], locations: [{ ...p, source: "object" as const, sourceId: 1732, chance: 0.1 }] };
  const skill = [{ id: 186, name: "Mining", skill: 75, max: 150 }];
  const sites = eligibleItemLocations(world, old, 20, "solo", q.level, 2, [], undefined, [], skill);
  expect(sites.some(s => s.sourceId === 1732)).toBe(false);
  expect(sites.filter(s => s.source === "object" && s.chance && s.chance > 0).map(s => s.sourceId)).toEqual(expect.arrayContaining([3763, 3764]));
  expect(sites.filter(s => s.chance && s.chance > 0).every(s => s.zone === 17)).toBe(true);
  const guide = await planRoute(scoped(q), { character: { ...emptyCharacter(2, 1, 20), ...p, professions: skill,
    questLog: [{ questId: q.id, title: q.name }] }, preferences: defaultPreferences(21) });
  expect(guide.steps.find(s => s.kind === "collect" && s.questId === q.id)?.zone).toBe(17);
});

it("takes Grimtotem Spying to three distinct document chests and keeps the manuscript in Blackfathom", async () => {
  const q = world.questById.get(5064)!;
  const sites = [[31.79, 32.58], [33.76, 39.99], [39.34, 41.53]];
  for (const [i, obj] of q.objectives.entries()) {
    const old = { ...obj, locations: [{ zone: 400, area: 400, x: 31.79, y: 32.58, source: "object" as const, sourceId: 176344, chance: 1 }] };
    const points = eligibleItemLocations(world, old, 31, "solo", 28, 2, []);
    expect(points.length).toBeGreaterThan(0);
    expect(points.every(p => p.zone === 400 && p.x === sites[i][0] && p.y === sites[i][1])).toBe(true);
  }
  const route = await planRoute(scoped(q), { character: { ...emptyCharacter(2, 1, 28), zone: 400, x: 31.79, y: 32.58,
    questLog: [{ questId: q.id, title: q.name }] }, preferences: defaultPreferences(29) });
  const stops = route.steps.filter(s => s.kind === "collect" && s.questId === q.id);
  expect(stops.map(s => [s.x, s.y])).toHaveLength(3);
  expect(stops.map(s => [s.x, s.y])).toEqual(expect.arrayContaining(sites));
  expect(world.items[5359].sources.filter(s => s.type === "object").map(s => s.id)).toEqual([13949]);
});

it("checks the particular ore template as well as Felwood for both factions' mining salves", () => {
  const mines = [176643, 176645, 181108, 181109];
  const skills = [{ id: 186, name: "Mining", skill: 300, max: 300 }];
  for (const id of [4104, 4109, 5883, 5888]) {
    const q = world.questById.get(id)!;
    const old = { ...q.objectives[0], locations: [{ zone: 361, x: 38.2, y: 45.7,
      source: "object" as const, sourceId: 324, chance: 0.5 }] };
    const sites = eligibleItemLocations(world, old, 55, "solo", 55, 2, [], undefined, [], skills);
    expect(new Set(sites.map(p => p.sourceId))).toEqual(new Set(mines));
    expect(sites.every(p => p.zone === 361)).toBe(true);
    expect(old.requiredTool).toBe(11511);
    expect(eligibleItemLocations(world, old, 55, "solo", 55, 2, [])).toHaveLength(0);
  }
});

it("takes Orwin's Shovel on a fresh pickup and requires it to dig for missing Gordunni Cobalt", async () => {
  const q = world.questById.get(2987)!;
  const character = { ...emptyCharacter(2, 1, 45), zone: 357, x: 75.7, y: 44.31 };
  const run = (carried: boolean, bagItems: Record<number, number>) => planRoute(scoped(q), {
    character: { ...character, bagItems, questLog: carried ? [{ questId: q.id, title: q.name }] : [] },
    preferences: defaultPreferences(46),
  });
  for (const route of [await run(false, {}), await run(true, { 9466: 1 })]) {
    expect(route.steps.find(s => s.kind === "collect" && s.questId === q.id)?.detail).toContain("Orwin's Shovel");
    expect(route.steps.some(s => s.kind === "turnin" && s.questId === q.id)).toBe(true);
  }
  expect((await run(true, {})).steps.some(s => s.kind === "collect" && s.questId === q.id)).toBe(false);
  expect((await run(true, { 9463: 12 })).steps.some(s => s.kind === "turnin" && s.questId === q.id)).toBe(false);
  expect((await run(true, { 9463: 12, 9466: 1 })).steps.some(s => s.kind === "turnin" && s.questId === q.id)).toBe(true);
});
