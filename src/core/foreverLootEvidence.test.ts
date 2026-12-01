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
  expect(items[8165].sources.find(s => s.type === "npc" && s.id === 12739)?.chance ?? 0).toBe(0);
  expect(items[5085].sources.find(s => s.type === "npc" && s.id === 3258)?.chance).toBeGreaterThan(1);
});

it("exports a mapped source for every supplemental corpse-loot observation", () => {
  const items: Record<string, ItemRecord> = JSON.parse(itemData);
  const quests = new Map((JSON.parse(questData) as Quest[]).map(q => [q.id, q]));
  for (const line of lootEvidence.trim().split(/\r?\n/).slice(1)) {
    const [quest, item, npc] = line.split(",", 3).map(Number);
    const available = quest
      ? quests.get(quest)?.objectives.some(o => o.type === "item" && o.target === item &&
        o.locations.some(p => p.source === "npc" && p.sourceId === npc && (p.observedLoot || (p.chance ?? 0) > 0)))
      : items[item]?.sources.some(s => s.type === "npc" && s.id === npc && s.locations?.length && (s.observedLoot || s.chance > 0));
    expect(available, `quest ${quest}, item ${item}, NPC ${npc}`).toBe(true);
  }
});
