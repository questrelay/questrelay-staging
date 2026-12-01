import { fetchForeverFixture } from "../../tests/foreverFixture";
import { beforeAll, expect, it, vi } from "vitest";
import { hasClass, isClassQuest, loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import { PlannerQuestIndex } from "./plannerIndex";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it.each([
  [7796, 72, 1, 8], [7801, 69, 4, 11], [7806, 47, 3, 2], [7812, 54, 7, 9],
])("lets an Alliance character reach Exalted with two runecloth donations for quest %i", async (id, faction, race, classId) => {
  const quest = world.questById.get(id)!;
  const record = world.repeatables.find(r => r.id === id);
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), children: new Map(),
    repeatables: record ? [record] : [], mobReputation: [] };
  const request = { character: { name: "Donor", source: "addon" as const, race, class: classId,
    level: 60, xp: 0, zone: quest.zone, questsDone: quest.preAny, questLog: [], professions: [],
    bagItems: { 14047: 40 }, reputations: [{ id: faction, name: "Capital", standing: 7, min: 21000, max: 42000, value: 41900 }] },
    preferences: { ...defaultPreferences(60), dungeons: [], mandatoryDungeons: [],
      reputationGoals: [{ factionId: faction, target: "exalted" as const }] } };
  const route = await planRoute(data, request, { background: true });
  expect(route.summary.reputations[0]).toMatchObject({ reached: true });
  if (id === 7796) {
    const short = await planRoute(data, { ...request, character: { ...request.character, bagItems: { 14047: 7 } } }, { background: true });
    const collection = short.steps.find(s => s.shoppingItem?.id === 14047);
    expect(collection).toMatchObject({ kind: "collect", shoppingItem: { bagTarget: 40, quantity: 33 } });
    expect(data.items[14047].sources.some(source => source.locations?.some(p =>
      p.zone === collection!.zone && p.x === collection!.x && p.y === collection!.y))).toBe(true);
    expect(short.summary.reputations[0].reached).toBe(true);
  }
  for (const change of [{ race: 6, class: 1 }, { questsDone: [] }]) {
    const unavailable = await planRoute(data, { ...request, character: { ...request.character, ...change } }, { background: true });
    expect(unavailable.summary.reputations.some(r => r.reached)).toBe(false);
    expect(unavailable.steps.some(s => s.title.includes("Additional Runecloth"))).toBe(false);
  }
});

it("recognizes the other Morrowgrain and Scourgestone turn-ins and requires their materials", () => {
  for (const [id, amount, reward] of [[3792, 5, 25], [3803, 10, 50], [5406, 1, 25], [5407, 10, 25],
    [5408, 20, 25], [5508, 1, 25], [5509, 10, 25], [5510, 20, 25]]) {
    const record = world.repeatables.find(r => r.id === id);
    expect(record, String(id)).toMatchObject({ schedule: "repeatable", readyOnly: true,
      requiredItems: [{ amount }], rewards: [{ amount: reward }] });
    expect(record!.preAny).toEqual(world.questById.get(id)!.preAny);
  }
});

it("recognizes journal class quests for the class option and preserves shared Ravenholdt deliveries", () => {
  for (const [id, classId] of [[28, 11], [29, 11], [1442, 2], [3085, 5], [1858, 4], [3082, 3],
    [1498, 1], [63, 7], [1470, 9], [1860, 8]]) {
    const quest = world.questById.get(id)!;
    expect(hasClass(quest, classId)).toBe(true);
    expect(isClassQuest(quest), quest.name).toBe(true);
  }
  expect(isClassQuest(world.questById.get(8249)!)).toBe(false);
  const trials = [28, 29].map(id => world.questById.get(id)!);
  const data = { ...world, quests: trials };
  for (const [race, correct, other] of [[4, 29, 28], [6, 28, 29]]) {
    const character = { name: "Druid", source: "addon" as const, race, class: 11, level: 16,
      xp: 0, questsDone: [], questLog: [], professions: [] };
    for (const includeClassQuests of [false, true]) {
      const index = new PlannerQuestIndex(data, { character, preferences: { ...defaultPreferences(60), includeClassQuests } });
      expect(index.eligibleQuestIds.has(correct)).toBe(includeClassQuests);
      expect(index.eligibleQuestIds.has(other)).toBe(false);
    }
  }
});

it.each([
  [8195, 270, 33, 25], [8238, 270, 33, 25], [8239, 270, 33, 25], [8466, 576, 361, 50],
  [8467, 576, 361, 50], [8469, 576, 618, 50], [7737, 59, 51, 25],
])("credits complete carried sets for previously completed quest %i", async (id, faction, zone, gain) => {
  const quest = world.questById.get(id)!;
  const points = id === 7737 ? 8950 : 42000 - gain * 2;
  const records = world.repeatables.filter(r => r.id === id);
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), children: new Map(), repeatables: records, mobReputation: [] };
  const stock = Object.fromEntries(quest.objectives.map(o => [o.target!, o.amount * 3]));
  const request = { character: { name: "Courier", source: "addon" as const, race: 3, class: 3, level: 60,
    xp: 0, zone, questsDone: [...quest.preAny, id], questLog: [], professions: [], bagItems: stock,
    reputations: [{ id: faction, name: "Faction", standing: 7, min: 0, max: 42000, value: points }] },
    preferences: { ...defaultPreferences(60), dungeons: [], mandatoryDungeons: [],
      reputationGoals: [{ factionId: faction, target: "exalted" as const }] } };
  const route = await planRoute(data, request, { background: true });
  expect(route.summary.reputations[0].earned).toBe(points + gain * 2);
  const partial = { ...stock, [quest.objectives[0].target!]: quest.objectives[0].amount - 1 };
  for (const [bagItems, excludedZones] of [[partial, []], [stock, [zone]]] as const) {
    const blocked = await planRoute(data, { character: { ...request.character, bagItems },
      preferences: { ...request.preferences, excludedZones: [...excludedZones] } }, { background: true });
    expect(blocked.summary.reputations[0].earned).toBe(points);
  }
});

it("routes pre-instance work outdoors and requires Blackrock Depths for the Core Fragment", () => {
  const outdoors = [[167, 40], [168, 40], [959, 17], [2922, 1], [2843, 33], [7068, 405], [7070, 405],
    [6563, 331], [6626, 17], [6521, 17], [704, 3], [709, 3], [721, 3], [722, 3], [1360, 3], [2342, 3],
    [2199, 1537], [2361, 1537], [3375, 1537], [4122, 46]];
  for (const [id, zone] of outdoors) {
    const quest = world.questById.get(id)!;
    expect(quest.zone, quest.name).toBe(zone);
    expect(world.dungeons.some(d => d.quests.includes(id)), quest.name).toBe(false);
  }
  expect(world.questById.get(2843)!.objectives[0]).toMatchObject({ type: "talk", instruction: expect.stringMatching(/wait for Scooty/i) });
  expect(world.dungeonById.get(1584)?.quests).toContain(7848);
  expect(world.dungeonById.get(2717)?.quests).not.toContain(7848);
});
