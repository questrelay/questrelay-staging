import { expect, it } from "vitest";
import type { Dungeon, Quest } from "./types";
import dungeonData from "../../public/data/forever/dungeons.json?raw";
import questData from "../../public/data/forever/quests.json?raw";

it("keeps Grark's outdoor escort out of Blackrock Depths while including the Angerforge follow-up", () => {
  const dungeons: Dungeon[] = JSON.parse(dungeonData);
  const depths = dungeons.find(d => d.id === 1584)!;
  const quests: Quest[] = JSON.parse(questData);
  const escort = quests.find(q => q.id === 4121)!;
  expect(escort.zone).toBe(46); // Burning Steppes, where the escort starts
  expect(depths.areas).not.toContain(escort.area);
  expect(depths.quests).not.toContain(escort.id);
  expect(depths.quests).toContain(4132);
});

it.each([
  [6981, 10441, 3654, 718],
  [7781, 19003, 11583, 2677],
  [7783, 19002, 11583, 2677],
])("uses the verified encounter and entrance for dungeon loot starter #%i", (id, item, boss, instance) => {
  const dungeons: Dungeon[] = JSON.parse(dungeonData);
  const dungeon = dungeons.find(d => d.id === instance)!;
  const quest = (JSON.parse(questData) as Quest[]).find(q => q.id === id)!;
  expect(dungeon.quests).toContain(id);
  expect(quest.start).toMatchObject({ type: "item", id: item, area: instance,
    locations: [expect.objectContaining({ ...dungeon.entrance, area: instance, source: "npc", sourceId: boss })] });
});
