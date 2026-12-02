import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { eligibleItemLocations } from "./combat";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function questSteps(id: number, race: number, level: number, x: number, y: number) {
  const quest = data.questById.get(id)!;
  const world = { ...data, quests: [quest], questById: new Map([[id, quest]]) };
  const character = { ...emptyCharacter(race, 1, level), zone: quest.zone, x, y,
    questLog: [{ questId: id, title: quest.name }] };
  const guide = await planRoute(world, { character, preferences: defaultPreferences(level + 1) });
  return guide.steps.filter(step => step.questId === id);
}

it.each([1, 2])("chooses an eligible Riverglades eye farm for race %i", async race => {
  const quest = data.questById.get(95121)!;
  const eye = quest.objectives.find(o => o.target === 268344)!;
  const candidates = (level: number) => eligibleItemLocations(data, eye, level, "solo", quest.level, race, [])
    .map(p => p.sourceId);
  expect(candidates(38)).toContain(255898); // Murloc Oracle, level 38–39
  expect(candidates(38)).not.toContain(256801); // Murloc Warrior, level 40–41
  expect(candidates(39)).toContain(256801);
  const steps = await questSteps(95121, race, 38, 65.4, 73.91);
  expect(steps.find(s => s.title.includes("Saltwater Murloc Eye"))?.detail).toContain("Murloc Oracle");
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it.each([1, 2])("waits for the Eastsea fights and routes to the Bombardier for race %i", async race => {
  for (const [quest, level] of [[95119, 41], [95122, 43]]) {
    const early = await questSteps(quest, race, level - 1, 80, 35);
    expect(early.some(s => s.kind === "kill")).toBe(false);
    const ready = await questSteps(quest, race, level, 80, 35);
    expect(ready.filter(s => s.kind === "kill")).toHaveLength(2);
    expect(ready.at(-1)?.kind).toBe("turnin");
    if (quest === 95122) {
      expect(ready.find(s => s.title.includes("Bombardier"))).toMatchObject({ zone: 16591, x: 78.23, y: 34.71 });
    }
  }
});

it("waits for the higher-level Cinderscale Warriors in Clear 'em Out", async () => {
  const early = await questSteps(95792, 1, 39, 30, 73);
  expect(early.some(s => s.kind === "kill")).toBe(false);
  const ready = await questSteps(95792, 1, 40, 30, 73);
  expect(ready.find(s => s.title.includes("Cinderscale Warrior"))?.kind).toBe("kill");
});
