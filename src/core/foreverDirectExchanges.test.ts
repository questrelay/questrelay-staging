import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { encodeGuideText } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it.each([[7791, 1], [7813, 5], [99191, 1], [99196, 6]])(
  "obtains the materials before redeeming direct exchange %i", async (id, race) => {
    const quest = data.questById.get(id)!;
    const item = quest.objectives[0];
    const world = { ...data, quests: [quest], questById: new Map([[id, quest]]), children: new Map(),
      repeatables: [], mobReputation: [], dungeons: [], dungeonById: new Map() };
    const level = Math.min(59, Math.max(30, quest.level));
    for (const stocked of [false, true]) {
      const character = { ...emptyCharacter(race, 1, level), zone: quest.end!.zone!, x: quest.end!.x!, y: quest.end!.y!,
        questLog: Array.from({ length: 40 }, (_, index) => ({ title: "Held quest " + index, questId: 200000 + index, readyForTurnIn: false })),
        bagItems: { [item.target!]: stocked ? item.amount : 0 } };
      const guide = await planRoute(world, { character, preferences: defaultPreferences(level + 1) }, { background: true });
      const steps = guide.steps.filter(s => s.questId === id);
      expect(steps.map(s => s.kind)).toEqual(stocked ? ["turnin"] : ["collect", "turnin"]);
      const exported = encodeGuideText(guide).split("\n").slice(1).map(line => line.split("~")).filter(row => +row[6] === id);
      expect(exported.map(row => row[1])).toEqual(steps.map(step => step.kind));
      expect(steps[steps.length - 1]?.npcId).toBe(quest.end!.id);
      if (!stocked) expect(steps[0].shoppingItem).toMatchObject({ id: item.target, bagTarget: item.amount });
    }
  },
);

it.each([[7341, 6], [7342, 3]])("skips an ammo swap with no XP or selected reward (%i)", async (id, race) => {
  const quest = data.questById.get(id)!;
  const world = { ...data, quests: [quest], questById: new Map([[id, quest]]), children: new Map(),
    repeatables: [], mobReputation: [], dungeons: [], dungeonById: new Map() };
  const character = { ...emptyCharacter(race, 1, 59), zone: quest.end!.zone!, x: quest.end!.x!, y: quest.end!.y! };
  const guide = await planRoute(world, { character, preferences: defaultPreferences(60) }, { background: true });
  expect(guide.steps.filter(s => s.questId === id)).toEqual([]);
});

it("redeems zero-XP Runecloth for a selected standing without taking a quest slot", async () => {
  const quest = data.questById.get(7796)!;
  const world = { ...data, quests: [quest], questById: new Map([[7796, quest]]), children: new Map(),
    repeatables: [], mobReputation: [], dungeons: [], dungeonById: new Map() };
  const character = { ...emptyCharacter(1, 1, 59), zone: quest.end!.zone!, x: quest.end!.x!, y: quest.end!.y!,
    questsDone: [7795], bagItems: { 14047: 20 } };
  const preferences = defaultPreferences(60);
  preferences.reputationGoals = [{ factionId: 72, target: "exalted" }];
  const guide = await planRoute(world, { character, preferences }, { background: true });
  const steps = guide.steps.filter(s => s.questId === 7796);
  expect(steps.map(s => s.kind)).toEqual(["turnin"]);
  expect(steps[0].xp ?? 0).toBe(0);
  const standing = guide.summary.reputations.find(r => r.factionId === 72)!;
  expect(standing.earned - standing.startingPoints!).toBe(50);
});

it("uses the client XP tier for both arrow trades, repeatable Runecloth, and first donations", () => {
  for (const id of [7341, 7342, 7796]) {
    expect(data.questById.get(id)).toMatchObject({ instantTurnIn: true, xp: 0 });
  }
  expect(data.questById.get(7791)?.xp).toBe(650);
  expect(data.questById.get(7793)?.xp).toBe(1650);
});

it("still donates Wool for standing at level 60 and records zero earned XP", async () => {
  const quest = data.questById.get(7791)!;
  const world = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    repeatables: [], mobReputation: [], dungeons: [], dungeonById: new Map() };
  const character = { ...emptyCharacter(1, 1, 60), zone: quest.end!.zone!, x: quest.end!.x!, y: quest.end!.y!,
    bagItems: { 2592: 60 } };
  const preferences = { ...defaultPreferences(60), reputationGoals: [{ factionId: 72, target: "exalted" as const }] };
  const guide = await planRoute(world, { character, preferences }, { background: true });
  const handin = guide.steps.find(step => step.questId === quest.id && step.kind === "turnin");
  expect(handin).toBeDefined();
  expect(handin?.xp ?? 0).toBe(0);
  expect(guide.summary.totalXp).toBe(0);
  const standing = guide.summary.reputations.find(r => r.factionId === 72)!;
  expect(standing.earned).toBeGreaterThan(standing.startingPoints!);
});

it("preserves ordinary log quests, item starters and scripted encounters", () => {
  for (const id of [606, 4451, 5122]) expect(data.questById.get(id)?.instantTurnIn).not.toBe(true);
});

it.each([1, 2])("does not spend 30g for leveling XP on Mathredis's arcanums for race %i", async race => {
  const quests = [4463, 4481, 4482, 4483, 4484].map(id => data.questById.get(id)!);
  const world = { ...data, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(),
    dungeons: [], dungeonById: new Map(), mobReputation: [], repeatables: [] };
  const bagItems: Record<number, number> = {};
  for (const q of quests) {
    expect(q).toMatchObject({ instantTurnIn: true, requestItemsNpc: 9836, xp: 0, rewardMoney: -300000 });
    for (const objective of q.objectives) bagItems[objective.target!] = (bagItems[objective.target!] ?? 0) + objective.amount;
  }
  const character = { ...emptyCharacter(race, 1, 54), zone: 46, x: 64.99, y: 23.58, bagItems, moneyCopper: 1500000 };
  const guide = await planRoute(world, { character, preferences: defaultPreferences(55) }, { background: true });
  expect(guide.steps.filter(step => step.questId && world.questById.has(step.questId))).toEqual([]);
  expect(guide.summary.totalXp).toBe(0);
});

it("retains the Dire Maul librarian's own logged quests and initial XP reward", () => {
  for (const id of [7483, 7484, 7485]) {
    const quest = data.questById.get(id)!;
    expect(quest.instantTurnIn).not.toBe(true);
    expect(quest).toMatchObject({ xp: 3300, preAny: [7481, 7482], reputationRewards: [{ faction: 809, amount: 200 }] });
  }
});
