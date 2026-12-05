import { expect, it } from "vitest";
import type { MobReputation } from "./types";
import { killStandings } from "./reputationSources";
import mobData from "../../public/data/forever/mobReputation.json?raw";

const mobs: MobReputation[] = JSON.parse(mobData);
const mob = (id: number) => mobs.find(record => record.creatureId === id)!;

it("credits ordinary Eastsea pirates toward Honored Powderfuse and shares each kill with the cartel", () => {
  const recipients = [21, 169, 369, 470, 577];
  const before = new Map([...recipients, 2827].map(id => [id, 4000]));
  for (const id of [257901, 257910, 257915, 257916]) {
    const pirate = mob(id);
    expect(pirate, String(id)).toBeDefined();
    const after = killStandings(pirate, before, 47);
    expect(after.get(2827)).toBe(4005);
    for (const faction of recipients) expect(after.get(faction)).toBe(4002.5);
    expect(killStandings(pirate, before, 60).get(2827)).toBe(4001);
    expect(killStandings(pirate, new Map(before).set(169, 21000), 47).has(169)).toBe(false);
    expect(killStandings(pirate, new Map(before).set(2827, 9000), 47).size).toBe(0);
    expect(pirate.outdoor).toBe(true);
    expect(pirate.spawnPoints?.length).toBeGreaterThan(0);
    expect(pirate.spawnPoints?.every(point => point.zone === 16591)).toBe(true);
  }
  // One recorded kill corroborates this camp. Further sightings need not be separate spawns.
  expect(mob(257916).spawnPoints).toEqual([{ zone: 16591, x: 78.23, y: 34.71 }]);
  for (const id of [257901, 257910]) {
    expect(mob(id).spawnPoints).not.toContainEqual({ zone: 16591, x: 86.26, y: 34 });
  }
});

it("credits the mapped Strip Miner camp and its observed cartel spillover at the player's level", () => {
  const miner = mob(674);
  expect(miner.spawnPoints?.some(p => p.zone === 33 && Math.hypot(p.x - 42.1, p.y - 44.9) < 0.4)).toBe(true);
  expect(miner.spawnPoints!.length).toBeGreaterThan(1);
  const towns = [169, 369, 470, 577, 2827];
  const before = new Map([21, ...towns].map(id => [id, 4000]));
  const gains = (level: number) => {
    const after = killStandings(miner, before, level);
    return [21, ...towns].map(id => (after.get(id) ?? 4000) - 4000);
  };
  // Whole-point messages for a single kill can round a half point up or down.
  expect(gains(47)).toEqual([5, 2.5, 2.5, 2.5, 2.5, 2.5]);
  expect(gains(60)).toEqual([1, 0.5, 0.5, 0.5, 0.5, 0.5]);
  expect(killStandings(miner, new Map(before).set(21, 9000), 47).size).toBe(0);
  const aboveCartelLimit = killStandings(miner, new Map(before).set(169, 21000).set(2827, 21000), 47);
  expect(aboveCartelLimit.has(169)).toBe(false);
  expect(aboveCartelLimit.get(2827)).toBe(21002.5);
});

it("exports the Forever base rewards and spawn timers for Cozzle and nearby Venture Co. mobs", () => {
  expect(mob(4723).awards).toContainEqual(expect.objectContaining({ faction: 21, amount: 5, maxRank: 4, source: "forever" }));
  expect(mob(4723).spawnPoints).toEqual([{ zone: 33, x: 42.64, y: 18.35 }]);
  expect(mob(4723).respawnSeconds).toBe(390);
  expect(mob(1097).awards).toContainEqual(expect.objectContaining({ faction: 21, amount: 5, source: "forever" }));
  expect(mob(1097).spawnPoints!.length).toBeGreaterThan(1);
  expect(mob(1097).respawnSeconds).toBe(300);
});

it("counts a roaming NPC once and does not double-count shared or observed positions", () => {
  const caliph = mob(7847);
  expect(caliph.awards).toContainEqual(expect.objectContaining({ faction: 369, amount: 15 }));
  expect(caliph.spawnPoints).toHaveLength(1);
  const slots = mobs.filter(record => record.outdoor).flatMap(record =>
    record.spawnPoints!.map(point => [point.zone, point.x, point.y].join(",")));
  expect(new Set(slots).size).toBe(slots.length);
});

it("includes the Tanaris alternatives and named pirate rewards", () => {
  const pirate = mob(7855).awards.find(a => a.faction === 369);
  expect(pirate).toMatchObject({ amount: 5, source: "forever" });
  expect(pirate?.spillover).toContainEqual(expect.objectContaining({ faction: 21, rate: 0.5, fractional: true }));
  expect(mob(7883).awards[0]).toMatchObject({ amount: 25, source: "forever" });
  // Andre's older Classic rule also flags a half-rate team award to the cartel.
  expect(killStandings(mob(7883), new Map([[369, 4000], [169, 4000]]), 47).get(169)).toBe(4012.5);
  expect(mob(2551).awards[0]).toMatchObject({ amount: 25, source: "forever" });
  expect(mob(7847).awards[0].spillover?.some(effect => effect.fractional)).toBe(false);
});

it("credits the observed Friendly payouts for all eight ordinary Bloodsail pirates", () => {
  const townsAndCartel = [169, 369, 470, 577, 2827];
  const before = new Map([21, 87, ...townsAndCartel].map(id => [id, 4000]));
  for (const id of [1561, 1562, 1563, 1564, 1565, 1653, 4505, 4506]) {
    const pirate = mob(id);
    const after = killStandings(pirate, before, 47);
    expect(after.get(21), pirate.name).toBe(4005);
    expect(after.get(87), pirate.name).toBe(3975);
    for (const faction of townsAndCartel) expect(after.get(faction), pirate.name).toBe(4002.5);
    expect(killStandings(pirate, new Map(before).set(21, 9000), 47).has(21), pirate.name).toBe(false);
  }
});

it("extends only the documented Southsea crews and original towns at high standing", () => {
  for (const faction of [369, 470]) {
    const others = [21, 369, 470, 577].filter(id => id !== faction);
    const capped = new Map([...others, 169, 2827].map(id => [id, 25000])).set(faction, 20999);
    for (const id of faction === 369 ? [7855, 7856, 7857, 7858] : [3381, 3382, 3383, 3384]) {
      const pirate = mob(id);
      expect(killStandings(pirate, capped, 47).size, pirate.name).toBe(3);
      for (const town of others) {
        expect(killStandings(pirate, capped, pirate.minLevel!).get(town), pirate.name).toBe(25002.5);
        expect(killStandings(pirate, capped, 60).get(town), pirate.name).toBe(25000.5);
      }
      expect(killStandings(pirate, new Map(capped).set(faction, 20997), pirate.minLevel!).get(faction)).toBe(20999);
    }
  }
  for (const [id, faction] of [[15685, 369], [7883, 369], [3467, 470], [5615, 369], [4505, 21]]) {
    expect(killStandings(mob(id), new Map([[faction, 11000]]), 47).has(faction), mob(id).name).toBe(false);
  }
});
