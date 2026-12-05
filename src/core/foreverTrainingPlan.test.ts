import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter, journeyPreferences } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";
import { trainingCatalog } from "./trainingCatalog";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const all = await loadDataset();
    world = { ...all, quests: [], questById: new Map(), children: new Map(), repeatables: [], mobReputation: [], dungeons: [] };
  } finally { vi.unstubAllGlobals(); }
});

it("routes optional class and profession stops independently of quest filters and leaves character progress observed", async () => {
  const mage = trainingCatalog.classes.find(c => c.id === 8)!;
  const teacher = mage.trainers.find(t => t.id === 328)!;
  const character = { ...emptyCharacter(1, 8, 18), ...teacher, professions: [
    { id: 129, name: "First Aid", skill: 73, max: 75, bonus: 15 },
  ] };
  const preferences = defaultPreferences(25);
  const ordinary = await planRoute(world, { character, preferences });
  expect(ordinary.steps.filter(s => s.kind === "train" || s.kind === "profession")).toHaveLength(0);
  const trained = await planRoute(world, { character, preferences: { ...preferences, professions: [],
    routineClassTraining: true, professionTargets: [{ id: 129, target: 80 }] } });
  expect(trained.steps.filter(s => s.title.startsWith("Review Mage training"))).toHaveLength(1);
  expect(trained.steps.find(s => s.npcId === 328)?.detail).toContain("Frostbolt");
  const checkpoints = trained.steps.flatMap(s => s.professionProgress ? [s.professionProgress] : []);
  expect(checkpoints).toContainEqual({ id: 129, cap: 150 });
  expect(checkpoints.at(-1)).toEqual({ id: 129, skill: 80 });
  expect(trained.character.professions).toEqual(character.professions);
  expect(trained.summary.totalXp).toBe(ordinary.summary.totalXp);
});

it("honors faction and two occupied primary slots and skips destinations in excluded zones", async () => {
  const horde = { ...emptyCharacter(2, 1, 60), zone: 1637, x: 52, y: 63, professions: [
    { id: 186, name: "Mining", skill: 1, max: 75 }, { id: 164, name: "Blacksmithing", skill: 1, max: 75 },
  ] };
  const preferences = { ...defaultPreferences(60), professionTargets: [{ id: 165, target: 10 }, { id: 129, target: 1 }] };
  const guide = await planRoute(world, { character: horde, preferences });
  expect(guide.preferences.professionTargets).toEqual([{id: 129, target: 1}]);
  const teacher = guide.steps.find(s => s.professionProgress?.cap === 75)!;
  const aid = trainingCatalog.professions.find(p => p.id === 129)!;
  expect(aid.tiers[0].trainers.some(t => t.id === teacher.npcId && (t.factionMask & 2))).toBe(true);
  const excluded = await planRoute(world, { character: horde, preferences: { ...preferences,
    excludedZones: aid.tiers[0].trainers.map(t => t.zone) } });
  expect(excluded.steps.some(s => s.professionProgress)).toBe(false);
  expect(excluded.steps.some(s => s.detail?.includes("No reachable"))).toBe(true);
});

it("defers elective visits while a native timer remains active on an unidentified carried quest", async () => {
  const character = { ...emptyCharacter(1, 8, 60), source: "addon" as const, zone: 1519, x: 50, y: 45,
    updatedAt: new Date().toISOString(), questLog: [{ title: "Carried timer", timeLeftVerified: true, timeLeftSeconds: 300 }] };
  const guide = await planRoute(world, { character, preferences: { ...defaultPreferences(60), routineClassTraining: true,
    professionTargets: [{ id: 129, target: 25 }] } });
  expect(guide.steps.some(s => s.professionProgress || s.kind === "train")).toBe(false);
  expect(guide.steps.some(s => s.detail?.includes("current timed quest"))).toBe(true);
});

it("reserves both primary slots when an imported character has Inscription and Jewelcrafting", async () => {
  const character = { ...emptyCharacter(1, 1, 60), zone: 1519, x: 52, y: 63, professions: [
    { id: 0, name: "Inscription", skill: 12, max: 75 }, { id: 755, name: "Jewelcrafting", skill: 1, max: 75 },
  ] };
  const saved = { ...defaultPreferences(60), professions: [164, 773, 755, 185, 356, 129],
    professionTargets: [{ id: 164, target: 1 }, { id: 129, target: 1 }] };
  const review = journeyPreferences(world, character, saved);
  const guide = await planRoute(world, { character, preferences: saved });
  expect(review.professions).toEqual([773, 755, 185, 356, 129]);
  expect(review.professionTargets).toEqual([{id: 129, target: 1}]);
  expect(guide.preferences.professions).toEqual(review.professions);
  expect(guide.preferences.professionTargets).toEqual(review.professionTargets);
  expect(saved.professions).toEqual([164, 773, 755, 185, 356, 129]);
  expect(guide.steps.some(step => step.professionProgress?.id === 164)).toBe(false);
  expect(guide.steps.some(step => step.professionProgress?.id === 129)).toBe(true);
});

it("shares two slots across quest-only, training-only and combined selections while keeping all secondary skills", () => {
  const character = emptyCharacter(1, 1, 60);
  const saved = { ...defaultPreferences(60), professions: [164, 185, 333, 356, 129, 171],
    professionTargets: [{id: 171, target: 150}, {id: 129, target: 100}] };
  expect(journeyPreferences(world, character, saved).professions).toEqual([164, 185, 356, 129, 171]);
  const trainingOnly = {...saved, professionTargets: [{id: 393, target: 75}, {id: 171, target: 150}]};
  expect(journeyPreferences(world, character, trainingOnly).professions).toEqual([185, 356, 129, 171]);
  const valid = {...saved, professions: [164, 171, 185, 356, 129]};
  expect(journeyPreferences(world, character, valid)).toBe(valid);
});

it("counts legacy string-valued skills and recovers IDs by name when regenerating an imported guide", async () => {
  const player = emptyCharacter(1, 1, 60);
  const character = { ...player, professions: [null, {id: "755", name: "Jewelcrafting", skill: "12", max: "75"},
    {id: -1, name: "Inscription", skill: 30, max: 75}] as unknown as typeof player.professions };
  const choices = { ...defaultPreferences(60), professions: [171, 755, 773, 356] };
  expect(journeyPreferences(world, character, choices).professions).toEqual([755, 773, 356]);
  const guide = await planRoute(world, { character, preferences: choices });
  expect(guide.preferences.professions).toEqual([755, 773, 356]);
  expect(guide.character.professions.map(p => [p.id, p.skill])).toEqual([[755, 12], [773, 30]]);
});

it("requires a friendly book vendor for Expert Fishing unless the character already has the book", async () => {
  const player = {...emptyCharacter(1, 1, 60), zone: 33, x: 27, y: 77,
    reputations: [{id: 21, name: "Booty Bay", value: -8000, standing: 2, min: -6000, max: -3000}],
    professions: [{id: 356, name: "Fishing", skill: 150, max: 150}]};
  const preferences = {...defaultPreferences(60), professionTargets: [{id: 356, target: 151}]};
  const hostile = await planRoute(world, {character: player, preferences});
  expect(hostile.steps.some(s => s.professionProgress)).toBe(false);
  const carried = await planRoute(world, {character: {...player, bagItems: {16083: 1}}, preferences});
  expect(carried.steps.some(s => s.professionProgress?.cap === 225)).toBe(true);
});
