import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { eligibleItemLocations, questStarterObjective } from "./combat";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { inspectQuestCandidate, planRoute } from "./planner";
import { PlannerQuestIndex } from "./plannerIndex";
import type { Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("keeps ordinary Armor Crates available while suppressing the arena, summoned and feast containers", () => {
  const objective = (target: number) => ({ i: 1, type: "item", target, text: null, name: null, amount: 1, locations: [] });
  for (const [item, gated] of [[1708, 21148], [4306, 19021], [6149, 179697], [13446, 179564]]) {
    const points = eligibleItemLocations(data, objective(item), 60, "group", 60, 1, []);
    expect(points.some(p => p.source === "object" && p.sourceId === gated)).toBe(false);
    expect(points.length).toBeGreaterThan(0);
  }
  expect(eligibleItemLocations(data, objective(2455), 60, "group", 60, 1, []).some(p => p.source === "object" && p.sourceId === 3660)).toBe(true);
  const gong = data.questById.get(8743)!;
  expect(gong.liveOffer).toContain("Scarab Gong");
  expect(gong.liveTurnIn).toContain("Scarab Gong");
  const arena = data.questById.get(7810)!;
  expect(eligibleItemLocations(data, questStarterObjective(arena)!, 60, "solo", 60, 1, [])).toHaveLength(0);
  expect(data.questById.get(7838)!.objectives[0].manualAction).toContain("12 Arena Master");
});

it.each([[1920, 1, 1519], [1960, 5, 1497]])("sends mage quest %i to the matching shop after picking up the tools", async (id, race, zone) => {
  const q = data.questById.get(id)!;
  const small = { ...data, quests: [q], questById: new Map([[id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(race, 8, 17), zone, x: q.start!.x!, y: q.start!.y!, questLog: [{ questId: id, title: q.name }] };
  const guide = await planRoute(small, { character, preferences: defaultPreferences(18) });
  const collects = guide.steps.filter(s => s.questId === id && s.kind === "collect");
  expect(collects.map(s => s.objectiveRefs?.[0]?.index)).toEqual([2, 3, 1]);
  expect(collects.map(s => s.zone)).toEqual([zone, zone, zone]);
  expect(collects[2]).toMatchObject({ npcId: 6492, title: expect.stringMatching(/Capture Rift Spawns/), detail: expect.stringContaining("weaken") });
  expect(guide.steps.some(s => s.questId === id && s.kind === "turnin")).toBe(true);
});

it("uses the triggering fight, its prerequisites and its level for outdoor encounter loot", () => {
  const index = new PlannerQuestIndex(data, { character: emptyCharacter(2, 1, 60), preferences: defaultPreferences(60) });
  const q = (id: number) => data.questById.get(id)!;
  const pommel = q(1027).objectives[0];
  expect(pommel.locations[0]).toMatchObject({ source: "npc", sourceId: 3928, chance: 0.0975 });
  expect(index.workObjectives(q(4726), 52, "solo", undefined, new Map())).toBeNull();
  const brood = index.workObjectives(q(4726), 52, "solo", undefined, new Map([[12284, 1]]))?.[0];
  expect(brood?.locations.some(p => p.source === "npc" && p.sourceId === 7047)).toBe(true);
  expect(q(4450).objectives[0].instruction).toContain("outhouse");
  expect(q(4743).suppliedBundle).toMatchObject({ id: 12339, contents: [{ id: 12300, count: 1 }, { id: 12323, count: 1 }] });
  expect(q(4743).objectives[0]).toMatchObject({ actionItems: [12300], summonReagents: [12323] });
  for (const id of [105, 211, 5803, 5804, 4743]) {
    const hunt = q(id).objectives[0];
    expect(hunt.locations.every(p => p.sourceId === (id === 4743 ? 10321 : 1852))).toBe(true);
    expect(eligibleItemLocations(data, hunt, 60, "solo", 60, 2, [])).toHaveLength(0);
    expect(eligibleItemLocations(data, hunt, 60, "group", 60, 2, [])).toHaveLength(0);
    expect(eligibleItemLocations(data, hunt, 61, "group", 60, 2, []).length).toBeGreaterThan(0);
  }
});

it.each([[7810, 18706, 1], [7838, 18706, 12], [5804, 14610, 1]])("hands in a genuine carried reward for quest %i", async (id, item, quantity) => {
  const q = data.questById.get(id)!;
  const small = { ...data, quests: [q], questById: new Map([[id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 59), zone: q.end!.zone!, x: q.end!.x!, y: q.end!.y!,
    bagItems: { [item]: quantity }, questLog: id === 7810 ? [] : [{ questId: id, title: q.name }] };
  const guide = await planRoute(small, { character, preferences: defaultPreferences(60) });
  expect(guide.steps.some(s => s.questId === id && s.kind === "turnin")).toBe(true);
  expect(guide.steps.some(s => s.questId === id && s.kind === "collect")).toBe(false);
});

it("explains when an actual encounter exceeds the selected party's level", async () => {
  const q = data.questById.get(5804)!;
  const world = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 59), zone: 28, x: 45, y: 69, questLog: [{ questId: q.id, title: q.name }] };
  let reasons: string[] = [];
  await planRoute(world, { character, preferences: { ...defaultPreferences(60), allowGroupQuests: true } },
    { onLevelingComplete: state => { reasons = inspectQuestCandidate(state, q.id); } });
  expect(reasons).toContain("Araj the Summoner requires player level 61 under the selected combat settings");
});
