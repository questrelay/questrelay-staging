import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("uses witnessed outdoor opens for the quest item without assuming a rate, respawn or shared supply", () => {
  for (const [quest, item, object, zone] of [
    [93041,255945,587276,16651], [93787,262640,616740,16591], [94842,266156,626594,16591],
    [94923,266884,624202,16591], [94931,266897,624265,16591], [95123,268346,629451,16591],
    [95156,268536,629484,16591], [95261,268664,630588,16591], [95426,274975,654618,16591],
    [95561,271431,645233,16591], [95934,271611,648590,16591], [95975,271823,648994,16591],
    [96009,271877,645516,16591], [96063,272004,649232,16591], [97328,277953,661518,33],
    [97534,278191,666694,440], [97884,278868,668295,16591],
  ]) {
    const objective = world.questById.get(quest)?.objectives.find(o => o.target === item);
    expect(objective?.locations.length, String(quest)).toBeGreaterThan(0);
    for (const point of objective!.locations) {
      expect(point).toEqual({ zone, area: zone, x: expect.any(Number), y: expect.any(Number), source: "object", sourceId: object, observedLoot: true });
      expect(world.objects[object].locations).toContainEqual(expect.objectContaining({zone, x: point.x, y: point.y}));
    }
    expect(world.items[item]?.sources.some(s => s.id === object && s.locations?.length)).toBeFalsy();
  }
  expect(world.questById.get(93041)?.repObjectives).toContainEqual([92, 9000]);
  expect(world.questById.get(95124)?.objectives.find(o => o.target === 268506)?.locations).toEqual([]);
});

it("guides a player to the marsh gas vents and skips the trip when the vials are already in the bags", async () => {
  const q = world.questById.get(96063)!;
  const data = { ...world, quests: [q], questById: new Map([[q.id, q]]), children: new Map(), dungeons: [], repeatables: [], mobReputation: [] };
  const route = (bags: Record<number, number>) => {
    const character = { ...emptyCharacter(1, 1, 40), zone: 16591, x: 68.18, y: 48.71, bagItems: bags };
    return planRoute(data, { character, preferences: defaultPreferences(41) });
  };
  const fresh = await route({});
  const gather = fresh.steps.find(s => s.questId === q.id && s.kind === "collect");
  expect(gather?.detail).toContain("Gather from Marsh Gas Vent");
  expect(q.objectives[0].locations).toContainEqual(expect.objectContaining({zone:gather?.zone,x:gather?.x,y:gather?.y}));
  const stocked = await route({272004:8});
  expect(stocked.steps.some(s => s.questId === q.id && s.kind === "collect")).toBe(false);
  expect(stocked.steps.some(s => s.questId === q.id && s.kind === "turnin")).toBe(true);
});
