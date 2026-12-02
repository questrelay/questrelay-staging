import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function run(id: number, level: number, dungeonId?: number, profile: Partial<CharacterProfile> = {}) {
  const quest = world.questById.get(id)!;
  const dungeons = world.dungeons.map(d => ({ ...d, quests: d.quests.filter(q => q === id) }));
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), dungeons,
    dungeonById: new Map(dungeons.map(d => [d.id, d])), repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 1, level), zone: quest.start!.zone!, x: quest.start!.x!, y: quest.start!.y!,
    questsDone: [...quest.preAny, ...quest.preAll], bagItems: {}, ...profile };
  const selected = dungeonId ? [dungeonId] : [];
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(Math.min(level + 1, 60)),
    dungeons: selected, mandatoryDungeons: selected } });
  return decodeGuide(encodeGuide(guide)).steps;
}

it("gets the Wooden Key from the Ashenvale ancients before opening the Worn Chest", async () => {
  const collect = async (bags: Record<string, number>) => (await run(1026, 29, undefined, { bagItems: bags }))
    .filter(s => s.questId === 1026 && s.kind === "collect");
  const fresh = await collect({});
  expect(fresh.map(s => s.title)).toEqual(["Collect Wooden Key", "Unlock the Worn Chest for the Iron Shaft"]);
  expect(fresh[0]).toMatchObject({ zone: 331, detail: expect.stringMatching(/Loot from (Crazed|Withered) Ancient/) });
  expect(fresh[1]).toMatchObject({ zone: 331, x: 54.42, y: 35.4 });
  expect((await collect({ 5475: 1 })).map(s => s.title)).toEqual([fresh[1].title]);
  expect(await collect({ 5464: 1 })).toEqual([]);
});

it.each([[4123, 1584, 55, /12 Relic Coffer Keys.*Watchman Doomgrip.*Secret Safe/i],
  [4867, 1583, 59, /Roughshod Pike.*Omokk's Head.*Tribute Pile.*Urok Doomhowl.*Warosh's Mojo/i]] as const)(
  "describes how the group unlocks the dungeon loot for quest %i", async (id, dungeon, level, instructions) => {
    const steps = await run(id, level, dungeon);
    expect(steps.find(s => s.kind === "dungeon")?.detail).toMatch(instructions);
    expect(steps.some(s => s.questId === id && s.kind === "turnin")).toBe(true);
  });

it("gets a Felvine Shard after Alzzin in Dire Maul East and seals it for the Moonglade hand-in", async () => {
  const steps = await run(5526, 59, 10027);
  const clear = steps.findIndex(s => s.kind === "dungeon");
  expect(steps[clear].detail).toMatch(/Alzzin the Wildshaper.*Felvine Shard/i);
  expect(steps.slice(clear + 1).some(s => s.questId === 5526 && /Seal the Felvine Shard/i.test(s.title))).toBe(true);
  expect(steps.at(-1)).toMatchObject({ questId: 5526, zone: 493, kind: "turnin" });
  const carried = await run(5526, 58, undefined, { bagItems: { 18501: 1 } });
  expect(carried.some(s => s.kind === "dungeon")).toBe(false);
  expect(carried.at(-1)).toMatchObject({ questId: 5526, kind: "turnin" });
  const missing = await run(5526, 59, 10027, { questLog: [{ questId: 5526, title: "Shards of the Felvine" }], bagItems: { 18501: 1 } });
  expect(missing.some(s => s.kind === "turnin")).toBe(false);
  const sealed = await run(5526, 58, undefined, { bagItems: { 18540: 1 } });
  expect(sealed.filter(s => s.questId === 5526).map(s => s.kind)).toEqual(["accept", "turnin"]);
});
