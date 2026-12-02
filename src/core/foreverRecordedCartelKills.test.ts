import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuideText } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { killStandings } from "./reputationSources";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

const pirates = [3381, 3382, 3383, 3384];

it.each(pirates)("credits both recorded recipients once for Barrens pirate %i and preserves the existing rank limits", id => {
  const pirate = world.mobReputation.find(m => m.creatureId === id)!;
  const points = new Map([[21, 12000], [169, 1000], [369, 12000], [470, 1000], [577, 12000], [2827, 1000]]);
  expect(killStandings(pirate, points, 16)).toEqual(new Map([
    [21, 12002.5], [169, 1002.5], [369, 12002.5], [470, 1005], [577, 12002.5], [2827, 1002.5],
  ]));
  // Historical evidence of independent spillover after the local town caps
  // covers the three original other towns only.
  points.set(470, 20999);
  expect(killStandings(pirate, points, 16)).toEqual(new Map([[21, 12002.5], [369, 12002.5], [577, 12002.5]]));
});

it.each([5615, 5616, 5617, 5618, 5623])("uses the recorded half-share once per faction for Wastewander %i", id => {
  const bandit = world.mobReputation.find(m => m.creatureId === id)!;
  const points = new Map([[21, 1000], [169, 1000], [369, 2950], [470, 1000], [577, 1000], [2827, 1000]]);
  expect(killStandings(bandit, points, 41)).toEqual(new Map([
    [21, 1002.5], [169, 1002.5], [369, 2955], [470, 1002.5], [577, 1002.5], [2827, 1002.5],
  ]));
  points.set(369, 3000);
  expect(killStandings(bandit, points, 41)).toEqual(new Map([[169, 1002]]));
});

it.each([[8, 169], [4, 2827]])("routes a level-16 character of race %i to the recorded pirates for faction %i", async (race, faction) => {
  const crew = world.mobReputation.filter(m => pirates.includes(m.creatureId));
  const quest = world.questById.get(race === 8 ? 844 : 983)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(), repeatables: [], dungeons: [], mobReputation: crew };
  const loc = quest.end!.locations[0];
  const character = { ...emptyCharacter(race, 1, 16), zone: loc.zone, x: loc.x, y: loc.y, xp: world.meta.xpTable[16] - 1,
    questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }],
    bagItems: Object.fromEntries(quest.objectives.filter(o => o.type === "item").map(o => [o.target!, o.amount])),
    reputations: [{ id: faction, name: "Standing", standing: 4, value: 2995, min: 0, max: 3000 }] };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(17), reputationGoals: [{ factionId: faction, target: "friendly" }] } });
  const goal = guide.summary.reputations.find(r => r.factionId === faction);
  expect(goal).toMatchObject({ reached: true, earned: 3000 });
  const farm = guide.steps.find(step => step.reputationFarm && step.reputationTarget?.faction === faction);
  expect(farm).toMatchObject({ zone: 17, reputationTarget: { faction, points: 3000 } });
  const imported = decodeGuide(encodeGuideText(guide));
  expect(imported.steps.some(s => s.reputationTarget?.faction === faction && s.reputationTarget.points === 3000)).toBe(true);
});
