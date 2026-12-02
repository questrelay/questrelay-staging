import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { defaultPreferences, emptyCharacter } from "./guide";
import { loadDataset } from "./data";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function forQuest(id: number, race: number, changes: Partial<CharacterProfile>) {
  const quest = world.questById.get(id)!;
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), children: new Map(),
    dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(race, 1, 46), source: "addon" as const,
    questLog: [{ questId: id, title: quest.name }], ...changes };
  const guide = await planRoute(data, { character, preferences: defaultPreferences(character.level + 1) });
  return decodeGuide(encodeGuide(guide)).steps.filter(s => s.questId === id);
}

it("can collect the final Raptor Head at a witnessed Sunscale camp in the northern Barrens", async () => {
  const origin = { zone: 17, x: 43.48, y: 14.97 };
  const steps = await forQuest(869, 2, { ...origin, level: 18, bagItems: { 5062: 11 } });
  expect(steps.find(s => s.kind === "collect")).toMatchObject({
    ...origin, npcId: 3256, objectiveRefs: [expect.objectContaining({ questId: 869, index: 1 })] });
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("takes a Horde player to Scoutmaster Vargas for the eye recorded on his corpse", async () => {
  const character = { zone: 16591, x: 75.48, y: 34.26 };
  const steps = await forQuest(95882, 2, character);
  expect(steps.find(s => s.kind === "collect")).toMatchObject({ zone: 16591, npcId: 260211 });
  expect(steps.at(-1)).toMatchObject({ kind: "turnin", npcId: 258031 });
  expect((await forQuest(95882, 2, { ...character, bagItems: { 268581: 1 } })).map(s => s.kind)).toEqual(["turnin"]);
});

it("finds the gryphon that drops the Hybrid Haunch when the player already has the spice blend", async () => {
  expect(world.questById.get(79677)).toMatchObject({ level: 40, minLevel: 26 });
  const steps = await forQuest(79677, 1, { zone: 267, x: 86.59, y: 42.69, level: 43, bagItems: { 213527: 1 } });
  expect(steps.find(s => s.kind === "collect")).toMatchObject({ zone: 267, npcId: 2347 });
  expect(steps.at(-1)).toMatchObject({ kind: "turnin", npcId: 217300 });
});

it("returns the stolen shipments to Booty Bay after leaving the northern crash site", async () => {
  expect(world.questById.get(97328)?.start).toMatchObject({ type: "object", id: 661516 });
  const steps = await forQuest(97328, 1, { zone: 33, x: 31.55, y: 12.95, level: 38, bagItems: { 277953: 8 } });
  expect(steps.at(-1)).toMatchObject({ kind: "turnin", zone: 33, npcId: 4631, npcName: "Wharfmaster Lozgil" });
  expect(steps.at(-1)?.y).toBeGreaterThan(72);
});
