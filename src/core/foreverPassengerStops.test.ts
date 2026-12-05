import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuideText, guideToLua, parseProfile } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { createRoutePlanner, planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("retains the Hammerfall landing separately from the Grom'gol boarding pin in both addon exports", async () => {
  const q = world.questById.get(638)!;
  const scope = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(6, 1, 49), zone: 33, x: 32.51, y: 29.28,
    questLog: [{ questId: q.id, title: q.name, readyForTurnIn: true }] };
  const guide = await planRoute(scope, { character, preferences: defaultPreferences(50) });
  const landing = { zone: 45, mapID: world.zoneById.get(45)!.map!.id, x: 73.06, y: 32.62 };
  const expected = { zone: 33, x: 32.51, y: 29.28, flightTo: 17, arrival: landing };
  expect(guide.steps.find(s => s.kind === "fly")).toMatchObject(expected);
  expect(decodeGuide(encodeGuideText(guide)).steps.find(s => s.kind === "fly")).toMatchObject(expected);
  expect(guideToLua([guide], guide.id)).toContain(`arrival={zone=45,mapID=${landing.mapID},x=73.06,y=32.62}`);
});

it("boards the Deeprun Tram inside Tinker Town and finds Nipsy at the other platform", async () => {
  const q = world.questById.get(6662)!;
  const data = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const guide = await planRoute(data, {
    character: { ...emptyCharacter(3, 1, 12), questsDone: [6661], bagItems: {},
      zone: 1537, x: 76.41, y: 51.23 }, preferences: defaultPreferences(13),
  });
  const boarding = { zone: 1537, x: 76.41, y: 51.23 };
  const arrival = { zone: 1519, x: 69.00, y: 30.94 };
  const tram = guide.steps.find(step => step.kind === "transport");
  expect(tram).toMatchObject({ ...boarding, arrival: { ...arrival, z: 91.80 }, title: expect.stringContaining("tram") });
  expect(guide.steps.find(s => s.kind === "accept")).toMatchObject({ ...boarding, detail: expect.stringMatching(/Monty.*Ironforge platform/i) });
  expect(guide.steps.find(s => s.kind === "turnin")).toMatchObject({ ...arrival, detail: expect.stringMatching(/Nipsy.*Stormwind platform/i) });
  expect(decodeGuide(encodeGuideText(guide)).steps.find(s => s.kind === "transport")).toMatchObject(boarding);
  const rats = world.questById.get(6661)!;
  expect(rats.objectives.find(o => o.target === 13016)).toMatchObject({ locations: [expect.objectContaining(boarding)], instruction: expect.stringMatching(/Ironforge platform/i) });
});

it("uses passenger docks for both factions, including the one-way Southshore call", () => {
  const edges = [...world.flightTransports.values()].flat().filter(e => ["boat", "zeppelin", "skycutter", "tram"].includes(e.kind));
  expect(edges.every(e => e.from < 0 && e.to < 0)).toBe(true);
  const stops = (a: string, b: string, kind: string) => edges.filter(e => e.kind === kind &&
    world.flightById.get(e.from)!.name.startsWith(a) && world.flightById.get(e.to)!.name.startsWith(b));
  const neutral = stops("Booty Bay", "Ratchet", "boat");
  expect(neutral).toHaveLength(1);
  expect(world.flightById.get(neutral[0].from)).toMatchObject({ zone: 33, x: 26.08, y: 73.35, factionMask: 3 });
  expect(stops("Menethil", "Auberdine", "boat")).toHaveLength(0);
  for (const [a,b] of [["Menethil", "Southshore"], ["Southshore", "Auberdine"], ["Auberdine", "Menethil"]]) {
    expect(stops(a, b, "boat")).toHaveLength(1);
  }
  const org = stops("Orgrimmar", "Undercity", "zeppelin")[0];
  expect(world.flightById.get(org.from)).toMatchObject({ zone: 14, x: 50.82, y: 13.54, z: 54 });
  expect(world.flightById.get(org.to)).toMatchObject({ zone: 85, x: 60.74, y: 58.87, z: 97 });
});

it("guides a Menethil passenger to Auberdine with one boarding and a stay-aboard instruction at Southshore", async () => {
  const quest = world.questById.get(730)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const dock = world.flightById.get(-1170116)!;
  const guide = await planRoute(data, {
    character: { ...emptyCharacter(3, 1, 14), zone: dock.zone, x: dock.x, y: dock.y, bagItems: {},
      questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }],
      flightPoints: { known: [], unavailable: world.flightPoints.filter(s => s.id > 0).map(s => s.id) } },
    preferences: { ...defaultPreferences(15), dungeons: [] },
  });
  const cards = guide.steps.filter(s => s.kind === "transport");
  expect(cards).toHaveLength(1);
  expect(cards[0]).toMatchObject({ zone: 11, arrival: { zone: 148 }, passengerTiming: { service: 5 },
    detail: expect.stringMatching(/stay aboard at Southshore/i) });
  expect(decodeGuide(encodeGuideText(guide)).steps.find(s => s.kind === "transport")).toMatchObject({
    zone: 11, arrival: { zone: 148 }, detail: expect.stringMatching(/stay aboard at Southshore/i),
  });
});

it("catches the Feathermoon ferry for Zapped Giants or crosses directly when the approach misses it", async () => {
  const quest = world.questById.get(7003)!;
  const scope = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const dock = world.flightById.get(-1006817)!;
  const cycleStart = 1_796_200_000, period = 317.0452004189944;
  const realm = "Forever", playerGuid = "Player-1-AB";
  const request = { character: { ...emptyCharacter(1, 1, 50), source: "addon" as const, realm, playerGuid,
    zone: dock.zone, x: dock.x, y: dock.y, z: dock.z, hearth: "", updatedAt: new Date(cycleStart * 1000).toISOString(),
    questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }],
    passengerSnapshot: { realm, playerGuid, build: 71309, since: cycleStart - 90,
      routes: [[8, cycleStart % period, cycleStart - 1] as [number, number, number]] },
    flightPoints: { known: [], unavailable: world.flightPoints.filter(s => s.id > 0).map(s => s.id) } },
    preferences: { ...defaultPreferences(51), dungeons: [] } };
  const now = vi.spyOn(Date, "now");
  try {
    // The planner includes 18 seconds to reach the pier. The ferry departs at second 60.
    now.mockReturnValue((cycleStart + 41) * 1000);
    const generate = createRoutePlanner(scope, request);
    const aboard = await generate();
    now.mockReturnValue((cycleStart + 43) * 1000);
    const missed = await generate();
    expect(aboard.steps.map(s => s.kind)).toEqual(["transport", "turnin"]);
    expect(aboard.steps[0]).toMatchObject({ title: expect.stringContaining("Forgotten Coast dock") });
    expect(aboard.steps[0].passengerTiming!.waitMinutes * 60).toBeCloseTo(1, 4);
    expect(aboard.timedStartBy).toBe((cycleStart + 42) * 1000);
    expect(missed.steps.map(s => s.kind)).toEqual(["turnin"]);
    expect(missed.steps[0].travelMinutes).toBeGreaterThan(3);
    expect(aboard.summary.estimatedMinutes).toBeLessThan(missed.summary.estimatedMinutes);
    now.mockReturnValue((cycleStart + 941) * 1000);
    const expired = await generate();
    expect(expired.steps.map(s => s.kind)).toEqual(["turnin"]);
    expect(expired.timedStartBy).toBeUndefined();
    // A character still airborne cannot establish an arrival time at the pier.
    now.mockReturnValue((cycleStart + 20) * 1000);
    const inbound = await planRoute(scope, { ...request, startingFlightPoint: 41,
      character: { ...request.character, onTaxi: true, x: undefined, y: undefined,
        flightPoints: { known: [41], unavailable: request.character.flightPoints.unavailable.filter(id => id !== 41) } } });
    expect(inbound.timedStartBy).toBeUndefined();
    expect(inbound.steps.map(s => s.kind)).toEqual(["turnin"]);
  } finally { now.mockRestore(); }
});

it("prices a confirmed flight-point discovery before choosing which ready quest to visit", async () => {
  const quests = [773, 1115].map(id => world.questById.get(id)!); // Rite of Wisdom and The Rumormonger
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const stops = world.flightPoints.filter(s => s.id > 0 && ((s.factionMask ?? 3) & 2)).map(s => s.id);
  const otherStops = stops.filter(id => id !== 23);
  const run = (known: number[], unavailable: number[], coords: { x?: number; y?: number }) => planRoute(data, {
    character: { ...emptyCharacter(6, 1, 50), zone: 1637, ...coords, hearth: "",
      questsDone: quests.flatMap(q => [...q.preAll, ...q.preAny]),
      questLog: quests.map(q => ({ questId: q.id, title: q.name, readyForTurnIn: true })), flightPoints: { known, unavailable } },
    preferences: { ...defaultPreferences(51), dungeons: [], mandatoryDungeons: [] },
  });
  const byMaster = { x: 54.22, y: 68.03 };
  const harbor = await run([], stops, byMaster);
  expect(harbor.steps[0]).toMatchObject({ kind: "talk", flightTo: 23 });
  expect(harbor.steps[1].title).toMatch(/zeppelin to Grom'gol/);
  expect(harbor.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([1115, 773]);
  expect(harbor.steps.some(s => s.title.includes("boat to Ratchet"))).toBe(true);
  expect(harbor.summary.estimatedMinutes).toBeLessThan(33);

  const connections = await run(otherStops, [23], byMaster);
  expect(connections.steps[0]).toMatchObject({ kind: "talk", flightTo: 23 });
  expect(connections.steps[1].title).toMatch(/zeppelin to Grom'gol/);
  expect(connections.steps.filter(s => s.kind === "fly").map(s => s.flightTo)).toEqual([18, 22]);
  expect(connections.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([1115, 773]);
  expect(connections.summary.estimatedMinutes).toBeLessThan(harbor.summary.estimatedMinutes);

  const known = await run([23], otherStops, byMaster);
  expect(known.steps[0].title).toMatch(/zeppelin to Grom'gol/);
  const cityOnly = await run([], stops, {});
  expect(cityOnly.steps[0].title).toMatch(/zeppelin to Grom'gol/);
  expect(cityOnly.steps[0].walkFrom).toBeUndefined();
});

it.each([
  [730, "Trouble In Darkshore?", true],
  [6344, "Nessa Shadowsong", false],
] as const)("leaves Darnassus through its portal for %s when the city position is missing", async (id, title, needsBoat) => {
  const quest = world.questById.get(id)!;
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const run = (start: { zone: number; x?: number; y?: number }) => planRoute(data, {
    character: { ...emptyCharacter(4, 1, quest.level), ...start, bagItems: {},
      questsDone: [...quest.preAll, ...quest.preAny], questLog: [{ questId: id, title, readyForTurnIn: true }],
      flightPoints: { known: [], unavailable: world.flightPoints.filter(s => s.id > 0).map(s => s.id) } },
    preferences: { ...defaultPreferences(quest.level + 1), dungeons: [], mandatoryDungeons: [] },
  });
  const portal = world.flightById.get(-527)!, landing = world.flightById.get(-542)!;
  const route = await run({ zone: 1657 });
  expect(route.steps[0]).toMatchObject({ kind: "transport", zone: portal.zone, x: portal.x, y: portal.y,
    arrival: { zone: landing.zone, x: landing.x, y: landing.y } });
  expect(route.steps[0].walkFrom).toBeUndefined();
  expect(route.steps.some(s => s.title.includes("boat"))).toBe(needsBoat);
  expect(route.steps.some(s => s.kind === "turnin" && s.questId === id)).toBe(true);
  const fromPortal = await run(portal);
  expect(route.steps.map(s => s.title)).toEqual(fromPortal.steps.map(s => s.title));
  const fromVillage = await run(world.flightById.get(-1006517)!);
  expect(fromVillage.steps.some(s => s.title.includes("portal"))).toBe(false);
});

it.each([
  [97894, 1, 17, 0, "boat", 1519, 148],
  [94946, 33, 13, 93089, "skycutter", 16593, 36],
  [95349, 34, 13, 93090, "skycutter", 16593, 215],
] as const)("takes the public passenger service specified by quest %i", async (id, race, level, prerequisite, vehicle, departure, arrival) => {
  const quest = world.questById.get(id)!;
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const guide = await planRoute(data, {
    character: { ...emptyCharacter(race, 1, level), questsDone: prerequisite ? [prerequisite] : [],
      zone: quest.start!.zone!, x: quest.start!.x!, y: quest.start!.y! }, preferences: defaultPreferences(level + 1),
  });
  expect(guide.steps).toContainEqual(expect.objectContaining({ kind: "turnin", questId: id }));
  expect(guide.steps).toContainEqual(expect.objectContaining({ kind: "transport", zone: departure,
    title: expect.stringContaining(vehicle), arrival: expect.objectContaining({ zone: arrival }) }));
});

it("can walk every connection between passenger stops and local transit on the recorded floors", () => {
  const passenger = new Set([...world.flightTransports.values()].flat()
    .filter(e => ["boat", "skycutter", "zeppelin", "tram"].includes(e.kind)).flatMap(e => [e.from, e.to]));
  const walks = [...world.flightTransports.values()].flat()
    .filter(e => e.kind === "walk" && (passenger.has(e.from) || passenger.has(e.to)));
  expect(walks.length).toBeGreaterThan(60);
  for (const walk of walks) {
    const from = world.flightById.get(walk.from)!, to = world.flightById.get(walk.to)!;
    expect(Number.isFinite(world.terrain!.distance(from, to)), from.name + " to " + to.name).toBe(true);
  }
  const pier = world.flightPoints.find(p => p.name === "Auberdine pier for Menethil")!;
  const walk = world.terrain!.path(world.flightById.get(26)!, pier)!;
  expect(walk).toContainEqual(expect.objectContaining({ x: 37.21405, y: 44.54778 }));
  expect(walk).toContainEqual(expect.objectContaining({ x: 37.26776, y: 44.44221 }));
});

it("starts imported tram quest hand-ins from the observed platform or directs the player to the appropriate one", async () => {
  for (const [id, city, other] of [[725, 1537, 1519], [1363, 1519, 1537]]) {
    const quest = world.questById.get(id)!;
    const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), repeatables: [], mobReputation: [] };
    const raw = { race: 3, class: 1, level: 45, zone: 2257, zoneName: "Tram des profondeurs", x: null, y: null,
      questsDone: quest.preAll, questLog: [{ questId: id, title: quest.name, readyForTurnIn: true }] };
    async function from(patch: object) {
      const character = parseProfile(JSON.stringify({ ...raw, ...patch }), data);
      return planRoute(data, { character, preferences: { ...defaultPreferences(46), dungeons: [] } });
    }
    const same = await from({ tramPlatform: city });
    expect(same.steps.map(s => s.kind)).toEqual(["turnin"]);
    expect(same.character).toMatchObject({ zone: 2257, tramPlatform: city });
    const opposite = await from({ tramPlatform: other });
    expect(opposite.steps.map(s => s.kind)).toEqual(["transport", "turnin"]);
    expect(opposite.steps[0]).toMatchObject({ zone: other, arrival: { zone: city } });
    for (const patch of [{}, { tramPlatform: 17 }, { zone: null, zoneName: "Deeprun Tram" }]) {
      const unknown = await from(patch);
      expect(unknown.steps.map(s => s.kind)).toEqual(["travel", "turnin"]);
      expect(unknown.steps[0]).toMatchObject({ title: expect.stringContaining("platform"), zone: city,
        detail: expect.stringContaining("other platform") });
      expect(unknown.summary.estimatedMinutes).toBeGreaterThan(same.summary.estimatedMinutes);
    }
    const outside = await from({ zone: city, x: quest.end!.x, y: quest.end!.y, tramPlatform: other });
    expect(outside.character.tramPlatform).toBeUndefined();
    expect(outside.steps.map(s => s.kind)).toEqual(["turnin"]);
  }
});
