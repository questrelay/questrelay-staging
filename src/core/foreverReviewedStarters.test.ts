import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function steps(id: number, race: number, level: number, zone: number, patch: Partial<CharacterProfile> = {}, instance?: number) {
  const q = world.questById.get(id)!;
  const data = { ...world, quests: [q], questById: new Map([[q.id, q]]), repeatables: [], mobReputation: [] };
  const dungeons = instance ? [instance] : [];
  return (await planRoute(data, { character: { ...emptyCharacter(race, 1, level), zone, x: 50, y: 50, bagItems: {}, ...patch },
    preferences: { ...defaultPreferences(Math.min(60, level + 1)), dungeons, mandatoryDungeons: dungeons } })).steps;
}

it.each([
  [95250, 1, 22, 1497, 16611, 265701, 268518, "The Baron"],
  [96987, 2, 33, 36, 16544, 268743, 275996, "Dalaran Tome"],
] as const)("takes quest %i from its actual NPC before collecting the item in the dungeon", async (id, race, level, zone, dungeon, giver, item, target) => {
  const route = await steps(id, race, level, zone, {}, dungeon);
  const take = route.findIndex(s => s.kind === "accept" && s.questId === id);
  const run = route.findIndex(s => s.kind === "dungeon");
  const finish = route.findIndex(s => s.kind === "turnin" && s.questId === id);
  expect(take).toBeGreaterThanOrEqual(0);
  expect(route[take]).toMatchObject({ npcId: giver, title: expect.stringMatching(/^Accept:/) });
  expect(route[take].sourceItem).toBeUndefined();
  expect(take).toBeLessThan(run);
  expect(route[run].detail).toContain(target);
  expect(run).toBeLessThan(finish);
  const inBags = await steps(id, race, level, zone, { bagItems: { [item]: 1 } }, dungeon);
  expect(inBags.find(s => s.kind === "accept" && s.questId === id)?.npcId).toBe(giver);
});

it("requires Troll Witchery and Nimetz's supplied report all the way to Loremaster Dibbs", async () => {
  expect((await steps(95786, 1, 41, 33, { bagItems: { 270340: 1 } })).some(s => s.questId === 95786)).toBe(false);
  const route = await steps(95786, 1, 41, 33, { questsDone: [205] });
  expect(route.find(s => s.kind === "accept" && s.questId === 95786)?.npcId).toBe(739);
  expect(route.find(s => s.kind === "turnin" && s.questId === 95786)?.npcId).toBe(2277);
  const lost = await steps(95786, 1, 41, 267, { questLog: [{ questId: 95786, title: "An Acquaintance in Southshore", readyForTurnIn: true }] });
  expect(lost.some(s => s.questId === 95786)).toBe(false);
});

it("takes Nat's Measuring Tape from the tackle box even when the player carries a loose tape", async () => {
  const outside = await steps(8227, 2, 59, 15, { bagItems: { 19973: 1 } });
  expect(outside.some(s => s.questId === 8227)).toBe(false);
  const raid = await steps(8227, 2, 60, 33, { bagItems: { 19973: 1 } }, 1977);
  const accept = raid.find(s => s.kind === "accept" && s.questId === 8227);
  expect(accept?.detail).toMatch(/Battered Tackle Box/);
  expect(accept?.sourceItem).toBeUndefined();
});
