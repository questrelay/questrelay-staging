import { fetchForeverFixture } from "../../tests/foreverFixture";
import { beforeAll, expect, it, vi } from "vitest";
import { loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const world = await loadDataset();
    const quests = world.quests.filter(q => [379, 654, 841, 864].includes(q.id));
    data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  } finally { vi.unstubAllGlobals(); }
});

function route(profile: Partial<CharacterProfile>) {
  const character: CharacterProfile = { name: "Tester", race: 6, class: 1, level: 60, xp: 0, source: "addon",
    zone: 440, x: 50, y: 30, professions: [], questLog: [], questsDone: [243, 379],
    bagItems: { 8523: 1 }, reputations: [{ id: 68, name: "Undercity", value: 41750, min: 21000, max: 42000, standing: 7 }],
    ...profile };
  return planRoute(data, { character, preferences: { ...defaultPreferences(character.level), targetLevel: 60,
    dungeons: [], mandatoryDungeons: [], reputationGoals: [{ factionId: 68, target: "exalted" }] } });
}

it("uses the power source in the character's bags after a replacement and completes both Undercity turn-ins", async () => {
  const guide = await route({ questsDone: [243, 379, 841], bagItems: { 8523: 1, 8524: 1 } });
  expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([654, 864]);
  const accept = guide.steps.find(s => s.kind === "accept" && s.questId === 654);
  expect(accept).toMatchObject({ sourceItem: 8524, zone: 440, x: 50, y: 30 });
  expect(accept?.detail).toContain("in your bags");
  expect(guide.summary.reputations[0].earned).toBe(42000);
});

it("gets a missing power source from the replacement quest, even if a previous source expired", async () => {
  const guide = await route({ questsDone: [243, 379, 841] });
  expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([841, 654, 864]);
  expect(guide.steps.find(s => s.kind === "accept" && s.questId === 654)?.sourceItem).toBe(8524);
});

it("uses Slake That Thirst's original reward without buying a replacement", async () => {
  const guide = await route({ questsDone: [243], bagItems: { 8523: 1, 8483: 5 } });
  expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([379, 654, 864]);
  expect(guide.steps.some(s => s.questId === 841)).toBe(false);
});

it("guides each sampling objective to a Tanaris animal and explains how to test the raw samples", async () => {
  const guide = await route({ bagItems: { 8523: 1, 8524: 1 } });
  const samples = guide.steps.filter(s => s.kind === "collect" && s.questId === 654);
  expect(samples).toHaveLength(3);
  for (const sample of samples) {
    expect(sample.zone).toBe(440);
    expect([sample.x, sample.y]).not.toEqual([50, 50]);
    expect(sample.detail).toMatch(/untested.*Field Testing Kit/i);
  }
});

it("skips the replacement while leveling if the character has the source or finished sampling", async () => {
  for (const profile of [{ questsDone: [243, 379], bagItems: { 8523: 1, 8524: 1 } }, { questsDone: [243, 379, 654] }]) {
    const guide = await route({ level: 46, ...profile });
    expect(guide.steps.some(s => s.questId === 841)).toBe(false);
  }
});
