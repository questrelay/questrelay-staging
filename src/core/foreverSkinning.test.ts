import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { canDoUnmappedInstanceObjective, eligibleItemLocations } from "./combat";
import { loadDataset } from "./data";
import { decodeGuide, encodeGuide } from "./addon";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset, ProfessionState } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});
const skinning = (skill: number): ProfessionState[] => skill ? [{ id: 393, name: "Skinning", skill, max: 300 }] : [];

it("requires Skinning at the creature's level for leather and scales", () => {
  const cases = [
    [2318, 2442, 1], // Cow
    [2318, 3056, 20], // Ghost Howl, level 12
    [8165, 4328, 220], // Firemane Scalebane, level 44
  ] as const;
  for (const [item, npc, rank] of cases) {
    const source = world.items[item].sources.find(s => s.type === "npc" && s.id === npc)!;
    expect(source.skinningSkill, world.npcs[npc].name).toBe(rank);
    const objective = { type: "item", i: 1, target: item, amount: 1, name: null, text: null,
      locations: [{ ...source.locations![0], source: "npc", sourceId: npc, chance: source.chance }] } as const;
    // Some old quest-specific pins omit the profession, even when the catalog knows it.
    const options = (skill: number) => eligibleItemLocations(world, { ...objective, locations: [...objective.locations] },
      60, "group", 55, 2, [], undefined, [], skinning(skill));
    expect(options(rank - 1).some(p => p.sourceId === npc)).toBe(false);
    expect(options(rank).find(p => p.sourceId === npc)).toMatchObject({ skinningSkill: rank });
  }
});

it("does not award unmapped Molten Core skins to a character who cannot skin a hound", () => {
  const dungeon = world.dungeons.find(d => d.name === "Molten Core")!;
  const q = world.questById.get(6645)!;
  const obj = q.objectives.find(o => o.target === 17012)!;
  // Use the known hound on its own to exercise the unpinned instance fallback.
  const item = world.items[17012];
  const source = item.sources.find(s => s.id === 11673 && s.type === "npc")!;
  const data = { ...world, items: { ...world.items, 17012: { ...item, sources: [source] } } };
  expect(canDoUnmappedInstanceObjective(data, dungeon, obj, 60, 60, 2, [], skinning(300))).toBe(false);
  expect(canDoUnmappedInstanceObjective(data, dungeon, obj, 60, 60, 2, [], skinning(310))).toBe(true);
});

it("can finish Dragonscale Leatherworking by buying the missing scales without Skinning", async () => {
  const q = world.questById.get(5145)!;
  const data = { ...world, quests: [q], questById: new Map([[q.id, q]]), repeatables: [], dungeons: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 55), zone: 1637, x: 55, y: 64, bagItems: { 8203: 2, 8204: 2, 8165: 8 },
    questLog: [{ questId: q.id, title: q.name }], professions: [{ id: 165, name: "Leatherworking", skill: 250, max: 300 }] };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(56), professions: [165] } });
  const steps = decodeGuide(encodeGuide(guide)).steps.filter(s => s.questId === q.id);
  expect(steps.find(s => s.shoppingItem?.id === 8165)).toMatchObject({
    title: "Buy Worn Dragonscale ×2 at the auction house", shoppingItem: { quantity: 2, bagTarget: 10 },
  });
  expect(steps.at(-1)?.kind).toBe("turnin");
});
