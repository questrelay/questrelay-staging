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

it.each(["honored", "revered"] as const)("farms Eastsea pirates up to Honored when the goal is %s", async target => {
  const crew = world.mobReputation.filter(m => [257901, 257910, 257915, 257916].includes(m.creatureId));
  const data = { ...world, quests: [], questById: new Map(), children: new Map(), dungeons: [], repeatables: [], mobReputation: crew };
  const character = { ...emptyCharacter(6, 1, 60), zone: 16591, x: 83.49, y: 38.85,
    reputations: [{ id: 2827, name: "Powderfuse", standing: 5, value: 8997, min: 3000, max: 9000 }] };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(60),
    reputationGoals: [{ factionId: 2827, target }] } });
  const farms = guide.steps.filter(s => s.reputationFarm);
  expect(farms).toHaveLength(1);
  expect(farms[0]).toMatchObject({ zone: 16591, reputationFarm: { faction: 2827, gain: 3 } });
  const kills = farms[0].killTarget ?? farms[0].killTargets!.reduce((count, mob) => count + mob.count, 0);
  expect(kills).toBe(3);
  expect(guide.summary.reputations[0]).toMatchObject({ earned: 9000, reached: target === "honored" });
});

it.each([[41999, true], [41998, false]] as const)(
  "plans the last two Lost Rigger Cove kills for a level-60 player starting at %i Powderfuse", async (powderfuse, reached) => {
    const crew = world.mobReputation.filter(m => [7855, 7856, 7857, 7858].includes(m.creatureId));
    const data = { ...world, quests: [], questById: new Map(), children: new Map(), repeatables: [], dungeons: [], mobReputation: crew };
    const character = { ...emptyCharacter(6, 1, 60), zone: 440, x: 72, y: 45, reputations: [
      { id: 369, name: "Gadgetzan", standing: 6, value: 20997, min: 9000, max: 21000 },
      { id: 2827, name: "Powderfuse", standing: 7, value: powderfuse, min: 21000, max: 42000 },
    ] };
    const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(60),
      reputationGoals: [{ factionId: 2827, target: "exalted" }] } });
    const farms = guide.steps.filter(s => s.reputationFarm);
    expect(farms).toHaveLength(1);
    expect(farms[0]).toMatchObject({ zone: 440, reputationFarm: { faction: 2827, gain: 1 } });
    const kills = farms[0].killTarget ?? farms[0].killTargets!.reduce((count, target) => count + target.count, 0);
    expect(kills).toBe(2);
    expect(guide.summary.reputations[0]).toMatchObject({ earned: powderfuse + 1, reached });
    const shortfall = guide.steps.find(s => s.title === "No reliable Powderfuse source left");
    if (reached) expect(shortfall).toBeUndefined();
    else {
      expect(shortfall?.detail).toContain("Lost Rigger Cove");
      expect(shortfall?.detail).toContain("Gadgetzan");
    }
  });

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
