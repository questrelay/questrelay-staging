import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { canLootNpc } from "./combat";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { summonReagentCosts } from "./questInventory";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

const trappings = { 20406: 1, 20407: 1, 20408: 1 };
async function councilSteps(ids: number[], bags: Record<number, number>, log?: CharacterProfile["questLog"]) {
  const quests = ids.map(id => world.questById.get(id)!);
  const scope = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])),
    dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 60), zone: 1377, x: 49.98, y: 36.35,
    bagItems: bags, questLog: log ?? quests.map(q => ({ questId: q.id, title: q.name })) };
  const preferences = { ...defaultPreferences(60), allowGroupQuests: true,
    reputationGoals: [{ factionId: 609, target: "exalted" as const }] };
  return (await planRoute(scope, { character, preferences })).steps.filter(s => s.questId && ids.includes(s.questId));
}

it("keeps conditional encounters out of ordinary farms for either faction and retains the resident mystic", () => {
  for (const race of [1, 2]) {
    for (const npc of [4969, 11284, 11560, 13279, 13740, 13741, 13742, 14603, 14604, 14638, 14639, 14640,
      15203, 15204, 15205, 15206, 15207, 15208, 15209, 15211, 15212, 15220, 15305, 15307, 15449, 15620,
      223340, 223542, 223543, 223544, 226982, 230146]) {
      expect(world.npcs[npc]?.requiresSummon, String(npc)).toBe(true);
      expect(canLootNpc(world, npc, 60, "group", 60, race), String(npc)).toBe(false);
    }
    expect(canLootNpc(world, 780, 60, "group", 60, race)).toBe(true);
  }
});

it("uses the issued magnets at the Dead Goliaths, and requires the tool on a carried quest", async () => {
  const quest = world.questById.get(6134)!;
  const scope = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), repeatables: [], dungeons: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 42), zone: 405, x: 47, y: 79, bagItems: {} };
  const run = (profile: Partial<CharacterProfile>) => planRoute(scope, { character: { ...character, ...profile }, preferences: defaultPreferences(43) });
  const fresh = await run({});
  expect(fresh.steps.find(s => s.kind === "collect")).toMatchObject({ questId: 6134, x: 63.71, y: 91.9, title: expect.stringMatching(/ghost magnet/i) });
  const lost = await run({ questLog: [{ questId: 6134, title: quest.name }] });
  expect(lost.steps.some(s => s.questId === 6134 && s.kind === "turnin")).toBe(false);
  const lostAtHandIn = await run({ bagItems: { 15849: 8 }, questLog: [{ questId: 6134, title: quest.name }] });
  expect(lostAtHandIn.steps.some(s => s.questId === 6134 && s.kind === "turnin")).toBe(false);
});

it("reserves one Twilight set per missing crest, including across quests", async () => {
  const noSet = await councilSteps([8361], { 20406: 1, 20408: 1 });
  expect(noSet.some(s => s.kind === "turnin")).toBe(false);
  const held = await councilSteps([8361], { 20513: 1 });
  expect(held.map(s => s.kind)).toEqual(["turnin"]);
  const three = await councilSteps([8362], { ...trappings, 20513: 2 });
  expect(three.map(s => s.kind)).toEqual(["collect", "turnin"]);
  expect(three[0].title).toMatch(/Lesser Wind Stone/);
  const shared = await councilSteps([8361, 8362], { ...trappings, 20513: 2 });
  expect(shared.filter(s => s.kind === "turnin")).toHaveLength(1);
});

it("targets a named templar only with its matching crest or verified kill credit", async () => {
  const briefing = { 20945: 1 };
  const random = await councilSteps([8537], { ...trappings, ...briefing });
  expect(random.some(s => s.kind === "turnin")).toBe(false);
  const named = await councilSteps([8537], { ...trappings, ...briefing, 20416: 1 });
  expect(named.map(s => s.kind)).toEqual(["kill", "turnin"]);
  expect(named[0].title).toMatch(/Summon and defeat Crimson Templar/);
  const credited = await councilSteps([8537], briefing, [{ questId: 8537, title: "Crimson Templar",
    objectives: [{ text: "Crimson Templar slain: 1/1", done: true }] }]);
  expect(credited.map(s => s.kind)).toEqual(["turnin"]);
});

it("budgets one set per Duke and preserves the outdoor combat constraint on level 62 elites", async () => {
  const q = world.questById.get(8538)!;
  const materials = { 20406: 4, 20407: 4, 20408: 4, 20422: 4, 20432: 1, 20433: 1, 20435: 1, 20436: 1 };
  expect(Object.fromEntries(summonReagentCosts(q.objectives))).toEqual(materials);
  const all = await councilSteps([8538], { ...materials, 20948: 1 });
  expect(all.some(s => s.kind === "turnin")).toBe(false);
  const credited = await councilSteps([8538], { 20948: 1 }, [{ questId: q.id, title: q.name,
    objectives: q.objectives.map(o => ({ text: o.name + " slain: 1/1", done: true })) }]);
  expect(credited.map(s => s.kind)).toEqual(["turnin"]);
});
