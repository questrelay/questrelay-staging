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

it.each([[92458, 1, 251961, 246020], [96984, 2, 251961, 246020], [96988, 2, 275997, 246664]])(
  "routes quest %i into the City of Dalaran for dungeon loot", async (id, race, item, npc) => {
    const q = world.questById.get(id)!;
    const objective = q.objectives[0];
    const dungeon = world.dungeonById.get(16544)!;
    const source = world.items[item].sources.find(s => s.id === npc)!;
    expect(world.npcs[npc].zone).toBe(dungeon.id);
    expect(world.npcs[npc].locations.every(p => p.area === dungeon.id)).toBe(true);
    expect(source.locations).toEqual([expect.objectContaining({ ...dungeon.entrance, area: dungeon.id, instanceEntrance: true })]);
    expect(eligibleItemLocations(world, objective, 60, "group", q.level, race, [])).toEqual([]);
    expect(eligibleItemLocations(world, objective, 40, "dungeon", q.level, race, [], { dungeon, outdoor: "group" })
      .some(p => p.sourceId === npc)).toBe(true);
    const steps = await run(id, dungeon.id, 35, { race, questLog: [{ questId: id, title: q.name }] });
    const entry = steps.findIndex(s => s.kind === "dungeon");
    expect(entry).toBeGreaterThanOrEqual(0);
    expect(steps[entry].detail).toContain(npc === 246664 ? "Fragmented Sentries" : world.npcs[npc].name);
    expect(steps.findIndex(s => s.kind === "turnin" && s.questId === id)).toBeGreaterThan(entry);
    expect(steps.filter(s => s.questId === id && s.kind === "collect")).toHaveLength(0);
  },
);

it("keeps Dalaran monster and gathering tasks inside the instance, while Modera meets the player outside", () => {
  for (const id of [92456, 92457, 92489, 96986, 96987]) {
    const q = world.questById.get(id)!;
    for (const objective of q.objectives) {
      expect(objective.instanceArea).toBe(16544);
      expect(objective.locations.every(p => p.area === 16544)).toBe(true);
    }
  }
  expect(world.questById.get(92457)!.end?.locations).toContainEqual(expect.objectContaining({ zone: 130 }));
});

it.each([[96403, 16919, 15, "Dwarven Heirlooms"], [95646, 16732, 32, "Highland Horror"]] as const)(
  "collects quest %i materials inside its selected dungeon", async (id, area, level, target) => {
    const q = world.questById.get(id)!;
    const dungeon = world.dungeonById.get(area)!;
    const objective = q.objectives[0];
    expect(world.items[objective.target!].sources.some(s => s.locations?.some(p => p.area === (id === 96403 ? 28 : 11)))).toBe(true);
    expect(eligibleItemLocations(world, objective, 60, "group", q.level, 1, [])).toEqual([]);
    const candidates = eligibleItemLocations(world, objective, 60, "dungeon", q.level, 1, [], { dungeon, outdoor: "group" });
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.every(p => p.instanceEntrance && p.area === area)).toBe(true);
    const steps = await run(q.id, dungeon.id, level, { race: 1, questLog: [{ questId: q.id, title: q.name }] });
    expect(steps.find(s => s.kind === "dungeon")?.detail).toContain(target);
    expect(steps.some(s => s.kind === "collect" && s.questId === q.id)).toBe(false);
    const held = await run(q.id, dungeon.id, level, { race: 1, questLog: [{ questId: q.id, title: q.name }],
      bagItems: { [objective.target!]: objective.amount }, zone: q.end!.zone!, x: q.end!.x!, y: q.end!.y! });
    expect(held[0]).toMatchObject({ kind: "turnin", questId: q.id });
  },
);
