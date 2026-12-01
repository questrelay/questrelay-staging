import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

const reeds = 617, tridents = 95773;
let world: Dataset;

beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const data = await loadDataset();
    const quests = [reeds, tridents].map(id => data.questById.get(id)!);
    world = { ...data, quests, questById: new Map(quests.map(q => [q.id, q])),
      repeatables: [], mobReputation: [], dungeons: [] };
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each([0, 10])("exports the actual Stranglethorn collection camps with %i tridents in the bags", async count => {
  const guide = await planRoute(world, {
    character: {
      name: "Tester", race: 6, class: 1, source: "addon", level: 48, xp: 0, zone: 33, x: 22.3, y: 29.1,
      professions: [], questsDone: [], bagItems: { 270305: count },
      questLog: world.quests.map(q => ({ questId: q.id, title: q.name })),
    },
    preferences: { ...defaultPreferences(48), targetLevel: 49, reputationGoals: [], dungeons: [], mandatoryDungeons: [] },
  });
  const steps = decodeGuide(encodeGuide(guide)).steps;
  const stops = steps.filter(step => step.kind === "collect");
  expect(stops).toHaveLength(count === 10 ? 1 : 2);
  expect(stops.find(step => step.questId === reeds)).toMatchObject({
    zone: 33, x: 26.2, y: 62.42, detail: expect.stringContaining("Naga Explorer"),
  });
  if (count === 0) {
    expect(stops.find(step => step.questId === tridents)).toMatchObject({
      zone: 33, x: 23.07, y: 26.12, detail: expect.stringContaining("Brinescale Skirmisher"),
    });
  }
  expect(steps.filter(step => step.kind === "turnin").map(step => step.questId).sort()).toEqual([reeds, tridents]);
});
