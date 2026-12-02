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

const remains = 5103;
const forging = 5124;
const spire = 1583;
const gauntlets = 12812;
const materials = { 12655: 6, 7078: 2, 7910: 4 };

async function smithRoute(profile: Partial<CharacterProfile>, selected = true, full = false, mandatory = true) {
  const quests = [world.questById.get(remains)!, world.questById.get(forging)!];
  const dungeons = world.dungeons.map(d => ({ ...d, quests: d.quests.filter(q => q === remains || q === forging) }));
  const data = full ? world : { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map([[remains, [forging]]]),
    dungeons, dungeonById: new Map(dungeons.map(d => [d.id, d])), repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 1, 59), zone: 46, x: 29.5, y: 38, bagItems: materials, moneyCopper: 3000000,
    professions: [{ id: 164, name: "Blacksmithing", skill: 300, max: 300 }], ...profile };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(60), professions: [164],
    dungeons: selected ? [spire] : [], mandatoryDungeons: selected && mandatory ? [spire] : [] } }, { background: true });
  return guide.steps;
}

it.each([1, 2])("collects the gauntlets beside the remains on a single full Spire trip for race %i", async race => {
  expect(world.questById.get(remains)?.xp).toBe(13200);
  const steps = await smithRoute({ race }, true, true);
  expect(steps.find(s => s.kind === "turnin" && s.questId === remains)?.xp).toBe(13200);
  const accept = steps.findIndex(s => s.kind === "accept" && s.questId === remains);
  expect(accept).toBeGreaterThanOrEqual(0);
  expect(steps[accept + 1]).toMatchObject({ kind: "collect", questId: remains, dungeonId: spire,
    shoppingItem: { id: gauntlets, bagTarget: 1 }, detail: expect.stringContaining("Human Remains") });
  expect(steps.filter(s => s.kind === "dungeon" && s.dungeonId === spire)).toHaveLength(1);
  expect(steps.filter(s => s.kind === "turnin" && [remains, forging].includes(s.questId!)).map(s => [s.questId, s.zone]))
    .toEqual([[remains, 618], [forging, 618]]);
}, 15000);

it("keeps the gauntlets physically separate from accepting the introduction and from its hand-in", async () => {
  const opened = { questLog: [{ questId: remains, title: "Hot Fiery Death" }] };
  const withoutDungeon = await smithRoute(opened, false);
  expect(withoutDungeon.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([remains]);
  const held = await smithRoute({ ...opened, bagItems: { ...materials, [gauntlets]: 1 } }, false);
  expect(held.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([remains, forging]);
  expect(held.some(s => s.kind === "dungeon" || s.shoppingItem?.id === gauntlets)).toBe(false);
  const optional = await smithRoute(opened, true, false, false);
  expect(optional.filter(s => s.shoppingItem?.id === gauntlets)).toHaveLength(1);
  expect(optional.some(s => s.kind === "accept" && s.questId === remains)).toBe(false);
  const heldBeforeAccept = await smithRoute({ bagItems: { ...materials, [gauntlets]: 1 } });
  expect(heldBeforeAccept.some(s => s.shoppingItem?.id === gauntlets)).toBe(false);
});

it("recovers missing gauntlets for a carried follow-up and acquires tradeable enchanted bars at auction", async () => {
  const carried = { questsDone: [remains], questLog: [{ questId: forging, title: "Fiery Plate Gauntlets" }] };
  const steps = await smithRoute(carried);
  expect(steps.some(s => s.kind === "accept" && s.questId === forging)).toBe(false);
  expect(steps.find(s => s.kind === "dungeon")?.detail).toContain("Unfired Plate Gauntlets");
  expect(steps.filter(s => s.kind === "turnin" && s.questId === forging)).toHaveLength(1);
  expect((await smithRoute(carried, false)).some(s => s.kind === "turnin" && s.questId === forging)).toBe(false);
  const empty = await smithRoute({ bagItems: {} });
  expect(empty.find(s => s.shoppingItem?.id === 12655)?.shoppingItem?.bagTarget).toBe(6);
  expect(empty.some(s => s.kind === "turnin" && s.questId === forging)).toBe(true);
  for (const profile of [{ professions: [] }, { professions: [{ id: 164, name: "Blacksmithing", skill: 270, max: 300 }] }]) {
    expect((await smithRoute(profile)).some(s => s.kind === "turnin" && s.questId === forging)).toBe(false);
  }
});
