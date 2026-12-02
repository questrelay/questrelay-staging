import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { eligibleItemLocations } from "./combat";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function route(id: number, race: number, overrides: Partial<CharacterProfile> = {}) {
  const quest = world.questById.get(id)!;
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(race, quest.classes ? 7 : 1, Math.min(60, quest.level + 5)),
    zone: quest.start!.zone!, x: quest.start!.x!, y: quest.start!.y!, questsDone: [...quest.preAll, ...quest.preAny], ...overrides };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(character.level + 1), allowGroupQuests: true } });
  return decodeGuide(encodeGuide(guide)).steps.filter(step => step.questId === id);
}

it.each([[95986, 1, 259352, 95984], [96105, 2, 258031, 96104]])(
  "uses the supplied call on the hill after the beak delivery for quest %i", async (id, race, npc, pre) => {
    expect(world.questById.get(id)).toMatchObject({ preAll: [pre], start: { id: npc }, end: { id: npc },
      itemOnAccept: 271779, minLevel: 36, xp: 3300 });
    const steps = await route(id, race);
    expect(steps.map(step => step.kind)).toEqual(["accept", "collect", "turnin"]);
    expect(steps[1]).toMatchObject({ x: 59.6, y: 53.4, npcId: 263315 });
    expect(steps[1].title).toMatch(/Tallstrider Call.*Ombassa/);
    expect(await route(id, race, { questsDone: [] })).toEqual([]);
    expect(await route(id, race === 1 ? 2 : 1)).toEqual([]);
    const carried = { questLog: [{ questId: id, title: "King of the Wild Plains" }] };
    expect(await route(id, race, { ...carried, bagItems: {} })).toEqual([]);
    expect((await route(id, race, { ...carried, bagItems: { 271779: 1, 281052: 1 } })).map(s => s.kind)).toEqual(["turnin"]);
  },
);

it.each([[79366, 2], [96135, 95]])("summons the final Tempest at the steam-pool rune for shaman quest %i", async (id, race) => {
  expect(world.questById.get(id)!.objectives[0]).toMatchObject({ requiredTool: 268582 });
  const steps = await route(id, race, { questLog: [{ questId: id, title: "Heed My Call" }], bagItems: { 268582: 1 } });
  const ritual = steps.find(s => s.kind === "collect")!;
  expect(ritual).toMatchObject({ zone: 400, x: 36.6, y: 39, npcId: 216474 });
  expect(ritual.title + " " + ritual.detail).toMatch(/steam pools.*waves.*Ravaging Tempest/i);
});

it("uses Kuramaa's Stump to start the sprite encounter", async () => {
  const steps = await route(97245, 96, { questLog: [{ questId: 97245, title: "Call of Fire" }] });
  expect(steps.find(s => s.kind === "collect")).toMatchObject({ x: 42.35, y: 68.82, npcId: 268605 });
  expect(steps.find(s => s.kind === "collect")?.title).toMatch(/stump/i);
  for (const npc of [263315, 268605, 216474]) expect(world.npcs[npc].requiresSummon).toBe(true);
});

it("recovers Resaan's heirloom by interacting with his body", async () => {
  const steps = await route(94897, 96);
  const collect = steps.find(s => s.kind === "collect")!;
  expect(collect).toMatchObject({ npcId: 259013, x: 57.05, y: 29.35 });
  expect(collect.detail + " " + collect.title).toMatch(/body|retrieve the heirloom/i);
  expect(collect.xp ?? 0).toBe(0);
  expect(world.items[266434].sources.some(s => s.type === "npc" && s.id === 259013)).toBe(false);
});

it.each([
  { id: 94842, race: 3, item: 266157, npc: 258588, mapped: [56.38, 45.81],
    unlocatedDrops: [[53.76, 81.36], [42.13, 65.96], [43.75, 60.32], [43.29, 53.62]] },
  { id: 93788, race: 2, item: 263972, npc: 256434, mapped: [42.7, 57.91],
    unlocatedDrops: [[37.63, 66.69], [41.9, 64.93], [37.41, 60.37]] },
  { id: 95913, race: 3, item: 271432, npc: 259267, mapped: [52.4, 80.4],
    unlocatedDrops: [[54.56, 89.26]] },
])("routes quest $id to the mapped creature when only some corpse windows contained its item", async ({ id, race, item, npc, mapped, unlocatedDrops }) => {
  const quest = world.questById.get(id)!;
  const objective = quest.objectives.find(o => o.target === item)!;
  for (const [x, y] of unlocatedDrops) {
    expect(objective.locations).not.toContainEqual(expect.objectContaining({ sourceId: npc, x, y }));
  }
  const bagItems = Object.fromEntries(quest.objectives.filter(o => o.type === "item" && o.target !== item)
    .map(o => [o.target!, o.amount]));
  const [x, y] = unlocatedDrops[0];
  const farm = (await route(id, race, { zone: 16591, x, y, bagItems, questLog: [{ questId: id, title: quest.name }] }))
    .find(step => step.kind === "collect");
  expect(farm).toMatchObject({ zone: 16591, x: mapped[0], y: mapped[1], npcId: npc });
  expect(farm?.title).toContain(world.items[item].name);
});

it.each([
  [98298, 5, 280375, 1924, 130, 58.83, 41.86],
  [79361, 2, 274047, 4654, 405, 36.54, 61.23],
  [92515, 95, 252670, 251245, 16593, 40.14, 45.81],
  [92515, 96, 252670, 251245, 16593, 40.14, 45.81],
] as const)("considers the witnessed stop and exports a usable farm for quest %i and race %i", async (id, race, item, npc, zone, x, y) => {
  const quest = world.questById.get(id)!;
  const objective = quest.objectives.find(o => o.target === item)!;
  const candidates = eligibleItemLocations(world, objective, quest.level + 5, "group", quest.level, race, []);
  expect(candidates).toContainEqual(expect.objectContaining({ zone, x, y, sourceId: npc }));
  const bagItems = Object.fromEntries(quest.objectives.filter(o => o.type === "item" && o.target !== item)
    .map(o => [o.target!, o.amount]));
  // One more drop lets a nearby witnessed individual compete fairly with a
  // larger known camp that can remain preferable for a full stack.
  bagItems[item] = objective.amount - 1;
  const steps = await route(id, race, { zone, x, y, bagItems, questLog: [{ questId: id, title: quest.name }] });
  const collect = steps.find(step => step.kind === "collect")!;
  // Prideclaw and Maraudine Scout also have measured, well-populated camps.
  const selected = id === 92515 ? { x: 44.17, y: 39.57 } : id === 79361 ? { x: 33.73, y: 55.75 } : { x, y };
  expect(collect).toMatchObject({ zone, ...selected });
  expect(collect.title).toContain(world.items[item].name);
  expect(collect.detail).toContain(world.npcs[npc].name);
  expect(world.npcs[npc].locations.find(p => p.x === x && p.y === y)).toEqual({ zone, area: zone, x, y });
});
