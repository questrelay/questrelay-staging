import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide, parseProfile } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("leaves the Badlands starting pin open for an Uldaman import with an unobserved exit", async () => {
  const quest = world.questById.get(2240)!; // The Hidden Chamber, ready for Prospector Stormpike.
  const catalog = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), repeatables: [], mobReputation: [] };
  const raw = { race: 3, class: 1, level: 45, questsDone: quest.preAll,
    questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }] };
  async function from(position: object) {
    const character = parseProfile(JSON.stringify({ ...raw, ...position }), catalog);
    return planRoute(catalog, { character, preferences: { ...defaultPreferences(46), dungeons: [] } });
  }
  const badlands = await from({ zone: 3 });
  for (const capture of [{ zone: 1337, zoneName: "Uldaman", x: null, y: null },
    { zone: 1517, zoneName: "Chambre des Sceaux", x: 45, y: 48 }, { zoneName: "Uldaman" }]) {
    const guide = await from(capture);
    expect(guide.steps).toEqual(badlands.steps);
    expect(guide.steps[0]).toMatchObject({ kind: "travel", zone: 1537 });
    expect(guide.steps[0].walkFrom).toBeUndefined();
    expect(guide.steps.at(-1)).toMatchObject({ kind: "turnin", questId: 2240 });
  }
  const outside = await from({ zone: 3, zoneName: "Uldaman", x: 65.2, y: 43.5 });
  expect(outside.steps[0].walkFrom).toMatchObject({ zone: 3, x: 65.2, y: 43.5 });
  expect(outside.summary.estimatedMinutes).toBeLessThan(badlands.summary.estimatedMinutes);
});

it("uses the exterior zone for recorded multi-exit instances and preserves single-entrance origins", async () => {
  const quest = world.questById.get(2240)!;
  const catalog = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), repeatables: [], mobReputation: [] };
  async function steps(zone: number, x?: number, y?: number) {
    const character = parseProfile(JSON.stringify({ race: 3, class: 1, level: 45, zone, x, y,
      questsDone: quest.preAll, questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }] }), catalog);
    return (await planRoute(catalog, { character, preferences: { ...defaultPreferences(46), dungeons: [] } })).steps;
  }
  for (const [inside, exterior] of [[209, 130], [1581, 40], [721, 1], [796, 85], [2057, 28], [2100, 405], [2557, 357]]) {
    expect(await steps(inside)).toEqual(await steps(exterior));
  }
  const stockade = world.dungeonById.get(717)!.entrance;
  expect(await steps(717)).toEqual(await steps(stockade.zone!, stockade.x!, stockade.y!));
});

it("starts a new guide at the matching Scarlet or Dire Maul exit floor for a witnessed doorway", async () => {
  const quest = world.questById.get(2240)!;
  const catalog = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), repeatables: [], mobReputation: [] };
  async function from(zone: number, trigger?: number, build = 71139) {
    const character = parseProfile(JSON.stringify({ race: 3, class: 1, level: 45, zone, instanceExit: trigger == null ? undefined : { trigger, build },
      questsDone: quest.preAll, questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }] }), catalog);
    return planRoute(catalog, { character, preferences: { ...defaultPreferences(46), dungeons: [] } });
  }
  for (const [inside, id, zone, x, y, z] of [
    [796,602,85,84.86669,30.61111,160.333], [796,604,85,85.35481,30.61809,160.327],
    [796,606,85,85.62402,31.58638,160.327], [796,608,85,85.29242,32.13875,160.333],
    [2557,3190,357,60.30427,31.57583,160.226], [2557,3193,357,62.78082,24.89727,161.103],
  ]) {
    const guide = await from(inside, id);
    expect(guide.character).toMatchObject({ zone: inside, instanceExit: { trigger: id, build: 71139 }, x: undefined, y: undefined });
    expect(guide.steps[0].walkFrom).toEqual({ zone, x, y, z });
    expect(guide.steps.at(-1)).toMatchObject({ kind: "turnin", questId: quest.id });
    const door = guide.steps[0].walkFrom!;
    const entrance = world.dungeonById.get(inside)!.entrance;
    const road = world.terrain!.distance(door, { zone: entrance.zone!, x: entrance.x!, y: entrance.y! });
    expect(road).toBeGreaterThan(0);
    expect(road).toBeLessThan(1200);
  }
  expect((await from(796, 602, 90000)).steps).toEqual((await from(796)).steps);
  for (const [inside, id] of [[796,3193], [2557,602], [2557,3191], [1337,288], [1337,882], [85,602]]) {
    const guide = await from(inside, id);
    expect(guide.character.instanceExit).toBeUndefined();
    expect(guide.steps).toEqual((await from(inside)).steps);
  }
});

it("keeps a stacked Dire Maul landing on its measured floor while pricing the opening hearthstone detour", async () => {
  const quest = world.questById.get(4120)!; // The Strength of Corruption, ready in Camp Mojache.
  const landing = world.dungeonById.get(2557)!.exitDoors!.doors.find(d => d.id === 3190)!.landing;
  const inn = world.innByZone.get(357)!.find(i => i.name === "Greul")!;
  expect(world.terrain!.distance(landing, inn)).toBeGreaterThan(2200);
  expect(world.terrain!.distance({ ...landing, z: undefined }, inn)).toBeUndefined();
  const terrain = vi.spyOn(world.terrain!, "distance");
  try {
    const character = parseProfile(JSON.stringify({ race: 2, class: 1, level: 58, zone: 2557, zoneName: "Dire Maul",
      instanceExit: { trigger: 3190, build: 71139 }, questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }] }), world);
    const catalog = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), repeatables: [], mobReputation: [] };
    const guide = await planRoute(catalog, { character, preferences: { ...defaultPreferences(59), dungeons: [] } });
    expect(guide.steps[0]).toMatchObject({ kind: "turnin", questId: quest.id, walkFrom: landing });
    expect(decodeGuide(encodeGuide(guide)).steps[0]).toMatchObject({
      kind: "turnin", questId: 4120, npcId: 7776, zone: 357, x: 76.18, y: 43.83,
    });
    const costs = terrain.mock.calls.filter(([from, to]) => from.zone === landing.zone && from.x === landing.x &&
      from.y === landing.y && to.zone === inn.zone && to.x === inn.x && to.y === inn.y);
    expect(costs.length).toBeGreaterThan(0);
    expect(costs.every(([from]) => from.z === landing.z)).toBe(true);
  } finally { terrain.mockRestore(); }
});

it("discards conflicting or incomplete imported doorway evidence while keeping localized instance names", async () => {
  const base = { race: 2, class: 1, level: 45, zone: 796, zoneName: "Monastère écarlate",
    instanceExit: { trigger: 602, build: 71139 } };
  const parsed = (change: object) => parseProfile(JSON.stringify({ ...base, ...change }), world);
  expect(parsed({})).toMatchObject({ instanceExit: base.instanceExit, zoneName: base.zoneName });
  for (const zoneName of ["Dire Maul", "Feralas"]) {
    expect(parsed({ zoneName })).toMatchObject({ zone: 796, zoneName: "Scarlet Monastery", instanceExit: undefined });
  }
  for (const bad of [{ x: 53 }, { y: 42 }, { x: 0, y: 0 }, { zone: null }, { instanceExit: { trigger: 602 } },
    { instanceExit: { build: 71139 } }, { instanceExit: "602" }]) expect(parsed(bad).instanceExit).toBeUndefined();
});
