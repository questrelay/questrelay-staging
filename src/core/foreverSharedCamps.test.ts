import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { eligibleItemLocations } from "./combat";
import { decodeGuide, encodeGuide } from "./addon";
import { defaultPreferences, emptyCharacter } from "./guide";
import { sharedFarmDelay } from "./lootTiming";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("explains estimated drop rates for repeated outdoor drops in the guide detail", async () => {
  const id = 86576;
  const q = world.questById.get(id)!;
  const data = { ...world, quests: [q], questById: new Map([[id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const first = q.objectives[0].locations[0];
  const character = { ...emptyCharacter(2, 1, 31), zone: first.zone, x: first.x, y: first.y,
    questLog: [{ questId: id, title: q.name }] };
  for (const carried of [0, 14, 15]) {
    const route = await planRoute(data, { character: { ...character, bagItems: { 277936: carried } }, preferences: defaultPreferences(32) });
    const step = decodeGuide(encodeGuide(route)).steps.find(s => s.kind === "collect");
    if (carried === 15) expect(step).toBeUndefined();
    else {
      expect(step?.detail).toContain("Loot from Bloodfury");
      expect(step?.title).not.toContain("rate");
      expect(step?.detail?.includes("estimated drop rate")).toBe(carried === 0);
    }
  }
});

it("keeps the measured Singing Blue Crystal camp's instructions free of an assumed rate", async () => {
  const q = world.questById.get(600)!;
  const data = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(6, 1, 49), zone: 33, x: 36.4, y: 56.2,
    questLog: [{ questId: q.id, title: q.name }] };
  const route = await planRoute(data, { character, preferences: defaultPreferences(50) });
  const farm = decodeGuide(encodeGuide(route)).steps.find(s => s.kind === "collect");
  expect(farm?.detail).toContain("Venture Co. Strip Miner");
  expect(farm?.detail).not.toContain("estimated drop rate");
});

it("counts the ordinary Skullsplitter camp once when three species reuse its slots", () => {
  for (const id of [667, 696, 780]) {
    const here = world.npcs[id].locations.find(p => p.zone === 33 && p.x === 45.92 && p.y === 38)!;
    expect(here.sharedCamp).toEqual({ slots: 15, seconds: 390, entries: [667, 696, 780] });
  }
  expect(world.npcs[780].respawnSeconds).toBeUndefined();
});

it("keeps every shared estimate distinct from a fixed single-species population", () => {
  const sites = Object.values(world.npcs).flatMap(npc => npc.locations.filter(p => p.sharedCamp).map(p => ({ npc, p })));
  expect(sites.length).toBeGreaterThan(300);
  for (const { npc, p } of sites) {
    const camp = p.sharedCamp!;
    expect(p.lootSpawns, npc.name).toBeUndefined();
    expect(camp.slots, npc.name).toBeGreaterThan(0);
    expect(camp.seconds, npc.name).toBeGreaterThan(0);
    expect(camp.entries, npc.name).toContain(npc.id);
    expect(new Set(camp.entries).size, npc.name).toBeGreaterThan(1);
    expect(camp.entries.every(id => world.npcs[id]), npc.name).toBe(true);
  }
});

it("prices a two-species camp with a certain item differently when only one species carries it", () => {
  const camp = { slots: 2, seconds: 300, entries: [10, 20] };
  // One useful occupant is expected from two independent rolls. Both rolls
  // miss with probability 1/4, so there is 1/3 of a respawn before success.
  expect(sharedFarmDelay(camp, 10, [], 1, 0, 0, 1, 1, true, 0)).toBeCloseTo(300 / 3 / 60);
  expect(sharedFarmDelay(camp, 10, [], 1, 0, 0, 8, 1, false, 0)).toBeCloseTo(300 / 3 / 60);
  expect(sharedFarmDelay(camp, 10, [20], 1, 0, 0, 1, 1, true, 0)).toBe(0);
  // A neighbour that drops the item cannot satisfy a kill counter for NPC 10.
  expect(sharedFarmDelay(camp, 10, [20], 4, 8, 0, 1, 1, true, 4)).toBeGreaterThan(8);
});

it("names equivalent Stonesplinter droppers in the carried quest and respects combat eligibility", async () => {
  const q = world.questById.get(267)!;
  const o = q.objectives.find(o => o.target === 2536)!;
  const ready = eligibleItemLocations(world, o, 24, "solo", q.level, 3, []);
  const digger = ready.find(p => p.sourceId === 1167 && p.zone === 38 && p.sharedLootNpcs)!;
  expect(digger.sharedLootNpcs?.slice().sort()).toEqual([1165, 1393]);
  const tooLow = eligibleItemLocations(world, o, 1, "solo", q.level, 3, []);
  expect(tooLow.map(p => p.sourceId)).not.toContain(1393);
  // At level 17 the diggers are safe, but sustaining a long farm here
  // also requires clearing the level-20 Berserkers. A last tooth can use the first wave.
  const diggerAt = (amount: number) => eligibleItemLocations(world, { ...o, amount }, 17, "solo", q.level, 3, [])
    .some(p => p.sourceId === 1167 && p.zone === digger.zone && p.x === digger.x && p.y === digger.y);
  expect(diggerAt(8)).toBe(false);
  expect(diggerAt(1)).toBe(true);
  const catalog = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], mobReputation: [], repeatables: [] };
  const character = { ...emptyCharacter(3, 1, 20), zone: digger.zone, x: digger.x, y: digger.y,
    questLog: [{ questId: q.id, title: q.name }], bagItems: { 2536: o.amount - 1 } };
  const guide = await planRoute(catalog, { character, preferences: defaultPreferences(21) });
  const step = guide.steps.find(s => s.kind === "collect" && s.questId === q.id);
  expect(step?.detail).toMatch(/Loot from .* or /);
});
