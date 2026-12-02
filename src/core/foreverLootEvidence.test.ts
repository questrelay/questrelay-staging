import { expect, it } from "vitest";
import type { ItemRecord, Quest } from "./types";
import itemData from "../../public/data/forever/items.json?raw";
import questData from "../../public/data/forever/quests.json?raw";
import lootEvidence from "../../scripts/forever-loot-observations.csv?raw";

it("keeps solo corpse observations scoped to their quest and marks ordinary loot separately", () => {
  const items: Record<string, ItemRecord> = JSON.parse(itemData);
  const quests: Quest[] = JSON.parse(questData);
  const totemPoints = (id: number) => quests.find(q => q.id === id)!.objectives.find(o => o.target === 274047)!.locations;
  expect(totemPoints(79361)).toContainEqual(expect.objectContaining({
    sourceId: 4654, zone: 405, observedLoot: true, chance: 0,
  }));
  expect(totemPoints(79358).some(p => p.sourceId === 4654 && p.observedLoot)).toBe(false);
  expect(items[769].sources).toContainEqual(expect.objectContaining({
    type: "npc", id: 255851, observedLoot: true, chance: 0,
  }));
  expect(items[3172].sources).toContainEqual(expect.objectContaining({
    type: "npc", id: 1127, observedLoot: true, chance: 0,
  }));
  expect(items[3577].sources).toContainEqual(expect.objectContaining({
    type: "object", id: 2855, randomLoot: true, chance: 0,
  }));
  // Hillsbrad's granite is a guaranteed quest pickup. Its imported silk
  // link cannot support farming, even when the character is at the node.
  expect(items[4521].sources).toContainEqual(expect.objectContaining({ type: "object", id: 2714, chance: 1 }));
  expect(items[4306].sources).toContainEqual(expect.objectContaining({ type: "object", id: 2714, randomLoot: true }));
  expect(items[4471].sources).toContainEqual(expect.objectContaining({ type: "object", id: 3076, randomLoot: true }));
  expect(items[2589].sources).toContainEqual(expect.objectContaining({ type: "object", id: 2845, randomLoot: true }));
  expect(items[4363].sources).toContainEqual(expect.objectContaining({ type: "object", id: 19019, chance: 0.3 }));
  for (const id of [11512, 11513, 11514, 11515]) {
    expect(items[id].sources.flatMap(s => s.locations ?? []).every(p => p.zone === 361)).toBe(true);
  }
  expect(quests.find(q => q.id === 4110)?.objectives[0]).toMatchObject({
    requiredTool: 11511, toolPickup: [expect.objectContaining({ source: "interact", sourceId: 9529 })],
  });
  expect(items[11511]).toMatchObject({ name: "Cenarion Beacon", auctionRestricted: true });
  for (const item of [4470, 4471]) {
    for (const merchant of [4082, 4084]) {
      expect(items[item].sources).toContainEqual(expect.objectContaining({
        type: "vendor", id: merchant, locations: expect.arrayContaining([expect.objectContaining({ zone: 406 })]),
      }));
    }
  }
  expect(items[8165].sources.find(s => s.type === "npc" && s.id === 12739)?.chance ?? 0).toBe(0);
  expect(items[5085].sources.find(s => s.type === "npc" && s.id === 3258)?.chance).toBeGreaterThan(1);
});

it("accounts for each observed corpse drop, including scripted encounters and sources with no verified waypoint", () => {
  const items: Record<string, ItemRecord> = JSON.parse(itemData);
  const quests = new Map((JSON.parse(questData) as Quest[]).map(q => [q.id, q]));
  for (const line of lootEvidence.trim().split(/\r?\n/).slice(1)) {
    const [quest, item, npc] = line.split(",", 3).map(Number);
    const available = quest
      ? quests.get(quest)?.objectives.some(o => o.type === "item" && o.target === item &&
        (o.unmappedLootNpcs?.includes(npc) || o.locations.some(p => p.sourceId === npc &&
          ((p.source === "npc" && (p.observedLoot || (p.chance ?? 0) > 0)) || (p.source === "fight" && o.itemAction)))))
      : items[item]?.sources.some(s => s.type === "npc" && s.id === npc && (s.observedLoot || s.chance > 0));
    expect(available, `quest ${quest}, item ${item}, NPC ${npc}`).toBe(true);
  }
});

it("keeps each cloth drop's waypoint tied to an item-bearing corpse observation", () => {
  const items: Record<string, ItemRecord> = JSON.parse(itemData);
  const locations = (item: number, npc: number) => items[item].sources.find(s => s.type === "npc" && s.id === npc)?.locations;
  expect(locations(2589, 260429)).toEqual([expect.objectContaining({ zone: 33, x: 43.36, y: 20.3 })]);
  expect(locations(4338, 257916)).toEqual([expect.objectContaining({ zone: 16591, x: 79.37, y: 28.65 })]);
  for (const npc of [257916, 261710, 262169]) expect(locations(4306, npc)).toEqual([]);
});
