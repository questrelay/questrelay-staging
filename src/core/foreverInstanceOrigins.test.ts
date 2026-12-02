import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { parseProfile } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("leaves the Badlands starting pin open for an Uldaman import with an unobserved exit", async () => {
  const quest = world.questById.get(2240)!; // The Hidden Chamber, ready for Prospector Stormpike.
  const catalog = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), repeatables: [], mobReputation: [] };
  const raw = { race: 3, class: 1, level: 45, questsDone: quest.preAll,
    questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }] };
  async function from(position: object) {
    const character = parseProfile(JSON.stringify({ ...raw, ...position }), catalog);
    return planRoute(catalog, { character, preferences: { ...defaultPreferences(46), dungeons: [] } });
  }
  const badlands = await from({ zone: 3 });
  for (const capture of [{ zone: 1337, zoneName: "Uldaman", x: null, y: null },
    { zone: 1517, zoneName: "Chambre des Sceaux", x: 45, y: 48 }, { zoneName: "Uldaman" }]) {
    const guide = await from(capture);
    expect(guide.steps).toEqual(badlands.steps);
    expect(guide.steps[0]).toMatchObject({ kind: "travel", zone: 1537 });
    expect(guide.steps[0].walkFrom).toBeUndefined();
    expect(guide.steps.at(-1)).toMatchObject({ kind: "turnin", questId: 2240 });
  }
  const outside = await from({ zone: 3, zoneName: "Uldaman", x: 65.2, y: 43.5 });
  expect(outside.steps[0].walkFrom).toMatchObject({ zone: 3, x: 65.2, y: 43.5 });
  expect(outside.summary.estimatedMinutes).toBeLessThan(badlands.summary.estimatedMinutes);
});

it("uses the exterior zone for recorded multi-exit instances and preserves single-entrance origins", async () => {
  const quest = world.questById.get(2240)!;
  const catalog = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), repeatables: [], mobReputation: [] };
  async function steps(zone: number, x?: number, y?: number) {
    const character = parseProfile(JSON.stringify({ race: 3, class: 1, level: 45, zone, x, y,
      questsDone: quest.preAll, questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }] }), catalog);
    return (await planRoute(catalog, { character, preferences: { ...defaultPreferences(46), dungeons: [] } })).steps;
  }
  for (const [inside, exterior] of [[209, 130], [1581, 40], [721, 1], [796, 85], [2057, 28], [2100, 405], [2557, 357]]) {
    expect(await steps(inside)).toEqual(await steps(exterior));
  }
  const stockade = world.dungeonById.get(717)!.entrance;
  expect(await steps(717)).toEqual(await steps(stockade.zone!, stockade.x!, stockade.y!));
});
