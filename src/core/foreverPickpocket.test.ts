import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide, guideFromFile } from "./addon";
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

it("keeps the documented normal-corpse exceptions and separate pocket rates", () => {
  const sources = (id: number) => world.items[id].sources;
  expect(sources(16885).filter(s => s.type === "npc").map(s => s.id)).toEqual([10987]);
  expect(sources(16885).some(s => s.id === 10475)).toBe(false); // No 100% junkbox from Scholomance Students.
  expect(sources(17124).filter(s => s.id === 2241).map(s => [s.type, s.chance])).toEqual([
    ["pickpocket", 0.796666], ["npc", 0.000814459],
  ]);
  for (const [item, npc] of [[929, 7307], [1529, 3983], [8932, 12179]]) {
    expect(sources(item).filter(s => s.id === npc).map(s => s.type)).toEqual(["pickpocket"]);
    expect(sources(item).some(s => s.type === "vendor" || s.type === "npc")).toBe(true);
  }
  // The Forever item tooltip separately attributes flowers to looted Forest Oozes.
  expect(sources(3421).filter(s => s.id === 8766).map(s => [s.type, s.chance])).toEqual([
    ["pickpocket", 0.042465], ["npc", 0.0055],
  ]);
});

it("only allows a rogue to pickpocket for unopened junkboxes", () => {
  const quest = world.questById.get(8249)!;
  for (const [race, cls] of [[1, 1], [6, 1], [2, 7], [3, 4], [2, 4]]) {
    const index = new PlannerQuestIndex(world, { character: emptyCharacter(race, cls, 59), preferences: defaultPreferences(60) });
    const points = index.workObjectives(quest, 59, "solo")?.[0].locations ?? [];
    expect(points.some(p => p.source === "pickpocket")).toBe(cls === 4);
    expect(points.some(p => p.source === "npc" && p.sourceId !== 10987)).toBe(false);
    if (race === 3) expect(points.some(p => world.npcs[p.sourceId ?? 0]?.name === "Theramore Guard")).toBe(false);
  }
  const rogue = emptyCharacter(2, 4, 59);
  for (const trained of [false, true]) {
    const character = { ...rogue, checkedSpells: [921], knownSpells: trained ? [921] : [] };
    const index = new PlannerQuestIndex(world, { character, preferences: defaultPreferences(60) });
    expect(index.workObjectives(quest, 59, "solo")?.[0].locations.some(p => p.source === "pickpocket") ?? false).toBe(trained);
  }
});

it.each([[8249, 1], [98529, 4]])("delivers five carried, unopened boxes under synced quest %i", async (id, cls) => {
  const quest = world.questById.get(id)!;
  const dataset = { ...world, quests: [quest], questById: new Map([[id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, cls, 59), zone: 36, x: 84.45, y: 80.32, bagItems: { 16885: 5 },
    questLog: [{ questId: id, title: quest.name, objectives: [] }] };
  const guide = await planRoute(dataset, { character, preferences: defaultPreferences(60) });
  expect(guide.steps.some(s => s.questId === id && s.kind === "collect")).toBe(false);
  const handIn = guide.steps.find(s => s.questId === id && s.kind === "turnin");
  expect(handIn?.npcId).toBe(6707);
  expect(handIn?.xp ?? 0).toBe(0);
  expect(world.questById.get(6701)?.xp).toBe(0);
  expect(world.questById.get(98529)).toMatchObject({ classes: 8, liveOffer: expect.stringMatching(/Fahrad/), unavailableWhileActive: 8249 });
});

it("crosses to the denser Blackrock Slayer camp for junkboxes even when the rogue starts at the four-spawn pin", async () => {
  const original = world.questById.get(8249)!;
  const item = world.items[16885];
  const slayer = item.sources.find(s => s.type === "pickpocket" && s.id === 7027)!;
  const quest = { ...original, objectives: [{ ...original.objectives[0], locations: [] }] };
  const dataset = { ...world, quests: [quest], questById: new Map([[8249, quest]]), dungeons: [], repeatables: [], mobReputation: [],
    items: { ...world.items, 16885: { ...item, sources: [slayer] } } };
  const character = { ...emptyCharacter(2, 4, 59), zone: 46, x: 41.79, y: 55.7,
    questLog: [{ questId: 8249, title: quest.name, objectives: [] }] };
  const guide = await planRoute(dataset, { character, preferences: defaultPreferences(60) });
  const step = guide.steps.find(s => s.questId === 8249 && s.kind === "collect");
  expect(step).toMatchObject({ x: 43.82, y: 36.77, title: "Pickpocket Heavy Junkbox ×5", detail: expect.stringContaining("Blackrock Slayer") });
  expect(step?.xp ?? 0).toBe(0);
});

it("exports stealth directions, kill-free XP and the original item count for Silixiz's key", async () => {
  const original = world.questById.get(2478)!;
  const objective = original.objectives.find(o => o.target === 8072)!;
  const quest = { ...original, objectives: [objective] };
  const dataset = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 4, 26), zone: 17, x: 54.8, y: 5.97, questsDone: [...quest.preAll, ...quest.preAny],
    questLog: [{ questId: quest.id, title: quest.name, objectives: [] }] };
  const guide = await planRoute(dataset, { character, preferences: defaultPreferences(27) });
  const steps = decodeGuide(encodeGuide(guide)).steps;
  const step = steps.find(s => s.objectiveRefs?.some(o => o.questId === 2478 && o.index === objective.i));
  expect(step?.title).toMatch(/pickpocket.+tower key/i);
  expect(step?.detail).toMatch(/stealth.+Foreman Silixiz/i);
  expect(step?.npcId).toBe(7287);
  expect(step?.xp ?? 0).toBe(0);
  const originalCard = guide.steps.find(s => s.kind === "collect" && s.questId === 2478)!;
  const old = { ...originalCard, title: "Collect Silixiz's Tower Key", detail: "Loot from Foreman Silixiz · Quest: Mission: Possible But Not Probable",
    npcId: undefined, npcName: undefined, xp: 120, minCombatLevel: 20 };
  const custom = [{ ...old, detail: old.detail + " · meet group" }, { ...old, x: 44 }, { ...old, questId: 1 },
    { ...old, objectiveRefs: [{ questId: 2478, index: 5 }, { questId: 2478, index: 4 }] }];
  const repaired = guideFromFile(JSON.stringify({ ...guide, steps: [old, ...custom] })).steps;
  expect(repaired[0]).toMatchObject({ id: old.id, title: step?.title, detail: step?.detail, npcId: 7287 });
  expect(repaired[0].xp).toBeUndefined();
  expect(repaired[0].minCombatLevel).toBeUndefined();
  expect(repaired.slice(1)).toEqual(custom);
});
