import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  data = await loadDataset();
});
afterAll(() => vi.unstubAllGlobals());

async function fromGround(id: number, level: number, zone: number, x: number, y: number) {
  const quest = data.questById.get(id)!;
  const quests = [quest];
  const world = { ...data, quests, questById: new Map([[id, quest]]), children: new Map(), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 1, level), zone, x, y,
    questsDone: [...quest.preAll, ...quest.preAny], moneyCopper: 100_000 };
  return (await planRoute(world, { character, preferences: { ...defaultPreferences(Math.min(60, level + 1)), allowGroupQuests: true } })).steps;
}

it("can walk from Goldshire to Theocritus and from Auberdine's town path to the dock and wanted poster", async () => {
  for (const [id, level, zone, x, y] of [[94, 21, 12, 42.1, 65.9], [963, 16, 148, 37.32, 43.64], [4740, 18, 148, 37.32, 43.64]]) {
    const steps = await fromGround(id, level, zone, x, y);
    const giver = steps.find(s => s.questId === id && s.kind === "accept");
    expect(giver, "pickup for " + id).toBeDefined();
    expect(giver?.detail).toMatch(id === 94 ? /ramps.*top floor/i : id === 963 ? /dock/i : /poster.*inn/i);
    expect(steps.some(s => s.questId === id && s.kind === "turnin")).toBe(true);
  }
  expect(data.npcs[313]?.locations[0].z).toBe(99);
});

it("sends players through Shadow Hold for its quest contacts and offers an actual outer-tunnel Blood Red Key source", async () => {
  for (const id of [5202, 5385]) {
    const steps = await fromGround(id, 55, 361, 36.21, 55.47);
    const start = steps.find(s => s.questId === id && s.kind === "accept");
    expect(start?.detail).toMatch(/Shadow Hold/i);
    expect(steps.some(s => s.questId === id && s.kind === "turnin")).toBe(true);
  }
  const key = data.questById.get(5202)!.start!;
  expect(key.locations).toContainEqual(expect.objectContaining({ sourceId: 7118, x: 36.07, y: 56.46, z: 325 }));
  expect(data.npcs[11020].locations[0].z).toBe(289);
});

it("compares the onward walk before choosing a source for a direct item delivery", async () => {
  const original = data.questById.get(5202)!;
  const near = { zone: 361, x: 38.5, y: 50.4, source: "npc", sourceId: 7118, chance: 1 };
  const accessible = { ...near, x: 35.4, y: 58.9 };
  const end = original.end!.locations[0];
  const quest = { ...original, start: { ...original.start!, locations: [near, accessible] } };
  const world: Dataset = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    dungeons: [], repeatables: [], mobReputation: [], flightPoints: [], flightById: new Map(), flightByZone: new Map(),
    items: { ...data.items, 13140: { ...data.items[13140], sources: [] } },
    terrain: { distance: (from, to) => from.x === near.x && to.x === end.x ? Infinity : Math.abs(from.x - to.x) * 50, path: () => undefined } };
  const guide = await planRoute(world, { character: { ...emptyCharacter(6, 7, 57), zone: 361, x: 38.6, y: 50.4 },
    preferences: defaultPreferences(58) });
  expect(guide.steps.find(s => s.questId === 5202 && s.kind === "accept")).toMatchObject({ x: accessible.x, y: accessible.y });
  expect(guide.steps.some(s => s.questId === 5202 && s.kind === "turnin")).toBe(true);
});

it("boards the Mazthoril cave rune to reach Haleh's summit from Everlook", async () => {
  const steps = await fromGround(5161, 59, 618, 61.2, 38.4);
  const boarding = steps.findIndex(s => s.kind === "transport" && /Haleh/i.test(s.title));
  expect(boarding).toBeGreaterThan(-1);
  expect(steps[boarding]).toMatchObject({ x: 52.65, y: 55.78, arrival: { x: 54.44, y: 51.25 } });
  expect(steps.findIndex(s => s.questId === 5161 && s.kind === "turnin")).toBeGreaterThan(boarding);
  expect(data.terrain?.distance(data.flightById.get(-176164)!, data.flightById.get(-176165)!)).toBe(Infinity);
});

it("places the Scarshield Quartermaster outside the Spire portal in Blackrock Mountain", () => {
  const quest = data.questById.get(7761)!;
  expect(quest.start?.locations).toEqual([expect.objectContaining({ zone: 46, x: 34.94, y: 27.86, sourceId: 9046 })]);
  expect(quest.start?.instruction).toMatch(/hallway.*Blackrock Spire/i);
  expect(data.npcs[9046].locations.map(p => p.zone)).toEqual([46]);
});
