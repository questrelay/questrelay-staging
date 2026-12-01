import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("places Akiris Reeds at the Naga Explorers and keeps Brinescale Tridents at the northern skirmishers", () => {
  for (const [questId, itemId, mobId, x, y] of [
    [617, 4029, 1907, 26.2, 62.42],
    [95773, 270305, 262397, 23.07, 26.12],
  ]) {
    const point = { zone: 33, x, y };
    const objective = data.questById.get(questId)?.objectives.find(obj => obj.target === itemId);
    expect(objective?.locations).toEqual([expect.objectContaining({ source: "npc", sourceId: mobId, ...point })]);
    expect(data.items[itemId].sources).toEqual([expect.objectContaining({
      type: "npc", id: mobId, locations: [expect.objectContaining(point)],
    })]);
  }
});

it.each([
  { start: "Verifonix", race: 6, x: 36.41, y: 55.94 },
  { start: "Foreman Cozzle", race: 1, x: 42.64, y: 18.35 },
])("routes ten Singing Blue Crystals to the mining camp even when starting at $start", async ({ race, x, y }) => {
  const quest = data.questById.get(600)!;
  const world = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]) };
  const character = { ...emptyCharacter(race, 1, 49), zone: 33, x, y, questsDone: [605],
    questLog: [{ questId: quest.id, title: quest.name }] };
  const guide = await planRoute(world, { character, preferences: defaultPreferences(50) });
  const steps = decodeGuide(encodeGuide(guide)).steps.filter(step => step.questId === quest.id);
  expect(steps.map(step => step.kind)).toEqual(["collect", "turnin"]);
  const collect = steps[0];
  expect(collect).toMatchObject({ zone: 33, title: "Collect Singing Blue Crystal ×10",
    detail: expect.stringMatching(/Venture Co\. (Strip Miner|Foreman|Surveyor|Tinkerer)/),
    objectiveRefs: [{ questId: quest.id, index: 1, name: "Singing Blue Crystal" }] });
  const campSources = data.items[3917].sources.filter(source => [674, 675, 676, 677].includes(source.id));
  expect(campSources.some(source => collect.detail?.includes(data.npcs[source.id].name) &&
    source.locations?.some(point => point.zone === collect.zone && point.x === collect.x && point.y === collect.y))).toBe(true);
  expect(collect.x).toBeGreaterThanOrEqual(40);
  expect(collect.x).toBeLessThanOrEqual(44);
  expect(collect.y).toBeGreaterThanOrEqual(41);
  expect(collect.y).toBeLessThanOrEqual(46);
  expect(steps[1]).toMatchObject({ npcId: 2498, x: 27.12, y: 77.21 });
});
