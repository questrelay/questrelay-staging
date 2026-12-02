import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import type { Dataset, EntityRef, FlightPoint } from "./types";

let world: Dataset;

beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    world = await loadDataset();
  } finally {
    vi.unstubAllGlobals();
  }
});

function stationContact(station: FlightPoint): EntityRef {
  const { id, name, zone, x, y, z } = station;
  return { type: "npc", id, name, zone, x, y, locations: [{ zone, x, y, z }] };
}

it.each([[6, 7], [7, 6]])("flies between the Ironforge city floor and Menethil Harbor (%i to %i)", async (a, b) => {
  const from = world.flightById.get(a)!, to = world.flightById.get(b)!;
  expect(world.flightById.get(6)?.z).toBeCloseTo(502.21);
  expect(world.flightById.get(7)?.z).toBeCloseTo(9.06);
  expect(world.terrain!.distance(from, to)).toBeGreaterThan(7000);

  // Isolate the movement between two visited contacts. The initial player
  // snapshot has XY only, while accepting the delivery fixes the starting floor.
  const quest = { ...world.questById.get(98300)!, start: stationContact(from), end: stationContact(to),
    zone: from.zone, preAll: [], preAny: [] };
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]),
    repeatables: [], mobReputation: [], dungeons: [] };
  const guide = await planRoute(data, {
    character: { name: "Traveler", source: "addon", race: 1, class: 8, level: 48, xp: 0,
      zone: from.zone, x: from.x, y: from.y, professions: [], questsDone: [], questLog: [],
      flightPoints: { known: [a, b], unavailable: [] },
      reputations: [{ id: 47, name: "Ironforge", value: 2999, standing: 4, min: 0, max: 3000 }] },
    preferences: { ...defaultPreferences(48), targetLevel: 48, dungeons: [], mandatoryDungeons: [],
      reputationGoals: [{ factionId: 47, target: "friendly" }] },
  });
  const pickup = guide.steps.findIndex(step => step.kind === "accept" && step.questId === quest.id);
  const turnIn = guide.steps.findIndex(step => step.kind === "turnin" && step.questId === quest.id);
  expect(pickup).toBeGreaterThanOrEqual(0);
  expect(turnIn).toBeGreaterThan(pickup);
  expect(guide.steps.slice(pickup + 1, turnIn)).toContainEqual(expect.objectContaining({
    kind: "fly", flightTo: to.id, zone: from.zone, x: from.x, y: from.y, z: from.z,
    arrival: { zone: to.zone, mapID: world.zoneById.get(to.zone)!.map!.id, x: to.x, y: to.y, z: to.z },
  }));
});
