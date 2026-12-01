import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { eligibleItemLocations } from "./combat";
import type { Dataset, Dungeon, ItemRecord, Quest } from "./types";

const items: Record<number, ItemRecord> = JSON.parse(readFileSync(
  new URL("../../public/data/forever/items.json", import.meta.url), "utf8",
));
const quests: Quest[] = JSON.parse(readFileSync(new URL("../../public/data/forever/quests.json", import.meta.url), "utf8"));

it("offers all three documented Teldrassil sources for Dewy Lasher Fronds", () => {
  const farms = items[286017].sources.filter(s => s.type === "npc" && s.locations?.some(p => p.zone === 141)
    && s.documentedLoot);
  expect(farms.map(s => s.id).sort()).toEqual([275703, 275708, 276099]);
});

it("shows a known boss with no floor pin only inside the selected dungeon", () => {
  const scale = quests.find(q => q.id === 2770)!.objectives.find(o => o.target === 8707)!;
  const dungeon = { areas: [1176] } as Dungeon;
  const dataset = { items, dungeons: [dungeon], zoneById: new Map([[440, {}]]),
    npcs: { 7273: { level: 46, maxLevel: 46, rank: 1 } } } as unknown as Dataset;
  expect(scale.instruction).toContain("Gahz'rilla inside Zul'Farrak");
  expect(eligibleItemLocations(dataset, scale, 60, "solo", 46, 1, [])).toEqual([]);
  expect(eligibleItemLocations(dataset, scale, 60, "dungeon", 46, 1, [], { dungeon, outdoor: "solo" }))
    .toContainEqual(expect.objectContaining({ instanceEntrance: true, area: 1176 }));
});

it("keeps the first Titan Relic and uses the supplied relic for both faction follow-ups", () => {
  for (const [first, starter, next, supplied] of [[95664, 270866, 98823, 287958], [95810, 270865, 98824, 287959]]) {
    expect(quests.find(q => q.id === first)).toMatchObject({ sourceItem: starter, itemOnAccept: starter });
    const delivery = quests.find(q => q.id === next)!;
    expect(delivery.itemOnAccept).toBe(supplied);
    expect(delivery.objectives).toMatchObject([{ type: "item", target: supplied, locations: [] }]);
  }
});

it("uses the confirmed fire-totem sources and preserves measured water-totem alternatives", () => {
  const fire = items[274044].sources.filter(s => s.type === "npc" && s.documentedLoot);
  expect(fire.some(s => s.id === 2945 && s.locations?.some(p => p.zone === 3))).toBe(true); // Murdaloc
  const water = items[274046].sources;
  expect(water.find(s => s.id === 4362)?.reportedChance).toBeCloseTo(350 / 8093);
  expect(water.find(s => s.id === 4361)?.reportedChance).toBeCloseTo(284 / 6934);
  expect(items[264356].sources.find(s => s.id === 706)).toMatchObject({ documentedLoot: true, chance: 0 });
});

it("keeps the coffer, vendors and class-doll piles separate from creature kills", () => {
  for (const [id, type] of [[11752, "object"], [2686, "vendor"], [4808, "object"], [19813, "object"]] as const) {
    expect(items[id].sources.some(s => s.type === type && s.locations?.length)).toBe(true);
    expect(items[id].sources.filter(s => s.type === "npc")).toEqual([]);
  }
  expect(items[19813].sources.some(s => s.type === "object" && s.randomLoot && s.chance === 0)).toBe(true);
});
