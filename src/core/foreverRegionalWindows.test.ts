import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { applyPlanningOverrides } from "./planningOverrides";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function steps(id: number, changes: Partial<CharacterProfile> = {}) {
  const quest = world.questById.get(id)!;
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]),
    children: new Map(), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 1, 49), zone: 16591, x: 66.63, y: 81.08,
    ...changes };
  const route = await planRoute(data, { character, preferences: {
    ...defaultPreferences(character.level + 1), allowGroupQuests: true } });
  return route.steps.filter(step => step.questId === id);
}

it("reads and hands in the same field log with a level-eligible Alliance character", async () => {
  expect(world.questById.get(94885)?.start).toMatchObject({ type: "item", id: 266427 });
  expect((await steps(94885, { bagItems: { 266427: 1 } })).map(s => s.kind)).toEqual(["accept", "turnin"]);
  expect(await steps(94885)).toEqual([]);
  expect(await steps(94885, { level: 35, bagItems: { 266427: 1 } })).toEqual([]);
  expect(await steps(94885, { race: 2, bagItems: { 266427: 1 } })).toEqual([]);
});

it("finishes both marshal handoffs at the recorded contact and carries his crest into Stormwind", async () => {
  const saved = await steps(94887, { questsDone: [94885] });
  expect(saved.find(s => s.kind === "turnin")).toMatchObject({ npcId: 257250, x: 26.24, y: 40.74 });
  expect(await steps(94887)).toEqual([]);
  for (const [quest, pre, giver, recipient, zone] of [
    [94892, 94887, 257250, 257558, 16591], [94893, 94892, 257558, 278088, 1519],
  ]) {
    expect(world.questById.get(quest)).toMatchObject({ requiredParcel: 266428, itemOnAccept: 266428 });
    const actions = await steps(quest, { questsDone: [pre] });
    expect(actions.find(s => s.kind === "accept")).toMatchObject({ npcId: giver });
    expect(actions.find(s => s.kind === "turnin")).toMatchObject({ npcId: recipient, zone });
    expect(await steps(quest)).toEqual([]);
  }
});

it("locates the sergeant and preserves the Western Front, rescue and combat prerequisites", async () => {
  expect(world.questById.get(94886)?.preAll).toContain(94879);
  expect(world.questById.get(94889)?.preAll).toContain(94886);
  expect(world.questById.get(94890)?.preAll).toEqual([94888, 94889]);
  expect((await steps(94886, { questsDone: [94879] })).find(s => s.kind === "turnin"))
    .toMatchObject({ npcId: 258023, x: 30.65, y: 49.02 });
  expect(await steps(94890, { questsDone: [94889] })).toEqual([]);
  for (const [id, npc, x, y] of [[94890, 258023, 30.65, 49.02], [94907, 257591, 66.68, 81.09],
    [96015, 258023, 30.65, 49.02], [96063, 263367, 68.18, 48.71], [96105, 258031, 60.52, 47.98]]) {
    const quest = world.questById.get(id);
    for (const contact of [quest?.start, quest?.end]) {
      expect(contact, String(id)).toMatchObject({ id: npc, x, y, zone: 16591 });
    }
  }
});

it("offers the local druid trainer at Red Rocks and the Skyborne sapta at Windshaper Boro", () => {
  for (const [zone, x, y, npc] of [[215, 33.43, 22.14, 262560], [1638, 76.48, 27.22, 3033]]) {
    const char = { ...emptyCharacter(6, 11, 16), zone, x, y };
    expect(applyPlanningOverrides(world, char).questById.get(6126)?.start).toMatchObject({ id: npc, zone });
  }
  expect(world.questById.get(92467)?.start).toMatchObject({ id: 251374, zone: 16593 });
});
