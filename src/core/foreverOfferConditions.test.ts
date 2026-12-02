import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function offers(id: number, profile: Partial<CharacterProfile>, race = 1) {
  const quest = world.questById.get(id)!;
  const character = { ...emptyCharacter(race, 1, Math.max(quest.level, quest.minLevel)), zone: quest.zone,
    bagItems: Object.fromEntries(quest.objectives.filter(o => o.type === "item").map(o => [o.target!, o.amount])),
    moneyCopper: 100000, questsDone: [...quest.preAll, ...quest.preAny], ...profile };
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), children: new Map(), mobReputation: [],
    dungeons: [], repeatables: [], dungeonById: new Map() };
  const preferences = { ...defaultPreferences(Math.min(60, character.level + 1)), professions: character.professions.map(p => p.id),
    reputationGoals: quest.reputationRewards.filter(r => r.amount > 0).map(r => ({ factionId: r.faction, target: "exalted" as const })) };
  const route = await planRoute(data, { character, preferences }, { background: true });
  return route.steps.filter(s => s.questId === id);
}

it("waits to offer Frostmane Hold while Senir's Observations is still in the log", async () => {
  expect(await offers(287, { questLog: [{ questId: 420, title: "Senir's Observations" }] }, 3)).toHaveLength(0);
  expect((await offers(287, { questsDone: [420] }, 3)).some(s => s.kind === "accept")).toBe(true);
});

it("requires evidence of the correct engineering school before paying to renew membership", async () => {
  const professions = [{ id: 202, name: "Engineering", skill: 250, max: 300 }];
  const wrong = await offers(3644, { professions, knownSpells: [20219] });
  expect(wrong).toHaveLength(0);
  expect((await offers(3644, { professions, knownSpells: [20222] })).some(s => s.kind === "accept")).toBe(true);
});

it("only offers a new engineering specialty when the spellbook confirms both schools are unlearned", async () => {
  const professions = [{ id: 202, name: "Engineering", skill: 250, max: 300 }];
  expect(await offers(3630, { professions, knownSpells: [20222] })).toHaveLength(0);
  expect(await offers(3630, { professions })).toHaveLength(0);
  expect((await offers(3630, { professions, checkedSpells: [20219, 20222] })).some(s => s.kind === "accept")).toBe(true);
});

it("never credits a realm-quota donation without evidence its hand-in officer is present", async () => {
  expect(await offers(8492, { level: 59 })).toHaveLength(0);
  expect(await offers(8492, { level: 59, questLog: [{ questId: 8492, title: "The Alliance Needs Copper Bars!", readyForTurnIn: true }] }))
    .toHaveLength(0);
  for (const id of [7907, 8743, 9295, 7703, 5125]) expect(world.questById.get(id)?.liveTurnIn).toBeTruthy();
});

it("checks both of Denalan's quests and tells the player how to meet Private Thorsen on patrol", async () => {
  expect(world.questById.get(930)?.preAll).toEqual([918, 919]);
  expect(await offers(930, { questsDone: [918] }, 4)).toHaveLength(0);
  expect(world.questById.get(3450)?.availableAfterStarting).toBe(3449);
  expect(world.questById.get(8251)?.preAll).toContain(8250);
  expect(world.questById.get(215)?.start?.instruction).toMatch(/ambush/);
});

it.each([false, true])("distracts Jarven before swapping the barrel even with a ready log (%s)", async alreadyReady => {
  const quests = [310, 403, 308].map(id => world.questById.get(id)!);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [],
    repeatables: [], mobReputation: [], children: new Map() };
  const character = { ...emptyCharacter(3, 1, 6), zone: 1, x: 47.6, y: 52.7,
    bagItems: alreadyReady ? { 2686: 1, 2548: 1 } : { 2686: 1 } as Record<number, number>,
    questLog: alreadyReady ? [{ questId: 310, title: "Bitter Rivals", readyForTurnIn: true }] : [] };
  const route = await planRoute(data, { character, preferences: defaultPreferences(7) });
  expect(route.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([403, 308, 310]);
  expect(route.steps.find(s => s.kind === "turnin" && s.questId === 310)?.detail).toContain("while Jarven is away");
});

it("keeps warrior training and the two shaman rites on the branch actually completed", async () => {
  for (const [id, parent] of [[1640, 1639], [1680, 1678], [1681, 1680], [1686, 1683],
    [1502, 1498], [1820, 1819], [1821, 1820], [1517, 1516], [1520, 1519]]) {
    expect(world.questById.get(id)?.preAny, String(id)).toEqual([parent]);
  }
  expect(await offers(1640, { questsDone: [1678] })).toHaveLength(0);
  expect((await offers(1640, { questsDone: [1639] })).some(s => s.kind === "accept")).toBe(true);
  expect(world.questById.get(1462)?.liveOffer).toMatch(/replacement/);
  expect(world.questById.get(1463)?.liveOffer).toMatch(/replacement/);
});

it("waits for Bodley's actual component assignment and follows its matching dungeon boss", () => {
  for (const [id, assignment] of [[8966, 8962], [8967, 8963], [8968, 8964], [8969, 8965],
    [8989, 8986], [8990, 8985], [8991, 8987], [8992, 8988]]) {
    expect(world.questById.get(assignment)?.liveOffer).toMatch(/Bodley assigns/);
    expect(world.questById.get(id)?.preAny).toEqual([assignment]);
  }
});
