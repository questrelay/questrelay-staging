import { beforeAll, expect, it, vi } from "vitest";
import { deflateSync, strToU8 } from "fflate";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { encodeForPrint, parseProfile, parseProfileExport } from "./addon";
import { canDoUnmappedInstanceObjective, eligibleItemLocations } from "./combat";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset, ProfessionState } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

const row = (id: number, name: string, skill: number, bonus?: number): ProfessionState => ({ id, name, skill, max: 300, bonus });

it("imports signed bonuses from clipboard and SavedVariables, repairs old IDs and preserves trained skill", () => {
  const text = JSON.stringify({ professions: [
    row(0, "Fishing", 120), row(356, "Fishing", 120, 10), row(393, "Dépeçage", 300, -5), row(0, "Mining", 65),
  ] });
  const clipboard = "QRPZ1:" + encodeForPrint(deflateSync(strToU8(text)));
  for (const profile of [parseProfileExport(clipboard, world), parseProfile(`QuestRelayProfileJSON = ${JSON.stringify(text)}`, world)]) {
    expect(profile.professions).toEqual([row(356, "Fishing", 120, 10), row(393, "Dépeçage", 300, -5), row(186, "Mining", 65)]);
  }
});

it("applies active modifiers to a Molten Core skin, a mining node and coastal fishing waters", () => {
  const q = world.questById.get(6645)!;
  const coreLeather = world.items[17012];
  const hound = coreLeather.sources.find(s => s.type === "npc" && s.id === 11673)!;
  const data = { ...world, items: { ...world.items, 17012: { ...coreLeather, sources: [hound] } } };
  const dungeon = world.dungeons.find(d => d.name === "Molten Core")!;
  const canSkin = (bonus?: number) => canDoUnmappedInstanceObjective(data, dungeon, q.objectives[0], 60, 60, 2, [],
    [row(393, "Skinning", 300, bonus)]);
  expect([canSkin(), canSkin(9), canSkin(10)]).toEqual([false, false, true]);
  const sources = (quest: number, item: number, profession: ProfessionState) => {
    const target = world.questById.get(quest)!.objectives.find(o => o.target === item)!;
    return eligibleItemLocations(world, target, 60, "solo", 60, 3, [], undefined, [], [profession]);
  };
  expect(sources(466, 3340, row(186, "Mining", 60, 5)).some(p => p.sourceId === 1610)).toBe(true);
  expect(sources(466, 3340, row(186, "Mining", 65, -1)).some(p => p.sourceId === 1610)).toBe(false);
  const water = (bonus?: number) => sources(9204, 13422, row(356, "Fishing", 120, bonus)).filter(p => p.source === "fishing");
  expect(water()).toHaveLength(0);
  expect([...new Set(water(10).map(p => p.zone))]).toEqual([33]);
  expect([...new Set(water(85).map(p => p.zone))].sort()).toEqual([16, 33, 357, 440].sort());
});

it("regenerates an old name-only profession and distinguishes a fishing bonus from a quest's trained rank", async () => {
  const quest = world.questById.get(1579)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(), repeatables: [], dungeons: [] };
  const route = (skill: number) => planRoute(data, {
    character: { ...emptyCharacter(4, 11, 12), zone: 148, x: 35.71, y: 44.68, professions: [row(0, "Fishing", skill, 10)] },
    preferences: { ...defaultPreferences(13), professions: [356] },
  });
  expect((await route(29)).steps.some(s => s.questId === quest.id)).toBe(false);
  const qualified = await route(30);
  expect(qualified.steps.filter(s => s.questId === quest.id).map(s => s.kind)).toEqual(["accept", "collect", "turnin"]);
  expect(qualified.character.professions).toEqual([row(356, "Fishing", 30, 10)]);
});
