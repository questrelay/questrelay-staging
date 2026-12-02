import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { canLootNpc, eligibleItemLocations } from "./combat";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { buildReputationCamps } from "./reputationCamps";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("uses permanent potion sources even from the Ahn'Qiraj Officer's reported spawn", async () => {
  const q = world.questById.get(1073)!;
  const officer = world.npcs[15812];
  const points = eligibleItemLocations(world, q.objectives[0], 59, "group", q.level, 1, []);
  expect(points.some(p => p.sourceId === officer.id)).toBe(false);
  expect(points.some(p => p.source === "npc" && p.sourceId === 3715)).toBe(true); // Wrathtail Sea Witch
  const { zone, x, y } = officer.locations[0];
  const data = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], mobReputation: [], repeatables: [] };
  const character = { ...emptyCharacter(1, 1, 59), zone, x, y, bagItems: { 2458: 2 },
    questLog: [{ questId: q.id, title: q.name }] };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(60), allowGroupQuests: true } });
  const supply = guide.steps.find(s => s.questId === q.id && s.kind === "collect");
  expect(supply).toBeDefined();
  expect(supply?.detail).not.toMatch(/Qiraji|Anubisath/i);
  expect(guide.steps.some(s => s.questId === q.id && s.kind === "turnin")).toBe(true);
});

it("excludes ordinary invasion and holiday farms without suppressing patrols or quest-specific fights", () => {
  for (const id of [14458, 15088, 15685, 15753, 15754, 15810, 15812, 16422]) {
    expect(world.npcs[id], String(id)).toMatchObject({ eventControlledRespawn: true });
    expect(world.npcs[id].respawnSeconds).toBeUndefined();
    expect(canLootNpc(world, id, 60, "group", 60, 1)).toBe(false);
  }
  for (const id of [572, 11447]) expect(world.npcs[id].eventControlledRespawn).toBeUndefined();
  expect(world.npcs[15341].eventControlledRespawn).toBeUndefined();
  expect(world.items[20884].sources.find(s => s.type === "npc" && s.id === 15341)?.locations?.map(p => p.zone)).toEqual([3429]);
  expect(canLootNpc(world, 3475, 60, "group", 60, 2, [], true)).toBe(true); // Echeyakee's Horn
  for (const id of [9260, 9261, 9262, 9263, 9264, 9265]) {
    const q = world.questById.get(id)!;
    expect(q.liveTurnIn).toContain("Scourge Invasion");
    expect(eligibleItemLocations(world, q.objectives[0], 59, "group", q.level, 1, [])).toHaveLength(0);
  }
});

it("keeps the ordinary Southsea pirates in the Tanaris reputation circuit year-round", () => {
  const seasonal = world.mobReputation.find(m => m.creatureId === 15685)!;
  const regular = world.mobReputation.find(m => m.name === "Southsea Pirate")!;
  expect(seasonal.outdoor).toBe(false);
  expect(seasonal.awards.some(a => a.faction === 369 && a.amount > 0)).toBe(true);
  expect(regular.outdoor).toBe(true);
  const mobs = new Set(buildReputationCamps(world, [seasonal, regular]).flatMap(c => c.members.map(m => m.mob.creatureId)));
  expect(mobs).toEqual(new Set([regular.creatureId]));
});
