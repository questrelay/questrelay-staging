import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function route(id: number, race: number, faction: number, amount: number, ready = false) {
  const quest = world.questById.get(id)!;
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), children: new Map(),
    repeatables: [], mobReputation: [], dungeons: [] };
  const character = { ...emptyCharacter(race, 1, quest.level), questsDone: [...quest.preAny, ...quest.preAll],
    questLog: ready ? [{ questId: id, title: quest.name, readyForTurnIn: true }] : [],
    zone: quest.start!.zone!, x: quest.start!.x!, y: quest.start!.y!,
    reputations: [{ id: faction, name: "Test standing", standing: 4, min: 0, max: 3000, value: 3000 - amount }] };
  return planRoute(data, { character, preferences: { ...defaultPreferences(character.level),
    reputationGoals: [{ factionId: faction, target: "friendly" }] } }, { background: true });
}

it.each([
  [94928, 3, 2826, 100, false], // Alliance takes Cornelius's furs to Friz
  [95062, 2, 76, 10, false],    // Horde delivers Friz's crate to Krom'rosh
  [95147, 3, 72, 75, false],    // Scout Bolain's introduction pays Stormwind
  [95294, 2, 2827, 10, false],  // Smuggler's Bargain pays Powderfuse for Horde
  [95294, 3, 2827, 10, false],  // ... and for Alliance
  [94727, 2, 2782, 100, false], // Clubtoe's information pays the Bolder'ok Clan
  [97884, 2, 68, 100, true],    // A completed Armory of Sunnyglade pays Undercity
] as const)("counts quest %i toward the eligible character's selected standing", async (id, race, faction, amount, ready) => {
  const result = await route(id, race, faction, amount, ready);
  expect(result.steps.some(s => s.questId === id && s.kind === "turnin")).toBe(true);
  expect(result.summary.reputations[0]).toMatchObject({ reached: true, earned: 3000,
    sources: [{ key: `quest/${id}`, points: amount }] });
});

it("keeps the Alliance and Horde versions of Frazzlespark's Crate separate", async () => {
  for (const [id, race, faction] of [[95059, 2, 2826], [95062, 3, 76]]) {
    const result = await route(id, race, faction, 10);
    expect(result.steps.some(s => s.questId === id && s.kind === "turnin")).toBe(false);
  }
});

it("counts Cornelius's established hunt reward once and lists the clan with its client name", () => {
  expect(world.questById.get(95986)?.reputationRewards).toEqual([{ faction: 2826, amount: 150 }]);
  expect(world.factions.find(faction => faction.id === 2782)?.name).toBe("Bolder'ok Clan");
});

it.each([
  [890, 6, 470, 50], [892, 3, 470, 50], [902, 6, 470, 150], [92706, 2, 470, 150],
  [92753, 3, 72, 100], [95141, 2, 76, 75], [95143, 6, 76, 10], [96997, 5, 68, 25],
  [97196, 6, 81, 150], [97196, 6, 2787, 300], [96996, 95, 2779, 25], [96996, 96, 2778, 25],
] as const)("uses the Forever payout for quest %i when the character hands it in", async (id, race, faction, amount) => {
  const result = await route(id, race, faction, amount, true);
  expect(result.summary.reputations[0]).toMatchObject({ reached: true, earned: 3000,
    sources: [{ key: `quest/${id}`, points: amount }] });
});

it("offers the riding galestrider only to the two Skyborne races and awards each its own standing", async () => {
  const q = world.questById.get(96996)!;
  expect(q.races).toBe(2 ** 32 + 2 ** 33);
  expect(q.reputationRewards).toEqual([
    { faction: 2778, amount: 25, races: 2 ** 33 }, { faction: 2779, amount: 25, races: 2 ** 32 },
  ]);
  expect((await route(96996, 2, 2778, 25)).steps.some(s => s.questId === 96996)).toBe(false);
  expect((await route(96996, 3, 2779, 25)).steps.some(s => s.questId === 96996)).toBe(false);
});

it("preserves the observed net Horde-city reward on Lost in the Shadows", async () => {
  for (const faction of [76, 530]) {
    const result = await route(99123, 8, faction, 125, true);
    expect(result.summary.reputations[0]).toMatchObject({ reached: true, earned: 3000,
      sources: [{ key: "quest/99123", points: 125 }] });
  }
});
