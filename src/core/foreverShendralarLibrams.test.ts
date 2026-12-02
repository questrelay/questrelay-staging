import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let catalog: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { catalog = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function library(questId: number, wing: number, changes: Partial<CharacterProfile> = {}, full = false) {
  const quest = catalog.questById.get(questId)!;
  const dungeons = catalog.dungeons.map(d => ({ ...d, quests: d.quests.filter(id => id === questId) }));
  const world = full ? catalog : { ...catalog, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(), dungeons,
    dungeonById: new Map(dungeons.map(d => [d.id, d])), repeatables: catalog.repeatables.filter(r => r.id === questId), mobReputation: [] };
  const bagItems = { ...Object.fromEntries(quest.objectives.map(o => [o.target!, o.amount])), 18249: 1, ...changes.bagItems };
  const character = { ...emptyCharacter(1, 1, 60), zone: 357, x: 61, y: 32, questsDone: [7482, questId],
    reputations: [{ id: 809, name: "Shen'dralar", value: 41800, standing: 7, min: 21000, max: 42000 }], ...changes, bagItems };
  const guide = await planRoute(world, { character, preferences: { ...defaultPreferences(60), dungeons: [wing],
    reputationGoals: [{ factionId: 809, target: "exalted" }] } }, { background: true });
  return guide.steps.filter(s => s.kind === "reputation" && s.questId === questId);
}

it.each([7483, 7484, 7485])("rewards one new complete kit after the character's previous libram %i", async id => {
  const west = await library(id, 10023);
  expect(west).toHaveLength(1);
  expect(west[0]).toMatchObject({ npcId: 14368, deliveryCount: 1, dungeonId: 10023, zone: 357,
    reputationTarget: { faction: 809, points: 42000 } });
  expect(west[0].xp ?? 0).toBe(0);
  const horde = await library(id, 10022, { race: 2, questsDone: [7481, id] });
  expect(horde).toHaveLength(1);
  expect(horde[0]).toMatchObject({ dungeonId: 10022, zone: 357, npcId: 14368 });
});

it("requires library access, the unique carried book, the other materials and a free quest slot", async () => {
  expect(await library(7484, 10027)).toHaveLength(0);
  expect(await library(7484, 10025, { bagItems: { 18333: 2 } })).toHaveLength(0);
  expect(await library(7484, 10025, { bagItems: { 12753: 1 } })).toHaveLength(0);
  expect(await library(7484, 10025, { bagItems: { 18249: 0 } })).toHaveLength(0);
  expect(await library(7484, 10025, { questsDone: [7484] })).toHaveLength(0);
  expect(await library(7484, 2557, { class: 4, professions: [{ id: 633, name: "Lockpicking", skill: 300, max: 300 }],
    bagItems: { 18249: 0, 5060: 1 } })).toHaveLength(1);
  expect(await library(7484, 10025, { questLog: Array.from({ length: 40 }, (_, i) => ({ title: "Occupied " + i, questId: 100000 + i })) })).toHaveLength(0);
});

it("delivers a complete kit in an ordinary full-catalog reputation search", async () => {
  expect(await library(7484, 10022, {}, true)).toHaveLength(1);
}, 15000);
