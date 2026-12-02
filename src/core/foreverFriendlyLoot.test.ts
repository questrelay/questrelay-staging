import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { canLootNpc, eligibleItemLocations } from "./combat";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("finishes Gathering Leather from Samuel Hawke's position using a documented skin", async () => {
  const q = world.questById.get(768)!;
  const character = { ...emptyCharacter(2, 1, 59), zone: 45, x: 45.97, y: 45.21, bagItems: { 2318: 11 },
    questLog: [{ questId: q.id, title: q.name }], professions: [{ id: 393, name: "Skinning", skill: 300, max: 300 }] };
  const small = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const route = await planRoute(small, { character, preferences: { ...defaultPreferences(60), professions: [393],
    reputationGoals: [{ factionId: 81, target: "exalted" }] } });
  const steps = route.steps.filter(s => s.questId === q.id);
  const collect = steps.find(s => s.kind === "collect");
  const skin = world.items[2318].sources.find(s => s.skinningSkill &&
    collect?.detail === `Skin ${world.npcs[s.id].name} · Quest: Gathering Leather`);
  expect(skin?.locations?.some(p => p.zone === collect?.zone)).toBe(true);
  expect(steps.at(-1)?.kind).toBe("turnin");
  expect(world.items[2318].sources.some(s => s.type === "npc" && s.id === 15127)).toBe(false);
});

it.each([1, 2, 95, 96])("uses combat reactions for ordinary cloth and skin farms on race %i", race => {
  const horde = race === 2 || race === 96;
  expect(canLootNpc(world, 2344, 60, "solo", 60, race)).toBe(horde); // Dun Garok Mountaineer
  expect(canLootNpc(world, 2619, 60, "solo", 60, race)).toBe(!horde); // Hammerfall Grunt
  const q = world.questById.get(768)!;
  const points = eligibleItemLocations(world, q.objectives[0], 60, "solo", q.level, race, [], undefined, [],
    [{ id: 393, name: "Skinning", skill: 300, max: 300 }]);
  expect(points.some(p => p.sourceId === 2274)).toBe(false); // The quest transforms Stanley into a different NPC.
  expect(canLootNpc(world, 7271, 60, "dungeon", 60, race)).toBe(true); // Witch Doctor Zum'rah changes reaction.
  expect(canLootNpc(world, 4624, 60, "solo", 60, race)).toBe(true); // Booty Bay can be set At War.
});

it("honors explicit encounters, racial differences and a synced At War exception", () => {
  expect(canLootNpc(world, 2344, 60, "solo", 60, 1, [], true)).toBe(true);
  // This Forever racial peace flag applies to humans; dwarves have a different faction entry.
  expect(canLootNpc(world, 2658, 60, "solo", 60, 1)).toBe(false);
  expect(canLootNpc(world, 2658, 60, "solo", 60, 3)).toBe(true);
  const friendly = { id: 471, name: "Wildhammer Clan", standing: 5, value: 5000, min: 3000, max: 9000 };
  expect(canLootNpc(world, 2658, 60, "solo", 60, 1, [friendly])).toBe(false);
  expect(canLootNpc(world, 2658, 60, "solo", 60, 1, [{ ...friendly, atWar: true }])).toBe(true);
});
