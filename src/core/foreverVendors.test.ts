import { expect, it } from "vitest";
import type { Dataset } from "./types";
import itemData from "../../public/data/forever/items.json?raw";
import npcData from "../../public/data/forever/npcs.json?raw";

it("exports Gyrochronatom stock and usable NPC records for the Stranglethorn suppliers", () => {
  const items: Dataset["items"] = JSON.parse(itemData);
  const npcs: Dataset["npcs"] = JSON.parse(npcData);
  for (const id of [2685, 2687, 8679]) {
    const vendor = items[4389].sources.find(source => source.type === "vendor" && source.id === id);
    expect(vendor?.maxCount).toBe(1);
    expect(vendor?.locations?.some(point => point.zone === 33)).toBe(true);
    expect(npcs[id].friendly).toContain("H");
  }
});
