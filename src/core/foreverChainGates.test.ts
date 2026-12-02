import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { applyPlanningOverrides } from "./planningOverrides";
import type { Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("requires actual zone and faction unlocks, including either faction's note for Stepping Stones", () => {
  const stones = data.questById.get(79192)!;
  expect(stones.preAll).toEqual([]);
  expect(stones.preAny).toEqual([79007, 79008]);
  for (const [quest, prerequisite] of [[92744, 92742], [95748, 629], [98815, 484],
    [93226, 93224], [93227, 93224], [94872, 93225], [94873, 93225]]) {
    expect(data.questById.get(quest)?.preAll, String(quest)).toContain(prerequisite);
  }
  expect(data.questById.get(93226)).toMatchObject({ start: { id: 5396 }, end: { id: 253139 }, repObjectives: [[93, 0]] });
  expect(data.questById.get(92458)).toMatchObject({ preAll: [92432], breadcrumb: [] });
});

it("counts distinct donated books at the library reward boundaries for either faction", async () => {
  for (const [id, minimum, previous] of [[97286, 1, 0], [78150, 10, 0], [79536, 20, 78150], [82208, 25, 79536]]) {
    const q = data.questById.get(id)!;
    const donations = q.preAny.filter(book => data.questById.has(book));
    expect(donations).toHaveLength(38);
    const world = { ...data, quests: [q], questById: new Map([[id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
    for (const [race, zone, librarian] of [[1, 1519, 211033], [5, 1497, 211022]]) {
      const character = { ...emptyCharacter(race, 8, Math.max(20, q.level)), zone, x: 50, y: 50 };
      const mapped = applyPlanningOverrides(world, character).questById.get(id)!;
      expect(mapped.start).toMatchObject({ id: librarian, zone });
      expect(mapped.end).toMatchObject({ id: librarian, zone });
      const catalog = applyPlanningOverrides(data, character);
      for (const donation of donations) {
        expect(catalog.questById.get(donation)).toMatchObject({ start: { id: librarian }, end: { id: librarian }, instantTurnIn: true });
      }
      for (const count of [minimum - 1, minimum]) {
        const questsDone = [...(previous ? [previous] : []), ...donations.slice(0, count)];
        if (count) questsDone.push(donations[0]);
        const guide = await planRoute(world, { character: { ...character, questsDone }, preferences: defaultPreferences(character.level + 1) });
        expect(guide.steps.some(s => s.questId === id && s.kind === "turnin"), String(id)).toBe(count === minimum);
      }
    }
  }
});

it("takes Elemental Aid through the shaman's own Air Totem rite and Razorfen Kraul", async () => {
  const dungeon = data.dungeonById.get(491)!;
  const run = async (id: number, race: number, questsDone: number[], visit = true, hasNote = false, cls = 7) => {
    const quest = data.questById.get(id)!;
    const instance = { ...dungeon, quests: dungeon.quests.filter(questId => questId === id) };
    const world = { ...data, quests: [quest], questById: new Map([[id, quest]]), children: new Map(),
      dungeons: [instance], dungeonById: new Map([[instance.id, instance]]), repeatables: [], mobReputation: [] };
    const start = quest.start!;
    const character = { ...emptyCharacter(race, cls, 39), zone: start.zone!, x: start.x!, y: start.y!, questsDone,
      bagItems: hasNote ? { 274463: 1 } : {} as Record<number, number> };
    const preferences = { ...defaultPreferences(40), dungeons: visit ? [491] : [], mandatoryDungeons: [] };
    const guide = await planRoute(world, { character, preferences }, { background: true });
    return guide.steps.filter(s => s.questId === id || s.questRewards?.some(reward => reward.id === id));
  };

  for (const [id, race, rite] of [[79360, 2, 1531], [79360, 6, 1532], [79360, 96, 96136], [96264, 3, 94789]]) {
    const steps = await run(id, race, [rite]);
    expect(steps.map(s => s.kind), String(rite)).toEqual(["accept", "dungeon", "turnin"]);
    expect(steps[1].dungeonId).toBe(491);
    expect(steps[2].zone).toBe(data.questById.get(id)!.end!.zone);
  }
  expect(await run(79360, 6, [])).toEqual([]);
  expect(await run(96264, 3, [1532])).toEqual([]);
  expect(await run(79360, 2, [1531], true, false, 1)).toEqual([]);
  expect(await run(79360, 6, [1532], false)).toEqual([]);
  expect((await run(79360, 6, [1532], false, true)).map(s => s.kind)).toEqual(["accept", "turnin"]);
});

it("continues the Horde shaman weapon chain for a Windshaper Skyborne after Eyes on the Sky", async () => {
  const quest = data.questById.get(79361)!;
  const world = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    dungeons: [], dungeonById: new Map(), repeatables: [], mobReputation: [] };
  const run = async (race: number, completed: number[]) => {
    const start = quest.start!;
    const character = { ...emptyCharacter(race, 7, 38), zone: start.zone!, x: start.x!, y: start.y!, questsDone: completed,
      bagItems: Object.fromEntries(quest.objectives.map(o => [o.target!, o.amount])) };
    const guide = await planRoute(world, { character, preferences: defaultPreferences(39) }, { background: true });
    return guide.steps.filter(s => s.questId === quest.id).map(s => s.kind);
  };
  expect(await run(96, [79364])).toEqual(["accept", "turnin"]);
  expect(await run(2, [79364])).toEqual(["accept", "turnin"]);
  expect(await run(96, [])).toEqual([]);
  expect(await run(3, [79364])).toEqual([]);
});
