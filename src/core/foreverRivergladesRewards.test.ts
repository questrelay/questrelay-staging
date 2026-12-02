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
