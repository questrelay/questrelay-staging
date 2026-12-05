import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { eligibleItemLocations } from "./combat";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let catalog: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { catalog = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function route(id: number, dungeonId: number, level: number, profile: Partial<CharacterProfile> = {}, excludedZones: number[] = []) {
  const quest = catalog.questById.get(id)!;
  const dungeon = { ...catalog.dungeonById.get(dungeonId)!, quests: [id] };
  const data = { ...catalog, quests: [quest], questById: new Map([[id, quest]]), dungeons: [dungeon],
    dungeonById: new Map([[dungeonId, dungeon]]), repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, level), zone: dungeon.entrance.zone!, x: dungeon.entrance.x!, y: dungeon.entrance.y!,
    bagItems: {}, ...profile };
  const preferences = { ...defaultPreferences(level + 1), dungeons: [dungeonId], mandatoryDungeons: [dungeonId], excludedZones };
  const guide = await planRoute(data, { character, preferences });
  return decodeGuide(encodeGuide(guide)).steps;
}

it("collects Vorrel's wedding ring in Alterac between the monastery pickup and the Hillsbrad hand-in", async () => {
  const steps = (await route(1051, 796, 36)).filter(s => s.questId === 1051);
  expect(steps.map(s => s.kind)).toEqual(["accept", "collect", "turnin"]);
  expect(steps[1]).toMatchObject({ zone: 36, objectiveRefs: [{ questId: 1051, index: 1, name: "Vorrel's Wedding Ring" }] });
  expect(steps[2].zone).toBe(267);
  expect((await route(1051, 796, 36, {}, [36])).some(s => s.questId === 1051)).toBe(false);
});

it("fills Nagmara's vial in Un'Goro and returns to Blackrock Depths, respecting bagged supplies", async () => {
  const profile = { bagItems: { 8846: 4, 11405: 10 } };
  const steps = (await route(4201, 1584, 55, profile)).filter(s => s.questId === 4201);
  expect(steps.map(s => s.kind)).toEqual(["accept", "collect", "turnin"]);
  expect(steps[1]).toMatchObject({ zone: 490, objectiveRefs: [expect.objectContaining({ index: 3 })] });
  expect(steps[2].zone).toBe(51);
});

it.each([[1701, 1], [1838, 2]])("exports the vial as the exact Razorfen Kraul work for quest %i", async (id, race) => {
  const quest = catalog.questById.get(id)!;
  const steps = await route(id, 491, 32, { race, questsDone: [...quest.preAny, ...quest.preAll] });
  const run = steps.findIndex(s => s.kind === "dungeon");
  expect(steps[run]?.questRewards?.map(q => q.id)).toEqual([id]);
  expect(steps[run].objectiveRefs).toEqual([{ questId: id, index: 4, name: "Vial of Phlogiston" }]);
  const outside = steps.slice(run + 1).flatMap(s => s.objectiveRefs ?? []);
  expect(outside.map(o => o.index).sort()).toEqual([1, 2, 3]);
});

it("keeps earlier material credit on the run when the guide omits that outdoor errand", async () => {
  const quest = catalog.questById.get(1701)!;
  const steps = await route(1701, 491, 32, { race: 1, questsDone: [...quest.preAny, ...quest.preAll],
    bagItems: { 6838: quest.objectives[0].amount } });
  const run = steps.findIndex(s => s.kind === "dungeon");
  expect(steps[run].objectiveRefs?.map(ref => ref.index)).toEqual([1, 4]);
  expect(steps.slice(run + 1).flatMap(s => s.objectiveRefs?.map(ref => ref.index) ?? []).sort()).toEqual([2, 3]);
});

it.each([[7029, 2], [7041, 1]])("fills the vial in the outer cave before entering orange Maraudon for quest %i", async (id, race) => {
  const fresh = await route(id, 2100, 49, { race });
  const fill = fresh.findIndex(s => s.questId === id && s.objectiveRefs?.some(ref => ref.index === 2));
  const run = fresh.findIndex(s => s.kind === "dungeon");
  expect(fill, JSON.stringify(fresh.map(s => [s.kind, s.title, s.detail]))).toBeGreaterThan(fresh.findIndex(s => s.questId === id && s.kind === "accept"));
  expect(fresh[fill]).toMatchObject({ zone: 405, x: 33.22, y: 65.67 });
  expect(run).toBeGreaterThan(fill);
  expect(fresh[run]).toMatchObject({ zone: 405, x: 35.94, y: 64.58, detail: expect.stringContaining("Noxxious Scions") });
  expect(fresh.findIndex(s => s.questId === id && s.kind === "turnin")).toBeGreaterThan(run);
  const logged = { race, questLog: [{ questId: id, title: "Vyletongue Corruption" }] };
  const filled = await route(id, 2100, 49, { ...logged, bagItems: { 17696: 1 } });
  expect(filled.some(s => s.questId === id && s.objectiveRefs?.some(ref => ref.index === 2))).toBe(false);
  expect(filled.some(s => s.questId === id && s.kind === "turnin")).toBe(true);
  const missing = await route(id, 2100, 49, logged);
  expect(missing.some(s => s.questId === id && s.kind === "turnin")).toBe(false);
});

it("requires the two different documents for Windsor even when an older log shows one completed line", async () => {
  const name = "Marshal Windsor's Lost Information";
  const q = catalog.questById.get(4282)!;
  expect(q.objectives.map(o => [...new Set(o.locations.map(p => p.sourceId))])).toEqual([[9033], [8983]]);
  const log = { questId: q.id, title: q.name, readyForTurnIn: false, objectives: [{ text: name + ": 1/1", done: true }] };
  const baseline = await route(q.id, 1584, 56, { race: 1, questLog: [log], bagItems: undefined });
  expect(baseline.find(s => s.kind === "dungeon")?.detail).toMatch(/General Angerforge/);
  expect(baseline.find(s => s.kind === "dungeon")?.detail).toMatch(/Golem Lord Argelmach/);
  const partial = await route(q.id, 1584, 56, { race: 1, questLog: [log], bagItems: { 11465: 1 } });
  expect(partial.find(s => s.kind === "dungeon")?.detail).toMatch(/General Angerforge/);
  expect(partial.find(s => s.kind === "dungeon")?.detail).not.toMatch(/Golem Lord Argelmach/);
});

it.each([[8846, 142145, 182, 250], [2771, 1732, 186, 65]])(
  "uses gathering nodes for item %i only at the required profession rank", (item, object, skill, rank) => {
    const point = catalog.objects[object].locations[0];
    const objective = { i: 1, type: "item", target: item, name: null, text: null, amount: 1, locations: [
      { ...point, source: "object", sourceId: object },
    ] };
    const usable = (value: number) => eligibleItemLocations(catalog, objective, 60, "solo", 55, 2, [],
      undefined, [], value ? [{ id: skill, name: "Gathering", skill: value, max: 300 }] : []);
    expect(usable(0).some(p => p.source === "object" && p.sourceId === object)).toBe(false);
    expect(usable(rank - 1).some(p => p.source === "object" && p.sourceId === object)).toBe(false);
    expect(usable(rank).some(p => p.source === "object" && p.sourceId === object)).toBe(true);
  });

it("preserves alternative herb drops and quest plants that anyone can pick", () => {
  const opts = (item: number) => eligibleItemLocations(catalog, { i: 1, type: "item", target: item, name: null,
    text: null, amount: 1, locations: [] }, 60, "solo", 55, 2, []);
  expect(opts(8846).some(p => p.source === "npc")).toBe(true);
  expect(opts(5339).some(p => p.source === "object" && p.sourceId === 13891)).toBe(true);
});

it("does not award a Zul'Gurub delivery of an Arcanum earned in Dire Maul until supplied", async () => {
  const profile = { reputations: [{ id: 270, name: "Zandalar Tribe", standing: 6, min: 9000, value: 9000, max: 21000 }] };
  const missing = await route(9208, 1977, 59, profile);
  expect(missing.some(s => s.kind === "turnin" && s.questId === 9208)).toBe(false);
  const carried = await route(9208, 1977, 59, { ...profile, bagItems: { 18331: 1 } });
  expect(carried.some(s => s.kind === "turnin" && s.questId === 9208)).toBe(true);
});

it("retains an explicitly documented instance objective without a floor pin", async () => {
  expect((await route(96800, 796, 38, { race: 1 })).some(s => s.kind === "turnin" && s.questId === 96800)).toBe(true);
});

it("withholds Fire Tar when its verified Barrens drops are excluded and only a map association remains", () => {
  const fireTar = catalog.questById.get(1525)!.objectives.find(o => o.target === 5026)!;
  expect(eligibleItemLocations(catalog, fireTar, 60, "solo", 12, 2, []).some(p => p.zone === 17)).toBe(true);
  expect(eligibleItemLocations(catalog, fireTar, 60, "solo", 12, 2, [17])).toEqual([]);
});

it("accepts the three explicitly documented search locations for Glyph Chasing", () => {
  for (const objective of catalog.questById.get(8309)!.objectives) {
    expect(eligibleItemLocations(catalog, objective, 60, "solo", 60, 2, [])).toEqual(objective.locations);
  }
});

it("honors excluded hand-in zones for fresh and already-ready cross-zone deliveries", async () => {
  const quest = catalog.questById.get(109)!;
  const data = { ...catalog, quests: [quest], questById: new Map([[109, quest]]), dungeons: [], mobReputation: [], repeatables: [] };
  for (const held of [false, true]) {
    const character = { ...emptyCharacter(1, 1, 10), zone: held ? 40 : 12, x: 42, y: 65,
      questLog: held ? [{ questId: 109, title: quest.name, readyForTurnIn: true }] : [] };
    const prefs = defaultPreferences(11);
    const allowed = await planRoute(data, { character, preferences: prefs });
    expect(allowed.steps.some(s => s.questId === 109 && s.kind === "turnin")).toBe(true);
    const blocked = await planRoute(data, { character, preferences: { ...prefs, excludedZones: [40] } });
    expect(blocked.steps.some(s => s.questId === 109)).toBe(false);
  }
});

it("uses the matching Valanaar recipient for the head and preserves the two different Fillion spawns", () => {
  const scholar = catalog.questById.get(92850)!;
  expect(scholar.start).toMatchObject({ id: 253284, zone: 16593 });
  expect(scholar.end).toMatchObject({ id: 253285, zone: 16593 });
  expect(scholar.end!.x! - scholar.start!.x!).toBeGreaterThan(10);
});
