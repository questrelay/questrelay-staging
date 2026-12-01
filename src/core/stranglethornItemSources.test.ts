import { expect, it } from "vitest";
import type { ItemRecord, Quest } from "./types";
import itemData from "../../public/data/forever/items.json?raw";
import questData from "../../public/data/forever/quests.json?raw";

it("places Akiris Reeds at the Naga Explorers and keeps Brinescale Tridents at the northern skirmishers", () => {
  const items: Record<string, ItemRecord> = JSON.parse(itemData);
  const quests: Quest[] = JSON.parse(questData);
  for (const [questId, itemId, mobId, x, y] of [
    [617, 4029, 1907, 26.2, 62.42],
    [95773, 270305, 262397, 23.07, 26.12],
  ]) {
    const point = { zone: 33, x, y };
    const objective = quests.find(quest => quest.id === questId)?.objectives.find(obj => obj.target === itemId);
    expect(objective?.locations).toEqual([expect.objectContaining({ source: "npc", sourceId: mobId, ...point })]);
    expect(items[itemId].sources).toEqual([expect.objectContaining({
      type: "npc", id: mobId, locations: [expect.objectContaining(point)],
    })]);
  }
});
