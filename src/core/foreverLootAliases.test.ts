import { expect, it } from "vitest";
import itemsText from "../../public/data/forever/items.json?raw";
import questsText from "../../public/data/forever/quests.json?raw";
import type { ItemRecord, Quest } from "./types";

it("keeps quest rewards while excluding drops that actually point to a loot group", () => {
  const items: Record<string, ItemRecord> = JSON.parse(itemsText);
  const quests: Quest[] = JSON.parse(questsText);
  for (const [item, type, id] of [[2043, "npc", 10819], [12000, "object", 179703], [1017, "object", 180685]] as const) {
    expect(items[item].sources.some(s => s.type === type && s.id === id)).toBe(false);
  }
  expect(quests.find(q => q.id === 98)?.rewardItems).toContainEqual({ id: 2043, count: 1, choice: true });
  for (const id of [4126, 4134]) {
    expect(quests.find(q => q.id === id)?.rewardItems).toContainEqual({ id: 12000, count: 1, choice: true });
  }
});
