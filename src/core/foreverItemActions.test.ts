import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { PlannerQuestIndex } from "./plannerIndex";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it.each([
  [592, 2, 1, 46, 2530, /Soul Gem on Yenniku/i],
  [2206, 1, 4, 10, 6846, /pickpocket the Defias Dockmaster/i],
  [2944, 1, 1, 48, 7977, /photograph Gammerita/i],
] as const)("exports the action and tracks the original quest item for quest %i", async (id, race, cls, level, npcId, title) => {
  const quest = world.questById.get(id)!;
  const dataset = { ...world, quests: [quest], questById: new Map([[id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const objective = quest.objectives[0];
  const supplied: Record<number, number> = quest.requiredParcel ? { [quest.requiredParcel]: 1 } : {};
  const character = { ...emptyCharacter(race, cls, level), zone: quest.zone, questsDone: [...quest.preAll, ...quest.preAny],
    questLog: [{ questId: id, title: quest.name, objectives: [] }], bagItems: supplied };
  const preferences = { ...defaultPreferences(level), targetLevel: level + 1 };
  const guide = await planRoute(dataset, { character, preferences });
  const steps = decodeGuide(encodeGuide(guide)).steps;
  const work = steps.find(step => step.objectiveRefs?.some(ref => ref.index === objective.i && ref.questId === id));
  expect(work?.title).toMatch(title);
  expect(work).toMatchObject({ npcId, objectiveRefs: [{ questId: id, index: objective.i, name: objective.name }] });
  expect(work?.xp ?? 0).toBe(0);
  expect(work?.detail).not.toMatch(/loot from/i);
  const carried = await planRoute(dataset, { character: { ...character, bagItems: { ...supplied, [objective.target!]: objective.amount } }, preferences });
  expect(carried.steps.some(step => step.questId === id && step.kind === "collect")).toBe(false);
  expect(carried.steps.some(step => step.questId === id && step.kind === "turnin")).toBe(true);
  if (id === 2944) {
    const lostCamera = await planRoute(dataset, { character: { ...character, bagItems: { [objective.target!]: objective.amount } }, preferences });
    expect(lostCamera.steps.some(step => step.questId === id && step.kind === "turnin")).toBe(false);
  }
});

it("opens Linken's supplied pack once and tracks every missing item from it", async () => {
  const quest = world.questById.get(3845)!;
  const dataset = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 1, quest.level), zone: 490, x: 70, y: 62,
    bagItems: { 11107: 1, 11105: 1 }, questsDone: [3844], questLog: [{ questId: quest.id, title: quest.name }] };
  const guide = await planRoute(dataset, { character, preferences: defaultPreferences(quest.level + 1) });
  const steps = decodeGuide(encodeGuide(guide)).steps;
  const openings = steps.filter(s => s.title.includes("Open A Small Pack"));
  expect(openings).toHaveLength(1);
  expect(openings[0]).toMatchObject({ x: 70, y: 62, objectiveRefs: [
    { questId: 3845, index: 1, name: "Large Compass" }, { questId: 3845, index: 3, name: "Lion-headed Key" },
  ] });
  expect(steps.some(s => s.kind === "turnin" && s.questId === 3845)).toBe(true);
  const missing = await planRoute(dataset, { character: { ...character, bagItems: {} }, preferences: defaultPreferences(quest.level + 1) });
  expect(missing.steps.some(s => s.questId === 3845 && s.kind === "turnin")).toBe(false);
});

it("gathers only missing Shellfish before exchanging them at Shadowprey Village", async () => {
  const quest = world.questById.get(5386)!;
  const dataset = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, quest.level), zone: 405, x: 26, y: 71, bagItems: { 13546: 1, 13545: 3 },
    questLog: [{ questId: quest.id, title: quest.name }] };
  const guide = await planRoute(dataset, { character, preferences: defaultPreferences(quest.level + 1) });
  const steps = decodeGuide(encodeGuide(guide)).steps;
  const collect = steps.findIndex(s => s.shoppingItem?.id === 13545);
  expect(collect).toBeGreaterThanOrEqual(0);
  expect(steps[collect].shoppingItem?.bagTarget).toBe(5);
  expect(steps[collect].title).toContain("×2");
  const trade = steps.findIndex(s => s.npcId === 11317 && s.title.startsWith("Trade"));
  expect(trade).toBeGreaterThan(collect);
  expect(steps[trade].objectiveRefs).toEqual([{ questId: 5386, index: 1, name: "Bloodbelly Fish" }]);
});

it("requires the antidote reward before crediting Need for a Cure", () => {
  const index = new PlannerQuestIndex(world, { character: emptyCharacter(2, 1, 10), preferences: defaultPreferences(10) });
  const quest = world.questById.get(812)!;
  expect(index.workObjectives(quest, 10, "solo", undefined, new Map())).toBeNull();
  expect(index.workObjectives(quest, 10, "solo", undefined, new Map([[4904, 1]]))).toEqual([]);
  expect(world.questById.get(813)?.rewardItems).toContainEqual({ id: 4904, count: 1, choice: false });
  for (const id of [593, 813, 4041, 4785, 5421, 6581]) expect(world.questById.get(id)?.xp).toBe(0);
});

it("waits until the Warlock can fight the witnessed Withered Scarf source at Fallen Sky Lake", () => {
  const index = new PlannerQuestIndex(world, { character: emptyCharacter(2, 9, 20), preferences: defaultPreferences(30) });
  const quest = world.questById.get(65610)!;
  expect(index.workObjectives(quest, 20, "solo")).toBeNull();
  const [point] = index.workObjectives(quest, 26, "solo")![0].locations;
  expect(point).toMatchObject({ source: "npc", sourceId: 3782, zone: 331, x: 66.8, y: 80.4, observedLoot: true });
  expect(point.chance).toBeUndefined();
});

it("takes the timed parent before Kor'ghan's supply quest and returns with the earned antidote", async () => {
  const quests = [world.questById.get(812)!, world.questById.get(813)!];
  const dataset = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 9), zone: 14, x: 41, y: 18 };
  const guide = await planRoute(dataset, { character, preferences: defaultPreferences(12) });
  const steps = decodeGuide(encodeGuide(guide)).steps;
  expect(steps.filter(s => s.kind === "accept" || s.kind === "turnin").map(s => [s.kind, s.questId])).toEqual([
    ["accept", 812], ["accept", 813], ["turnin", 813], ["turnin", 812],
  ]);
  expect(steps.find(s => s.objectiveRefs?.some(ref => ref.questId === 813))?.title).toMatch(/Venomtail Poison Sac/);
});

it("preserves corpse-use directions on an exported dungeon run", async () => {
  const quest = world.questById.get(4024)!;
  const dungeon = world.dungeons.find(d => d.quests.includes(quest.id) && d.name === "Blackrock Depths")!;
  const dataset = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [dungeon], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 59), zone: dungeon.entrance.zone!, questsDone: [...quest.preAll, ...quest.preAny],
    questLog: [{ questId: quest.id, title: quest.name }] };
  const guide = await planRoute(dataset, { character, preferences: { ...defaultPreferences(60), dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id] } });
  const step = decodeGuide(encodeGuide(guide)).steps.find(s => s.kind === "dungeon");
  expect(step?.detail).toMatch(/Bael'Gar.+use the molt on his remains/);
});

it("collects Xizk's thread for the robe and drains an eligible enemy for the missing Soul Shard", async () => {
  const quests = [world.questById.get(4784)!, world.questById.get(4785)!];
  const dataset = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 9, 39), zone: 17, x: 62, y: 35, questsDone: [4783] };
  const guide = await planRoute(dataset, { character, preferences: defaultPreferences(42) });
  const steps = decodeGuide(encodeGuide(guide)).steps;
  expect(steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([4785, 4784]);
  expect(steps.find(s => s.title.includes("Drain Soul"))?.objectiveRefs).toEqual([{ questId: 4784, index: 3, name: "Soul Shard" }]);
  const index = new PlannerQuestIndex(dataset, { character, preferences: defaultPreferences(60) });
  const work = index.workObjectives(quests[0], 60, "solo", undefined, new Map([[12293, 1], [6991, 2]]))!;
  expect(work[0].locations.every(p => p.sourceId === 8602 || p.sourceId === 6507)).toBe(true);
});
