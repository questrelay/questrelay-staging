import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { killStandings } from "./reputationSources";
import type { Dataset } from "./types";

const magram = [4638, 4639, 4640, 4641, 4642, 4644, 4645];
const furbolgs = [7153, 7154, 7155, 7438, 7439, 7440];
let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("keeps the two signed centaur slots independent at their Classic standing boundaries", () => {
  for (const id of magram) {
    const mob = world.mobReputation.find(row => row.creatureId === id)!;
    expect(mob, String(id)).toBeDefined();
    expect(mob.spawnPoints).toHaveLength(id === 4642 ? 8 : 0);
    expect(mob.spawnPoints?.every(p => p.zone === 405)).toBe(true);
    expect(killStandings(mob, new Map([[92, 8990], [93, 1500]]), 36)).toEqual(new Map([[92, 9010], [93, 1400]]));
    expect(killStandings(mob, new Map([[92, 9010], [93, 1500]]), 36)).toEqual(new Map([[93, 1400]]));
    expect(killStandings(mob, new Map([[92, 8500], [93, 10000]]), 36)).toEqual(new Map([[92, 8520]]));
  }
});

it("credits each confirmed furbolg but counts only independently matched populations for a repeated farm", () => {
  for (const id of furbolgs) {
    const mob = world.mobReputation.find(row => row.creatureId === id)!;
    expect(mob, String(id)).toBeDefined();
    expect(mob.spawnPoints).toHaveLength(({ 7153: 12, 7154: 6, 7155: 5, 7438: 1, 7439: 0, 7440: 7 } as Record<number, number>)[id]);
    expect(killStandings(mob, new Map([[576, 20999]]), 57)).toEqual(new Map([[576, 21004]]));
    expect(killStandings(mob, new Map([[576, 21004]]), 57).size).toBe(0);
  }
  for (const id of [5601, 10916, 14372, 252063, 257916]) expect(world.mobReputation.find(mob => mob.creatureId === id)?.outdoor).toBeFalsy();
});

function standing(id: number, value: number, atWar = false) {
  return { id, value, atWar, name: "Standing", standing: value < 0 ? 2 : value < 3000 ? 4 : 5, min: -42000, max: 42999 };
}

async function route(race: number, source: number[], goals: number[], standings: ReturnType<typeof standing>[]) {
  const mobs = world.mobReputation.filter(mob => source.includes(mob.creatureId));
  const location = world.npcs[source[0]].locations[0];
  const data = { ...world, quests: [], questById: new Map(), children: new Map(), mobReputation: mobs, repeatables: [], dungeons: [] };
  return planRoute(data, { character: { ...emptyCharacter(race, 1, 60), source: "addon", zone: location.zone,
    x: location.x, y: location.y, reputations: standings }, preferences: { ...defaultPreferences(60),
      reputationGoals: goals.map(factionId => ({ factionId, target: "friendly" as const })) } });
}

it.each([[1, 7438], [6, 7153]])("routes race %i to a measured Timbermaw source and stops at the selected standing", async (race, id) => {
  const guide = await route(race, [id], [576], [standing(576, 2995)]);
  expect(guide.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
  expect(guide.steps.find(s => s.reputationFarm)).toMatchObject({ npcId: id, zone: world.npcs[id].zone, reputationTarget: { faction: 576, points: 3000 } });
});

it("only farms for the first of the mutually exclusive clan goals the player selected", async () => {
  const rep = [standing(92, 2988), standing(93, 3150, true)];
  const magramFirst = await route(6, magram, [93, 92], rep);
  expect(magramFirst.summary.reputations.map(r => [r.factionId, r.earned])).toEqual([[93, 3150]]);
  expect(magramFirst.steps.some(s => s.reputationFarm)).toBe(false);
  const gelkisFirst = await route(6, magram, [92, 93], rep);
  expect(gelkisFirst.summary.reputations.map(r => [r.factionId, r.earned])).toEqual([[92, 3000]]);
  expect(gelkisFirst.steps.find(s => s.reputationFarm)?.detail).toMatch(/Magram Clan Centaur [−-]300 rep/);
});

it("uses the recorded Magram owner and respects a synced character at peace", async () => {
  const yes = await route(1, magram, [92], [standing(92, 2988), standing(93, 1200, true)]);
  expect(yes.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
  expect(yes.steps.find(s => s.reputationFarm)?.detail).toContain("Magram Clan Centaur");
  const peace = await route(1, magram, [92], [standing(92, 2988), standing(93, 1200)]);
  expect(peace.summary.reputations[0]).toMatchObject({ earned: 2988, reached: false });
});

it("credits the eighteen required kills of Timbermaw Ally separately from the quest hand-in", async () => {
  const quest = world.questById.get(8460)!;
  const loc = quest.end!.locations[0];
  const guide = await planRoute(world, { character: { ...emptyCharacter(4, 1, 50), xp: world.meta.xpTable[50] - 1,
    zone: loc.zone, x: loc.x, y: loc.y, questLog: [{ questId: quest.id, title: quest.name,
      objectives: quest.objectives.map(o => ({ text: `${o.name} slain: 0/6`, done: false })) }], reputations: [standing(576, 2760)] },
    preferences: { ...defaultPreferences(51), excludedZones: world.zones.filter(z => z.id !== loc.zone).map(z => z.id), reputationGoals: [{ factionId: 576, target: "friendly" }] } });
  const goal = guide.summary.reputations[0];
  expect(guide.steps.some(s => s.kind === "turnin" && s.questId === 8460)).toBe(true);
  expect(goal).toMatchObject({ earned: 3000, reached: true });
  expect(goal.sources?.filter(s => s.key.startsWith("kill/")).map(s => s.points)).toEqual([30, 30, 30]);
  expect(goal.sources?.find(s => s.key === "quest/8460")?.points).toBe(150);
  expect(guide.steps.some(s => s.reputationFarm)).toBe(false);
});
