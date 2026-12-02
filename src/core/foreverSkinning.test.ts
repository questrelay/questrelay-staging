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

it.each([[75, 2], [150, 2.5], [225, 3], [300, 3], [0, 3]])(
  "prices Gathering Leather with the Skinning cast for trained maximum %i", async (max, cast) => {
    const q = world.questById.get(768)!;
    const data = { ...world, quests: [q], questById: new Map([[q.id, q]]), repeatables: [], dungeons: [], mobReputation: [] };
    const character = { ...emptyCharacter(2, 1, 12), zone: 215, x: 49.46, y: 50.77, bagItems: { 2318: 11 },
      questLog: [{ questId: q.id, title: q.name }], professions: [{ id: 393, name: "Skinning", skill: 60, max }] };
    const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(13), professions: [393] } });
    const step = guide.steps[0];
    expect(step).toMatchObject({ kind: "collect", detail: expect.stringContaining("Skin Prairie Stalker") });
    // One leather outstanding, 39.7046% mean yield. A full 17-stalker camp
    // has a small chance of missing on every skin, adding less than 0.1 second.
    const activeSeconds = (8 + cast) / 0.397046;
    expect(step.time! * 60).toBeGreaterThanOrEqual(activeSeconds);
    expect(step.time! * 60).toBeLessThan(activeSeconds + 0.1);
  },
);

it("counts all ten expected skins for a batched Salve via Skinning farm in Felwood", async () => {
  const quests = [5890, 5155].map(id => world.questById.get(id)!);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), repeatables: [], dungeons: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 55), zone: 361, x: 38.83, y: 60.38, bagItems: { 11511: 1 },
    questLog: quests.map(q => ({ questId: q.id, title: q.name })), professions: skinning(280) };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(56), professions: [393] } });
  const index = guide.steps.findIndex(s => s.questId === 5890 && s.kind === "collect");
  const step = guide.steps[index];
  expect(step).toMatchObject({ group: expect.stringContaining("batch:"), detail: expect.stringContaining("Skin Angerclaw Mauler") });
  const seconds = (step.time! - guide.steps[index - 1].time! - (step.travelMinutes ?? 0)) * 60;
  // Five patches at 50% mean yield. Travel was removed, and this camp has
  // enough initially live maulers that the modeled respawn adds under a second.
  expect(seconds).toBeGreaterThanOrEqual(110);
  expect(seconds).toBeLessThan(111);
});

it("counts one respawn and shared kills when skinning the hounds for two Felwood quests", async () => {
  const salve = world.questById.get(5890)!;
  const forces = world.questById.get(5155)!;
  // Isolate the real hound source to exercise the combined stop. With the
  // full catalog the planner prefers a separate, more populated mauler camp.
  const hound = 7125;
  const quests = [forces, { ...salve, objectives: salve.objectives.map(o => ({ ...o, locations: o.locations.filter(p => p.sourceId === hound) })) }];
  const patch = world.items[11512];
  const data = { ...world, items: { ...world.items, 11512: { ...patch, sources: patch.sources.filter(s => s.id === hound) } },
    quests, questById: new Map(quests.map(q => [q.id, q])), repeatables: [], dungeons: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 55), zone: 361, x: 38.83, y: 60.38, bagItems: { 11511: 1 },
    questLog: quests.map(q => ({ questId: q.id, title: q.name })), professions: skinning(280) };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(56), professions: [393] } });
  const step = guide.steps[0];
  expect(step).toMatchObject({ kind: "kill", group: expect.stringContaining("batch:"), detail: expect.stringContaining("Skin Jaedenar Hound") });
  expect(step.objectiveRefs).toHaveLength(4);
  // The guardians are 54 yards downhill but 129 yards back, outside the
  // shared marker. Sixteen quest kills, six additional hounds and ten skins
  // belong here. The first skin and four fight/skin cycles overlap the reset.
  expect(guide.steps[1].title).toBe("Kill Jaedenar Guardian ×4");
  const idle = 840 - 3 - 4 * (8 + 3);
  expect(step.time! * 60).toBeCloseTo(22 * 8 + 10 * 3 + idle, 6);
});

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
