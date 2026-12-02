import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { decodeGuide, encodeGuide, guideToLua } from "./addon";
import { applyProfile, createProgress, defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { applyPlanningOverrides } from "./planningOverrides";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function regionalGuide(id: number, changes: Partial<CharacterProfile> = {}) {
  const quest = world.questById.get(id)!;
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]),
    children: new Map(), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 1, 49), zone: 16591, x: 66.63, y: 81.08,
    ...changes };
  const route = await planRoute(data, { character, preferences: {
    ...defaultPreferences(character.level + 1), allowGroupQuests: true } });
  if (id === 94888 && route.steps.some(step => step.shoppingItem?.id === 265821)) {
    expect(guideToLua([route], route.id)).toContain("perObjectiveCredit=1");
  }
  return route;
}

async function steps(id: number, changes: Partial<CharacterProfile> = {}) {
  const route = await regionalGuide(id, changes);
  return decodeGuide(encodeGuide(route)).steps.filter(step => step.questId === id);
}

it("syncs consumed scout keys from the active rescue in both current and older guides", async () => {
  const id = 94888;
  const character = { ...emptyCharacter(1, 1, 49), zone: 16591, x: 30.65, y: 49.02, questsDone: [94886] };
  const guide = await regionalGuide(id, character);
  const index = guide.steps.findIndex(s => s.shoppingItem?.id === 265821);
  expect(index).toBeGreaterThanOrEqual(0);
  const step = guide.steps[index];
  const progress = { ...createProgress(guide), currentStepId: step.id, completed: guide.steps.slice(0, index).map(s => s.id) };
  const synced = (text: string, done: boolean, keys: number) => applyProfile(world, guide, progress, { ...character,
    source: "addon", bagItems: { 265821: keys }, questLog: [{ questId: id, title: "No Soldier Left Behind",
      objectives: [{ text, done }] }] }).completed.includes(step.id);
  for (const perObjectiveCredit of [1, undefined]) {
    step.shoppingItem = { ...step.shoppingItem!, perObjectiveCredit };
    expect(synced("3/5 Farholde Scouts rescued", false, 1)).toBe(false);
    expect(synced("3/5 Farholde Scouts rescued", false, 2)).toBe(true);
    expect(synced("5/5 Farholde Scouts rescued", true, 0)).toBe(true);
    expect(synced("3/5 Unrelated objective", false, 2)).toBe(false);
  }
});

it("reads and hands in the same field log with a level-eligible Alliance character", async () => {
  expect(world.questById.get(94885)?.start).toMatchObject({ type: "item", id: 266427 });
  expect((await steps(94885, { bagItems: { 266427: 1 } })).map(s => s.kind)).toEqual(["accept", "turnin"]);
  const fresh = await steps(94885, { zone: 16591, x: 46.44, y: 52.78 });
  expect(fresh.find(s => s.kind === "accept")).toMatchObject({ npcId: 256798, zone: 16591, sourceItem: 266427 });
  expect(fresh.filter(s => s.kind === "turnin")).toHaveLength(1);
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

it("collects the pages from Sunnyglade's ruined houses and skips copies in the bags", async () => {
  const id = 94879;
  const quest = world.questById.get(id)!;
  expect(quest.objectives[0].locations).toHaveLength(5);
  expect(quest.objectives[0].locations.every(p => p.sourceId === 623246 && p.zone === 16591)).toBe(true);
  const actions = await steps(id, { x: 45.43, y: 55.91, bagItems: { 266424: 2 } });
  const collect = actions.find(s => s.kind === "collect");
  expect(collect?.title + " " + collect?.detail).toMatch(/Twilight Page/i);
  expect(collect?.title).toMatch(/×3/);
  for (const site of quest.objectives[0].locations)
    expect(collect?.detail).toContain(`(${site.x.toFixed(2)}, ${site.y.toFixed(2)})`);
  expect((await steps(id, { bagItems: { 266424: 5 } })).map(s => s.kind)).toEqual(["accept", "turnin"]);
});

it("loots missing keys before opening Alliance cages and uses remaining scout progress", async () => {
  const id = 94888;
  expect(await steps(id)).toEqual([]);
  const changes = { questsDone: [94886], zone: 16591, x: 30.65, y: 49.02 };
  const actions = await steps(id, changes);
  const key = actions.find(s => s.kind === "collect" && s.shoppingItem?.id === 265821);
  expect(key).toMatchObject({ zone: 16591, npcId: 256799, shoppingItem: { bagTarget: 5, perObjectiveCredit: 1 } });
  const rescue = actions.find(s => /Free Farholde Scouts/.test(s.title))!;
  expect(actions.indexOf(key!)).toBeLessThan(actions.indexOf(rescue));
  expect(rescue.zone).toBe(16591);
  expect([[29.24, 45.37], [26.9, 48]]).toContainEqual([rescue.x, rescue.y]);
  const partial = await steps(id, { ...changes, bagItems: { 265821: 2 }, questLog: [
    { title: "No Soldier Left Behind", questId: id, objectives: [{ text: "3/5 Farholde Scouts rescued", done: false }] }] });
  expect(partial.some(s => s.shoppingItem?.id === 265821)).toBe(false);
  expect(partial.find(s => /Free Farholde Scouts/.test(s.title))).toBeDefined();
});

it("offers the local druid trainer at Red Rocks and the Skyborne sapta at Windshaper Boro", () => {
  for (const [zone, x, y, npc] of [[215, 33.43, 22.14, 262560], [1638, 76.48, 27.22, 3033]]) {
    const char = { ...emptyCharacter(6, 11, 16), zone, x, y };
    expect(applyPlanningOverrides(world, char).questById.get(6126)?.start).toMatchObject({ id: npc, zone });
  }
  expect(world.questById.get(92467)?.start).toMatchObject({ id: 251374, zone: 16593 });
});
