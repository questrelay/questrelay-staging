import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide, parseProfile } from "./addon";
import { loadDataset } from "./data";
import { applyProfile, createProgress, defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

const chain = [8552, 8553, 8554, 619];
async function generate(ids: number[], profile: Partial<CharacterProfile> = {}) {
  const quests = ids.map(id => data.questById.get(id)!);
  const world = { ...data, quests, questById: new Map(quests.map(q => [q.id, q])),
    dungeons: [], mobReputation: [], repeatables: [] };
  const character = { ...emptyCharacter(6, 1, 55), zone: 33, x: 26.7, y: 73.6, ...profile };
  return planRoute(world, { character, preferences: defaultPreferences(character.level + 1) });
}

async function steps(ids: number[], profile: Partial<CharacterProfile> = {}) {
  const guide = await generate(ids, profile);
  return decodeGuide(encodeGuide(guide)).steps.filter(s => s.questId && ids.includes(s.questId));
}

it("obtains a missing candle at Gunther's crate before lighting the table and killing Lillith", async () => {
  const ids = [409, 410, 431];
  const profile = { race: 5, level: 12, zone: 85, x: 68.2, y: 41.92, questsDone: [366] };
  const route = await steps(ids, profile);
  expect(route.map(s => [s.questId, s.kind])).toEqual([
    [409, "accept"], [431, "turnin"], [410, "turnin"], [409, "kill"], [409, "turnin"],
  ]);
  expect(route[1]).toMatchObject({ x: 68.16, y: 42.02 });
  expect(route[1].detail).toMatch(/Crate of Candles/);
  expect(route[2]).toMatchObject({ x: 66.64, y: 44.88 });

  const active = { ...profile, questsDone: [366, 431, 410], questLog: [{ questId: 409, title: "Proving Allegiance" }] };
  const retry = await steps(ids, active);
  expect(retry.map(s => [s.questId, s.kind])).toEqual([[431, "turnin"], [410, "turnin"], [409, "kill"], [409, "turnin"]]);
  const carried = await steps(ids, { ...active, bagItems: { 3080: 1 } });
  expect(carried.map(s => [s.questId, s.kind])).toEqual([[410, "turnin"], [409, "kill"], [409, "turnin"]]);
  const ready = await steps(ids, { ...active, questLog: [{ ...active.questLog[0], readyForTurnIn: true }] });
  expect(ready.map(s => [s.questId, s.kind])).toEqual([[409, "turnin"]]);
});

it("starts with Mok'rash's sash and offers the bait after Sprogger gives Facing Negolash", async () => {
  const route = await steps(chain);
  expect(route.map(s => [s.questId, s.kind])).toEqual([
    [8552, "accept"], [8552, "turnin"], [8553, "accept"], [8553, "turnin"], [8554, "accept"],
    [619, "collect"], [619, "collect"], [619, "turnin"], [8554, "collect"], [8554, "turnin"],
  ]);
  expect(route[0]).toMatchObject({ sourceItem: 3985, npcId: 1493 });
  expect(route[4]).toMatchObject({ npcId: 2594 });
  const shopping = route.flatMap(s => s.shoppingItem ? [s.shoppingItem] : []);
  expect(shopping).toHaveLength(2);
  expect(shopping).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 4457, quantity: 10, bagTarget: 10 }),
    expect.objectContaining({ id: 4595, bagTarget: 5 }),
  ]));
  expect(route[7]).toMatchObject({ zone: 33, x: 32.48, y: 81.98 });
  expect(route[7].xp ?? 0).toBe(0);
  expect(route[7].detail).toMatch(/lifeboat/i);
  expect(route[8]).toMatchObject({ npcId: 1494, minCombatLevel: 55 });
  expect(route[8].objectiveRefs).toEqual([{ questId: 8554, index: 1, name: "Smotts' Cutlass" }]);
  expect(route[8].title).toMatch(/Negolash/);
  expect(route[9].npcId).toBe(2500);
});

it("buys only the missing bait and lets a ready or already-looted character hand in directly", async () => {
  const parent = { questId: 8554, title: "Facing Negolash" };
  const profile = { questLog: [parent], questsDone: [8552, 8553, 619] };
  const partial = await steps([619, 8554], { ...profile, bagItems: { 4457: 8, 4595: 5 } });
  expect(partial.map(s => [s.questId, s.kind])).toEqual([
    [619, "collect"], [619, "turnin"], [8554, "collect"], [8554, "turnin"],
  ]);
  expect(partial[0].shoppingItem).toMatchObject({ id: 4457, quantity: 2, bagTarget: 10 });
  for (const ready of [{ bagItems: { 3935: 1 } }, { questLog: [{ ...parent, readyForTurnIn: true }] }]) {
    const route = await steps([619, 8554], { ...profile, ...ready });
    expect(route.map(s => [s.questId, s.kind]), JSON.stringify(ready)).toEqual([[8554, "turnin"]]);
  }
});

it("uses a synced active parent and carried bait even without its pickup history", async () => {
  const route = await steps([619, 8554], {
    questsDone: [], questLog: [{ questId: 8554, title: "Facing Negolash" }],
    bagItems: { 4457: 10, 4595: 5 },
  });
  expect(route.map(s => [s.questId, s.kind])).toEqual([[619, "turnin"], [8554, "collect"], [8554, "turnin"]]);
});

it("recognizes the older completed Captain's Cutlass ID when starting Facing Negolash", async () => {
  const route = await steps([8554, 619], { questsDone: [615], bagItems: { 4457: 10, 4595: 5 } });
  expect(route.map(s => [s.questId, s.kind])).toEqual([
    [8554, "accept"], [619, "turnin"], [8554, "collect"], [8554, "turnin"],
  ]);
});

it("syncs a repeatable offering from the current parent's progress", async () => {
  const profile = { ...emptyCharacter(6, 1, 55), questsDone: [619],
    questLog: [{ questId: 8554, title: "Facing Negolash", readyForTurnIn: false }] };
  const guide = await generate(chain, profile);
  const offerings = guide.steps.filter(s => s.questId === 619).map(s => s.id);
  expect(offerings).toHaveLength(3);
  const progress = createProgress(guide);
  const synced = applyProfile(data, guide, progress, profile);
  expect(synced.completed.filter(id => offerings.includes(id))).toEqual([]);
  for (const current of [{ ...profile, questLog: [{ ...profile.questLog[0], readyForTurnIn: true }] },
    { ...profile, questsDone: [8554], questLog: [] }]) {
    const updated = applyProfile(data, guide, synced, current);
    expect(updated.completed).toEqual(expect.arrayContaining(offerings));
  }
});

it("identifies older title-only quest log entries by the quest a character could carry", () => {
  const titles = [{ title: "Stranglethorn Fever" }, { title: "Uldaman Reagent Run" },
    { title: "Seal of the Earth" }, { title: "Call of Water" }, { title: "Stranglethorn Fever", questId: 349 }];
  for (const [race, reagentQuest] of [[1, 17], [6, 2202]]) {
    const profile = parseProfile(JSON.stringify({ race, class: 7, questLog: titles }), data);
    expect(profile.questLog.map(q => q.questId)).toEqual([348, reagentQuest, undefined, undefined, 349]);
  }
});

it("withholds the offering without an eligible parent, and incidental drops cannot send anyone to farm the summoned giant", async () => {
  for (const profile of [{}, { questsDone: [8552] }, { questsDone: [8552, 8553, 8554] },
    { level: 47, questsDone: [8552, 8553], questLog: [{ questId: 8554, title: "Facing Negolash" }] }]) {
    expect(await steps([8554, 619], profile)).toEqual([]);
  }
  for (const item of Object.values(data.items)) {
    for (const source of item.sources.filter(s => s.type === "npc" && s.id === 1494)) {
      expect(source.locations, item.name).toEqual([]);
    }
  }
  for (const quest of data.quests.filter(q => q.id !== 8554)) {
    expect(quest.objectives.flatMap(o => o.locations).some(p => p.source === "npc" && p.sourceId === 1494), quest.name).toBe(false);
  }
});

it.each([
  [253, 254, 1, 252, 10, 314, 34],
  [348, 349, 6, 0, 33, 1514, 46],
  [409, 410, 5, 366, 85, 1946, 12],
] as const)("performs the summoning interaction for quest %i before fighting at that site", async (id, helper, race, previous, zone, mob, level) => {
  const suppliers = data.questById.get(id)!.objectives.flatMap(o => o.supplierQuest ?? []);
  const route = await steps([id, helper, ...suppliers], { race, zone, level, questsDone: previous ? [previous] : [] });
  const pickup = route.findIndex(s => s.questId === id && s.kind === "accept");
  const trigger = route.findIndex(s => s.questId === helper && s.kind === "turnin");
  const fight = route.findIndex(s => s.questId === id && s.npcId === mob);
  expect(pickup).toBeGreaterThanOrEqual(0);
  expect(trigger).toBeGreaterThan(pickup);
  expect(fight).toBeGreaterThan(trigger);
  expect(route[fight]).toMatchObject({ zone, x: route[trigger].x, y: route[trigger].y });
  expect(route.at(-1)).toMatchObject({ questId: id, kind: "turnin" });
  expect(route.some(s => s.questId === helper && s.kind === "accept")).toBe(false);
});

it.each([[717, 779, 1, 732], [793, 795, 6, 782]] as const)(
  "gathers the three runestones and opens the seal once for both dragons in quest %i", async (id, helper, race, previous) => {
    const character = { race, zone: 3, questsDone: [previous] };
    const route = await steps([id, helper], character);
    expect(route.filter(s => s.questId === helper && s.kind === "collect")).toHaveLength(3);
    const seals = route.filter(s => s.questId === helper && s.kind === "turnin");
    expect(seals).toHaveLength(1);
    const fights = route.filter(s => s.questId === id && [2757, 2759].includes(s.npcId ?? 0));
    expect(fights).toHaveLength(2);
    for (const fight of fights) {
      expect(route.indexOf(fight)).toBeGreaterThan(route.indexOf(seals[0]));
      expect(fight).toMatchObject({ zone: 3, x: seals[0].x, y: seals[0].y, minCombatLevel: 53 });
    }
    const partial = await steps([id, helper], { ...character, bagItems: { 4615: 1, 4844: 1 } });
    expect(partial.filter(s => s.questId === helper && s.kind === "collect")).toHaveLength(2);
    expect(partial.filter(s => s.questId === helper && s.kind === "turnin")).toHaveLength(1);
    expect(partial.filter(s => s.npcId === 2757)).toEqual([]);
    expect(partial.some(s => s.npcId === 2759)).toBe(true);
  },
);
