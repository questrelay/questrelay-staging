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
