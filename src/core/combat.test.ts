import { expect, it } from "vitest";
import { canFightNpc, eligibleCombatLocations, eligibleItemLocations, itemHasKnownSources, questStarterObjective } from "./combat";
import { applyCommonQuestOverrides } from "./foreverData";
import { applyPlanningOverrides } from "./planningOverrides";
import type { CharacterProfile, Dataset, Dungeon, Quest, QuestObjective } from "./types";

const npc = (level: number, maxLevel: number, rank = 0, friendly: string | null = null) =>
  ({ level, maxLevel, rank, friendly });
const spawn = { zone: 12, x: 24, y: 50 };
const vendor = { ...spawn, x: 30 };
const dataset = {
  npcs: { 1: npc(55, 59), 2: npc(54, 55, 2), 3: npc(63, 63, 3), 4: npc(62, 62, 0, "AH"), 5: npc(62, 62, 0, "H") },
  items: { 10: { sources: [
    { type: "npc", id: 1, chance: 0.5, locations: [spawn] },
    { type: "vendor", id: 4, chance: 0, maxCount: 3, locations: [vendor] },
    { type: "vendor", id: 5, chance: 0, locations: [spawn] },
  ] } },
  meta: { races: [{ id: 1, faction: "Alliance" }] },
  zoneById: new Map([[12, {}]]),
} as unknown as Dataset;
const item: QuestObjective = { i: 1, type: "item", target: 10, name: null, amount: 1, text: null,
  locations: [{ ...spawn, source: "npc", sourceId: 1, chance: 0.5 }] };

it("uses the upper spawn level and applies rank limits in the actual encounter context", () => {
  expect(canFightNpc(dataset, 1, 56, "solo", 45)).toBe(false);
  expect(canFightNpc(dataset, 1, 57, "solo", 45)).toBe(true);
  expect(canFightNpc(dataset, 2, 57, "solo", 45)).toBe(false);
  expect(canFightNpc(dataset, 2, 58, "solo", 45)).toBe(true);
  expect(canFightNpc(dataset, 2, 54, "group", 45)).toBe(false);
  expect(canFightNpc(dataset, 2, 55, "group", 45)).toBe(true);
  expect(canFightNpc(dataset, 3, 60, "group", 45)).toBe(false);
  expect(canFightNpc(dataset, 3, 60, "dungeon", 45)).toBe(true);
  expect(canFightNpc(dataset, 3, 59, "dungeon", 45)).toBe(false);
  expect(canFightNpc(dataset, 99, 56, "solo", 59)).toBe(false);
});

it("checks combat objectives without treating conversations or spell IDs as enemy kills", () => {
  const allowed = (type: string) => eligibleCombatLocations(dataset, { ...item, type, target: 1 }, 46, "solo", 45) != null;
  expect(allowed("creature")).toBe(false);
  expect(allowed("talk")).toBe(true);
  expect(allowed("spell")).toBe(true);
});

it("allows loot from a scripted NPC only at the documented encounter for that objective", () => {
  for (const condition of [{ requiresSummon: true }, { eventControlledRespawn: true }]) {
    const point = item.locations[0];
    const source = { type: "npc", id: 1, chance: 0.5, locations: [spawn] };
    const data = { ...dataset, npcs: { ...dataset.npcs, 1: { ...dataset.npcs[1], ...condition } },
      items: { 10: { ...dataset.items[10], sources: [source] } } };
    expect(eligibleItemLocations(data, item, 60, "solo", 45, 1, [])).toEqual([]);
    const encounter = { ...item, locations: [{ ...point, source: "fight" }] };
    expect(eligibleItemLocations(data, encounter, 60, "solo", 45, 1, [])).toEqual(encounter.locations);
  }
});

it("routes to an accessible vendor when the only shortlisted drop is too dangerous", () => {
  const locations = eligibleItemLocations(dataset, item, 46, "solo", 45, 1, []);
  expect(locations).toEqual([{ ...vendor, source: "vendor", sourceId: 4, chance: 0 }]);
  expect(eligibleItemLocations(dataset, { ...item, amount: 4 }, 46, "solo", 45, 1, [])).toEqual([]);
  expect(eligibleItemLocations(dataset, item, 46, "solo", 45, 1, [12])).toEqual([]);
  expect(itemHasKnownSources(dataset, item)).toBe(true);
  expect(itemHasKnownSources(dataset, { ...item, locations: [], target: 99 })).toBe(false);
});

it("prefers a recorded NPC drop over an unrated pin after checking eligibility", () => {
  const unrated = { ...spawn, x: 38, source: "npc", sourceId: 9, chance: 0 };
  const rated = { ...spawn, source: "npc", sourceId: 1 };
  const object = { ...spawn, x: 46, source: "object", sourceId: 7, chance: 0 };
  const objective = { ...item, locations: [unrated, rated, object] };
  const shop = { ...vendor, source: "vendor", sourceId: 4, chance: 0 };
  // A quest pin from an older dataset may omit the rate that the item catalog records.
  expect(eligibleItemLocations(dataset, objective, 60, "solo", 45, 1, []))
    .toEqual([{ ...rated, chance: 0.5 }, object, shop]);
  // The measured drop is too dangerous at 45, but two documented pickups remain.
  expect(eligibleItemLocations(dataset, objective, 45, "solo", 45, 1, []))
    .toEqual([object, shop]);
  expect(eligibleItemLocations(dataset, { ...item, target: 1000, locations: [unrated] }, 45, "solo", 45, 1, []))
    .toEqual([]);
});

it("keeps a directly observed unrated drop and withholds an unconfirmed random chest", () => {
  const realDrop = { ...spawn, x: 25, source: "npc", sourceId: 9, chance: 0 };
  const mapPin = { ...realDrop, x: 26, sourceId: 7 };
  const randomChest = { ...spawn, x: 27, source: "object", sourceId: 10, chance: 0, randomLoot: true };
  const rated = { ...spawn, source: "npc", sourceId: 1, chance: 0.5 };
  const data = { ...dataset, items: { 10: { ...dataset.items[10], sources: [
    { type: "npc", id: 9, chance: 0, observedLoot: true, locations: [realDrop] },
    { type: "object", id: 10, chance: 0, randomLoot: true, locations: [randomChest] },
  ] } } };
  const objective = { ...item, locations: [realDrop, mapPin, randomChest, rated] };
  expect(eligibleItemLocations(data, objective, 60, "solo", 45, 1, []))
    .toEqual([{ ...realDrop, observedLoot: true }, rated]);
  expect(eligibleItemLocations(dataset, { ...item, target: 1000, locations: [randomChest] }, 60, "solo", 45, 1, []))
    .toEqual([]);
});

it("preserves dialogue and quest-item interactions recorded as creature credit", () => {
  const quests = [
    { id: 5742, objectives: [{ ...item, type: "creature", target: 1855, name: "Tirion Fordring" }] },
    { id: 5163, objectives: [{ ...item, type: "creature", target: 7583, name: "Sprinkle" }] },
    { id: 99, objectives: [{ ...item, type: "creature", target: 1855, name: "Tirion Fordring" }] },
  ] as Quest[];
  const corrected = applyCommonQuestOverrides({ ...dataset, quests });
  expect(corrected.quests.map(q => q.objectives[0].type)).toEqual(["talk", "use", "creature"]);
  expect(corrected.quests[1].objectives[0].name).toBe("Umi's Mechanical Yeti on Sprinkle");
});

it("uses the dungeon group only for sources inside the selected instance", () => {
  const dungeon = { id: 2437, areas: [2437] } as Dungeon;
  const scope = { dungeon, outdoor: "solo" } as const;
  const other = { id: 555, areas: [555] } as Dungeon;
  const data = { ...dataset, dungeons: [dungeon, other] };
  const source = { zone: 12, x: 24, y: 20, source: "npc", sourceId: 3, observedLoot: true };
  const inside = { ...source, zone: 2437 };
  const elsewhere = { ...source, zone: 12, area: 555 };
  const mixed = { ...item, target: 99, locations: [source, inside, elsewhere] };
  expect(eligibleItemLocations(data, mixed, 60, "dungeon", 60, 1, [], scope)).toEqual([inside]);
  const kill = { ...mixed, type: "creature", target: 3 };
  expect(eligibleCombatLocations(data, kill, 60, "dungeon", 60, scope)).toEqual([inside]);
  expect(eligibleCombatLocations(data, { ...kill, locations: [source, elsewhere] }, 60, "dungeon", 60, scope)).toBeNull();
  expect(eligibleCombatLocations(data, { ...kill, target: 1 }, 60, "solo", 60)).toEqual([source]);
  expect(eligibleCombatLocations(data, { ...kill, target: 1, locations: [inside] }, 60, "solo", 60)).toBeNull();
});

it("uses the actual item starter and mob instead of treating an NPC handout as loot", () => {
  const giver = { type: "npc" as const, id: 4, name: "Commander", zone: 12, x: 24, y: 50, locations: [spawn] };
  const quests = [
    { id: 555, objectives: [], sourceItem: 10, start: giver },
    { id: 556, objectives: [], sourceItem: 11, start: { ...giver, type: "item", id: 10, locations: item.locations } },
    { id: 557, objectives: [], sourceItem: 10, start: null },
  ] as unknown as Quest[];
  const data = applyPlanningOverrides({ ...dataset, quests, inns: [], flightPoints: [] },
    { race: 1, zone: 12 } as CharacterProfile);
  expect(data.quests[0].sourceItem).toBeNull();
  expect(data.quests[1].sourceItem).toBe(10);
  expect(questStarterObjective(data.quests[1])?.target).toBe(10);
  expect(questStarterObjective(data.quests[2])?.locations[0]).toMatchObject({ source: "npc", sourceId: 1 });
});
