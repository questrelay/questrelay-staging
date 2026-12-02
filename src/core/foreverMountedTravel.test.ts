import { beforeAll, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide, encodeGuideText, guideToLua, parseProfile } from "./addon";
import { loadDataset, travelEstimate } from "./data";
import { defaultPreferences, emptyCharacter, stepTravelDetail } from "./guide";
import { GroundMountTerrain } from "./groundMountTerrain";
import { TerrainRouter } from "./terrain";
import { planRoute } from "./planner";
import { FlightRoutes } from "./flightRoutes";
import { applyPlanningOverrides } from "./planningOverrides";
import type { CharacterProfile, Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

function imported(spells?: number[]): CharacterProfile {
  return parseProfile(JSON.stringify({ ...emptyCharacter(6, 1, 49), name: "Rider", usableMountSpells: spells, usableMountBuild: 71139 }), data);
}

it("uses the Forever speed of a mount confirmed usable on this character", () => {
  expect(applyPlanningOverrides(data, imported([18990])).groundMountBonus).toBe(60);
  expect(applyPlanningOverrides(data, imported([18990, 23249])).groundMountBonus).toBe(100);
  expect(applyPlanningOverrides(data, imported([458])).groundMountBonus).toBe(60);
  for (const char of [imported(), imported([]), imported([33388, 33391]), imported([25953]), { ...imported([18990]), usableMountBuild: 71140 },
    { ...imported([18990]), usableMountBuild: undefined },
    { ...imported([18990]), source: "manual" as const },
    { ...imported(), knownSpells: [33391], bagItems: { 15290: 1 } }]) {
    expect(applyPlanningOverrides(data, char).groundMountBonus ?? 0).toBe(0);
  }
});

it("prices a real Southsea Freebooters route from Camp Taurajo with the same quest work", async () => {
  const quest = data.questById.get(887)!;
  const scope = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]),
    dungeons: [], repeatables: [], mobReputation: [] };
  const station = data.flightPoints.find(p => p.id === 77)!;
  const brigand = quest.objectives.find(o => o.target === 3381)!.locations[0];
  const route = (character: CharacterProfile) => planRoute(scope, {
    character: { ...character, zone: station.zone, x: station.x, y: station.y, questLog: [{ questId: 887, title: quest.name }] },
    preferences: { ...defaultPreferences(49), reputationGoals: [{ factionId: 470, target: "exalted" }] },
  });
  const foot = await route(imported()), mount = await route(imported([18990]));
  expect(foot.steps[0]).toMatchObject({ kind: "fly", title: "Fly to Ratchet" });
  expect(mount.steps[0]).toMatchObject({ kind: "kill", x: brigand.x, y: brigand.y });
  const rideCue = "Ride the outdoor stretch on the way to this stop.";
  expect(mount.steps[0].rideApproach).toBe(true);
  expect(stepTravelDetail(mount.steps[0])).toContain(rideCue);
  expect(encodeGuideText(mount)).toContain(rideCue);
  expect(decodeGuide(encodeGuide(mount)).steps[0].detail).toContain(rideCue);
  expect(guideToLua([mount], mount.id)).toContain(rideCue);
  expect(foot.steps.some(step => stepTravelDetail(step).includes(rideCue))).toBe(false);
  expect(mount.steps.filter(s => s.kind === "kill" || s.kind === "turnin").map(s => s.title))
    .toEqual(foot.steps.filter(s => s.kind === "kill" || s.kind === "turnin").map(s => s.title));
  const ride = applyPlanningOverrides(data, imported([18990]));
  const walkEstimate = travelEstimate(data, station, brigand);
  const mountedEstimate = travelEstimate(ride, station, brigand);
  expect(mountedEstimate.terrainYards).toBe(walkEstimate.terrainYards);
  expect(walkEstimate.minutes).toBeCloseTo(5.7955, 3);
  expect(mountedEstimate.minutes).toBeCloseTo(4.3009, 3);
  expect(ride.terrain?.rideableYards?.(station, brigand)).toBe(1758);
});

it("preserves swimming, interior, lift and instance travel estimates", () => {
  const mount = applyPlanningOverrides(data, imported([18990]));
  const legs = [
    [{ zone: 33, x: 24, y: 84 }, { zone: 33, x: 25, y: 83 }],
    [{ zone: 17, x: 62.05, y: 39.41 }, { zone: 17, x: 62.55, y: 38.41 }],
    [{ zone: 1638, x: 31.75, y: 65.87, z: 69 }, { zone: 1638, x: 31.32, y: 62.69, z: 130 }],
    [{ zone: 1581, x: 30, y: 41 }, { zone: 1581, x: 32, y: 43 }],
  ];
  for (const [from, to] of legs) {
    expect(mount.terrain?.rideableYards?.(from, to)).toBe(0);
    expect(travelEstimate(mount, from, to)).toEqual(travelEstimate(data, from, to));
  }
  expect(data.terrain?.distance(legs[2][0], legs[2][1])).toBe(Infinity);
});

it("uses riding time on the overland connection from Gadgetzan to the Steamwheedle Port boat", () => {
  const rider = applyPlanningOverrides(data, imported([18990]));
  const foot = applyPlanningOverrides(data, imported([]));
  const transfer = (world: Dataset) => new FlightRoutes(world).path(40, -1174070)?.find(leg => leg.kind === "walk");
  expect(transfer(foot)?.minutes).toBeCloseTo(2.9144, 3);
  expect(transfer(rider)?.minutes).toBeCloseTo(2.5118, 3);
  expect(transfer(rider)?.usesGroundMount).toBe(true);
  expect(transfer(foot)?.usesGroundMount).toBeFalsy();
});

it("keeps Tooga with the player on foot even when the road to Torta permits riding", async () => {
  const q = data.questById.get(1560)!;
  const scope = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const station = data.flightById.get(40)!;
  const destination = q.objectives[0].locations[0];
  const rider = imported([18990]);
  const costs = applyPlanningOverrides(scope, rider);
  const freeTravel = travelEstimate(costs, station, { ...destination, walkOnly: false });
  expect(freeTravel.usesGroundMount).toBe(true);
  expect(travelEstimate(costs, station, destination)).toEqual(travelEstimate(data, station, destination));
  const route = await planRoute(scope, { character: { ...rider, zone: station.zone, x: station.x, y: station.y,
    updatedAt: new Date().toISOString(), questLog: [{ questId: q.id, title: q.name, timeLeftSeconds: 3600, timeLeftVerified: true }] },
    preferences: defaultPreferences(50) });
  const escort = route.steps.find(s => s.kind === "explore" && s.questId === q.id);
  expect(escort?.title).toMatch(/Tooga/);
  expect(escort?.rideApproach).toBeFalsy();
  expect(route.steps.some(s => s.kind === "fly" || s.kind === "hearth")).toBe(false);
});

it("uses the synced departure spell on the Raptor Mastery hand-in and compares it with the character's mount", async () => {
  const quest = data.questById.get(194)!;
  const from = quest.objectives[0].locations[0];
  const scope = { ...data, quests: [quest], questById: new Map([[194, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...imported(), race: 6, class: 7, zone: from.zone, x: from.x, y: from.y,
    questLog: [{ questId: 194, title: quest.name, readyForTurnIn: true }] };
  const spell = { spellId: 2645, build: 71139, level: character.level, active: false, canActivate: true,
    mana: 200, manaCost: 100, castMs: 3000 } as const;
  const route = (patch: Partial<CharacterProfile>) => planRoute(scope,
    { character: { ...character, ...patch }, preferences: defaultPreferences(50) }, { background: true });
  const walking = await route({}), cast = await route({ classTravel: spell });
  const active = await route({ classTravel: { ...spell, active: true, canActivate: false, mana: 0 } });
  expect(cast.steps[0]).toMatchObject({ kind: "turnin", questId: 194, travelSpell: 2645 });
  expect(active.steps[0].travelSpell).toBe(2645);
  const saving = (740 / 7) * (1 - 1 / 1.4);
  expect((walking.steps[0].time! - cast.steps[0].time!) * 60).toBeCloseTo(saving - 3, 4);
  expect((walking.steps[0].time! - active.steps[0].time!) * 60).toBeCloseTo(saving, 4);
  for (const text of [stepTravelDetail(cast.steps[0]), decodeGuide(encodeGuide(cast)).steps[0].detail,
    guideToLua([cast], cast.id)]) expect(text).toContain("Ghost Wolf");
  const mount = await route({ classTravel: spell, usableMountSpells: [18990] });
  expect(mount.steps[0].rideApproach).toBe(true);
  expect(mount.steps[0].travelSpell).toBeUndefined();
  for (const patch of [{ classTravel: spell, source: "manual" as const }, { classTravel: spell, class: 1 },
    { knownSpells: [2645] }, { classTravel: { ...spell, mana: 99 } }]) {
    const unconfirmed = await route(patch);
    expect(unconfirmed.steps[0].time).toBe(walking.steps[0].time);
    expect(unconfirmed.steps[0].travelSpell).toBeUndefined();
  }
});

it("disables baked station keys for a different walking graph", async () => {
  const file = await readFile("public/data/forever/ground-mounts.bin");
  const actual = await readFile("public/data/forever/terrain.bin");
  const mask = new GroundMountTerrain(Uint8Array.from(file).buffer);
  const contents = Uint8Array.from(actual);
  await mask.verifyWalkGraph(contents.buffer);
  const terrain = new TerrainRouter(contents.buffer, data.zoneById, mask);
  const station = data.flightPoints.find(p => p.id === 77)!;
  const brigand = data.questById.get(887)!.objectives.find(o => o.target === 3381)!.locations[0];
  expect(terrain.rideableYards(station, brigand)).toBe(1758);
  // An already-active form cannot be carried across the station's buildings,
  // but the outdoor return starts with 403 continuous yards before the break.
  expect(terrain.rideableYards(station, brigand, true)).toBe(0);
  expect(terrain.rideableYards(brigand, station, true)).toBe(403);
  const different = contents.slice();
  different[0] ^= 1;
  await mask.verifyWalkGraph(different.buffer);
  expect(terrain.rideableYards(station, brigand)).toBe(0);
  expect(terrain.rideableYards(brigand, station, true)).toBe(0);
  expect(terrain.groundMountBonus([18990], 71139)).toBe(0);
  expect(terrain.rideableYards({ zone: 17, x: 42, y: 70 }, { zone: 17, x: 42.2, y: 70.3 })).toBe(0);
});

it("prices real quest legs across zones, preserving their separate directional paths", () => {
  const mount = applyPlanningOverrides(data, imported([18990]));
  const from = { zone: 85, x: 59.45, y: 52.4 };
  const to = { zone: 130, x: 42.8, y: 40.86 };
  // The full floor traces for Delivery to Silverpine Forest contain 7 and 9
  // swim edges respectively. Only each direction's longest dry run qualifies.
  expect(mount.terrain?.rideableYards?.(from, to)).toBe(345);
  expect(mount.terrain?.rideableYards?.(to, from)).toBe(396);
  expect(travelEstimate(mount, from, to).terrainYards).toBe(travelEstimate(data, from, to).terrainYards);
});

it("uses the overland Blackrock route when returning The Good Stuff with a mount", async () => {
  const quest = data.questById.get(4286)!;
  const point = quest.objectives[0].locations.find(p => p.zone === 51 && p.x === 29.36)!;
  const scope = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]),
    dungeons: [], repeatables: [], mobReputation: [] };
  const route = (spells: number[]) => planRoute(scope, {
    character: { ...imported(spells), race: 1, level: quest.level, zone: point.zone, x: point.x, y: point.y,
      bagItems: { [quest.objectives[0].target!]: quest.objectives[0].amount },
      questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }] },
    preferences: defaultPreferences(quest.level + 1),
  }, { background: true });
  const walking = await route([]), riding = await route([458]);
  expect(walking.steps[0]).toMatchObject({ kind: "fly", title: "Fly to Morgan's Vigil" });
  expect(riding.steps[0]).toMatchObject({ kind: "travel", zone: 46, rideApproach: true });
  expect(decodeGuide(encodeGuide(riding)).steps[0].detail).toContain("Ride the outdoor stretch");
  expect(riding.steps[1]).toMatchObject({ kind: "turnin", questId: 4286, npcId: 9177 });
  const end = { zone: 46, x: 84.56, y: 68.68 };
  expect(data.terrain?.rideableYards?.(point, end)).toBe(1138);
  expect(data.terrain?.rideableYards?.(end, point)).toBe(483);
  // A nearby unindexed floor has the same longest dry run when traced. Its
  // winding approach gets no credit without a stored proof for this pair.
  expect(data.terrain?.rideableYards?.({ zone: 51, x: 29.7, y: 84.1 }, end)).toBe(0);
});

it.each([
  { id: 351, start: { zone: 17, x: 44.46, y: 59.1 }, active: false, destination: "Gadgetzan", boarding: false, arrival: true },
  { id: 5156, start: { zone: 16, x: 59.51, y: 31.3, z: 97 }, active: true, destination: "Bloodvenom Post", boarding: true, arrival: false },
])("shows the riding instruction on the correct side of the flight to $destination", async ({ id, start, active, destination, boarding, arrival }) => {
  const q = data.questById.get(id)!;
  const scope = { ...data, quests: [q], questById: new Map([[id, q]]), children: new Map(), dungeons: [], repeatables: [], mobReputation: [] };
  for (const mounted of [true, false]) {
    const character = { ...imported(mounted ? [18990] : []), ...start, level: Math.max(49, q.level),
      questsDone: [...q.preAll, ...q.preAny], questLog: active ? [{ questId: id, title: q.name }] : [] };
    const guide = await planRoute(scope, { character, preferences: defaultPreferences(character.level + 1) }, { background: true });
    const [fly, quest] = guide.steps;
    expect(fly).toMatchObject({ kind: "fly", title: `Fly to ${destination}` });
    expect(quest.questId).toBe(id);
    expect(Boolean(fly.rideApproach)).toBe(mounted && boarding);
    expect(Boolean(quest.rideApproach)).toBe(mounted && arrival);
    if (mounted && arrival) expect(quest.walkFrom).toMatchObject({ zone: fly.arrival?.zone, x: fly.arrival?.x, y: fly.arrival?.y });
    const addon = decodeGuide(encodeGuide(guide)).steps;
    expect(addon.slice(0, 2).map(s => Boolean(s.detail?.includes("Ride the outdoor stretch"))))
      .toEqual([mounted && boarding, mounted && arrival]);
  }
});

it("finishes the Gadgetzan taxi at the same time for riders and walkers, before traveling to the distress beacon", async () => {
  const quest = data.questById.get(351)!;
  const scope = { ...data, quests: [quest], questById: new Map([[351, quest]]),
    children: new Map(), dungeons: [], repeatables: [], mobReputation: [] };
  const station = data.flightById.get(77)!;
  for (const mounted of [false, true]) {
    const character = { ...imported(mounted ? [18990] : []), zone: station.zone, x: station.x, y: station.y };
    const result = await planRoute(scope, { character, preferences: defaultPreferences(50) }, { background: true });
    const [taxi, beacon, delivery] = result.steps;
    expect(taxi.title).toBe("Fly to Gadgetzan");
    // 18 seconds to interact, one minute to board and 3.628 minutes in flight.
    expect(taxi.time! - taxi.landingWalkMinutes!).toBeCloseTo(4.928, 6);
    expect(taxi.landingWalkMinutes).toBeCloseTo(mounted ? 3.543021 : 4.375164, 5);
    expect(taxi.journeyDestination).toMatchObject({ zone: beacon.zone, x: beacon.x, y: beacon.y, z: beacon.z });
    expect(beacon.time).toBeCloseTo(mounted ? 51.565638 : 52.397781, 5);
    expect(delivery.time).toBeCloseTo(mounted ? 56.135873 : 56.968016, 5);
    expect(result.summary.estimatedMinutes).toBe(delivery.time);
  }
});
