import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { eligibleItemLocations, questStarterObjective } from "./combat";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function run(id: number, dungeonId: number, level: number, profile: Partial<CharacterProfile> = {}, additional: number[] = []) {
  const quest = world.questById.get(id)!;
  const quests = [quest, ...additional.map(q => world.questById.get(q)!)];
  const dungeon = { ...world.dungeonById.get(dungeonId)!, quests: [id, ...additional] };
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [dungeon],
    dungeonById: new Map([[dungeonId, dungeon]]), mobReputation: [], repeatables: [] };
  const character = { ...emptyCharacter(2, 3, level), zone: dungeon.entrance.zone!, x: dungeon.entrance.x!, y: dungeon.entrance.y!,
    questsDone: [...quest.preAll, ...quest.preAny], bagItems: {}, ...profile };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(Math.min(60, level + 1)),
    dungeons: [dungeonId], mandatoryDungeons: [dungeonId] } });
  return decodeGuide(encodeGuide(guide)).steps;
}

it.each([1, 2])("collects the gopher supplies in Ratchet before running Razorfen Kraul, race %i", async race => {
  const steps = await run(1221, 491, 29, { race });
  const entry = steps.findIndex(s => s.kind === "dungeon");
  const supplies = steps.map((s, index) => ({ s, index })).filter(({ s }) => s.questId === 1221 && s.kind === "collect");
  expect(supplies).toHaveLength(3);
  expect(supplies.every(({ s, index }) => index < entry && s.zone === 17)).toBe(true);
  expect(steps[entry].detail).toMatch(/Crate With Holes.*gopher.*Command Stick.*dig/i);
  expect(steps.findIndex(s => s.kind === "turnin" && s.questId === 1221)).toBeGreaterThan(entry);
  const carried = await run(1221, 491, 29, { race, questLog: [{ questId: 1221, title: "Blueleaf Tubers" }], bagItems: { 5880: 1, 6684: 1 } });
  expect(carried.filter(s => s.kind === "collect" && s.questId === 1221).map(s => s.title)).toEqual(["Collect Snufflenose Owner's Manual"]);
  expect(carried.find(s => s.kind === "dungeon")?.detail).toMatch(/gopher/i);
});

it("opens Majordomo's cache after the raid encounter and accepts the quest if the hunter receives the leaf", async () => {
  const steps = await run(7632, 2717, 60);
  const raid = steps.findIndex(s => s.kind === "dungeon");
  const accept = steps.findIndex(s => s.kind === "accept" && s.questId === 7632);
  expect(raid).toBeGreaterThanOrEqual(0);
  expect(steps[raid].detail).toMatch(/Majordomo Executus.*surrender/i);
  expect(steps[raid].questRewards?.some(r => r.id === 7632) ?? false).toBe(false);
  expect(accept).toBeGreaterThan(raid);
  expect(steps[accept].detail).toMatch(/if.*Ancient Petrified Leaf.*raid reset/i);
  expect(steps.findIndex(s => s.questId === 7632 && s.kind === "turnin")).toBeGreaterThan(accept);
  const held = await run(7632, 2717, 60, { bagItems: { 18703: 1 }, zone: 361, x: 47.78, y: 24.08 });
  expect(held.find(s => s.questId === 7632 && s.kind === "accept")?.detail).toMatch(/in your bags/);
  expect(held.findIndex(s => s.questId === 7632 && s.kind === "turnin")).toBeLessThan(held.findIndex(s => s.kind === "dungeon"));
  expect(held.find(s => s.kind === "dungeon")?.questRewards?.some(r => r.id === 7632) ?? false).toBe(false);
});

it("uses the Ogre Tannin Basket and Molten Core mobs independently of their event caches", async () => {
  for (const id of [5518, 5519]) {
    const objective = world.questById.get(id)!.objectives.find(o => o.target === 18240)!;
    const dungeon = world.dungeonById.get(10022)!;
    const points = eligibleItemLocations(world, objective, 60, "dungeon", 60, 2, [], { dungeon, outdoor: "solo" });
    expect([...new Set(points.map(p => p.sourceId))]).toEqual([179499]);
  }
  const goggles = world.questById.get(8578)!.objectives[0];
  const dungeon = world.dungeonById.get(2717)!;
  const scope = { dungeon, outdoor: "group" as const };
  const points = eligibleItemLocations(world, goggles, 60, "dungeon", 60, 2, [], scope);
  expect(points.some(p => p.source === "npc")).toBe(true);
  expect(points.some(p => p.sourceId === 179703)).toBe(false);
  const leaf = questStarterObjective(world.questById.get(7632)!)!;
  expect(eligibleItemLocations(world, leaf, 60, "solo", 60, 2, [])).toEqual([]);
  expect(eligibleItemLocations(world, leaf, 60, "dungeon", 60, 2, [], scope).map(p => p.sourceId)).toEqual([179703]);
  const steps = await run(8578, 2717, 60, { reputations: [{ id: 910, name: "Brood of Nozdormu", standing: 4, value: 0, min: 0, max: 3000 }] });
  expect(steps.find(s => s.kind === "dungeon")?.detail).toMatch(/Molten Giants.*Lava Annihilators.*Goggles/);
  expect(steps.at(-1)).toMatchObject({ kind: "turnin", questId: 8578 });
});

it.each([[5525, 5518], [7429, 5519]])("hands the suit to Knot before quest %i frees him", async (free, suit) => {
  const profile = { bagItems: { 14048: 4, 8170: 8, 14341: 2, 18250: 1 }, questsDone: free === 7429 ? [5525, 5518] : [] };
  const steps = await run(free, 10022, 60, profile, [suit]);
  expect(steps.find(s => s.kind === "dungeon")?.detail).toMatch(/Ogre Tannin Basket/);
  expect(steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([suit, free]);
});

it.each([9200, 9202])("does not send potion writ %i to the locked Gordok Tribute", id => {
  const objective = world.questById.get(id)!.objectives[0];
  const dungeon = world.dungeonById.get(10022)!;
  expect(world.items[objective.target!].sources.some(s => s.type === "object" && s.id === 179564)).toBe(true);
  const points = eligibleItemLocations(world, objective, 60, "dungeon", 60, 2, [], { dungeon, outdoor: "solo" });
  expect(points.some(p => p.source === "object" && p.sourceId === 179564)).toBe(false);
  expect(points.some(p => p.source === "npc")).toBe(true);
});
