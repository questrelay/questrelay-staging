import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter, journeyPreferences } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";
import { trainingCatalog } from "./trainingCatalog";

let world: Dataset, sourceWorld: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const all = sourceWorld = await loadDataset();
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

it("routes Artisan Enchanting to the Uldaman entrance only when the dungeon and its approach are available", async () => {
  const dungeon = world.dungeonById.get(1337)!;
  const dataset = { ...world, dungeons: [dungeon] };
  const character = { ...emptyCharacter(1, 8, 60), zone: 3, x: 45, y: 13,
    professions: [{ id: 333, name: "Enchanting", skill: 225, max: 225 }] };
  const choices = { ...defaultPreferences(60), professionTargets: [{ id: 333, target: 226 }] };
  const selected = await planRoute(dataset, { character, preferences: { ...choices, dungeons: [1337] } });
  const lesson = selected.steps.find(s => s.professionProgress?.cap === 300);
  expect(lesson).toMatchObject({ kind: "train", ...dungeon.entrance, professionProgress: { id: 333, cap: 300 } });
  expect(lesson?.detail).toMatch(/Annora.*Map Chamber.*Temple Hall/i);
  for (const preferences of [choices, { ...choices, dungeons: [1337], excludedZones: [3] }]) {
    const blocked = await planRoute(dataset, { character, preferences });
    expect(blocked.steps.some(s => s.professionProgress?.cap === 300)).toBe(false);
    expect(blocked.steps.some(s => s.kind === "note" && s.detail?.includes("Uldaman"))).toBe(true);
  }
});

it("plans the Imperial Plate exchanges from skill 260 without repeating redeemed plans or assuming auction stock", async () => {
  const character = { ...emptyCharacter(2, 1, 60), zone: 440, x: 51.4, y: 28.7,
    professions: [{ id: 164, name: "Blacksmithing", skill: 260, max: 300 }] };
  const preferences = { ...defaultPreferences(60), professionTargets: [{ id: 164, target: 300 }],
    reputationGoals: [{ factionId: 59, target: "exalted" as const }] };
  const quests = new Map([7652,7653,7654,7655,7656,7657,7658,7659].map(id => [id, sourceWorld.questById.get(id)!]));
  const dataset = { ...world, questById: quests };
  const guide = await planRoute(dataset, { character, preferences });
  expect(guide.steps.filter(s => s.detail?.includes("A Blue Light Bargain"))).toHaveLength(1);
  const exchanges = guide.steps.filter(s => s.kind === "train" && s.npcId === 14567);
  expect(exchanges.some(s => s.detail?.includes("Thorium Bar"))).toBe(true);
  expect(guide.steps.some(s => s.professionProgress?.skill === 300)).toBe(true);
  const brotherhood = guide.summary.reputations.find(r => r.factionId === 59);
  expect(brotherhood?.sources?.find(s => s.name === "A Blue Light Bargain")?.points).toBe(100);
  expect(brotherhood?.sources?.find(s => s.name === "Imperial Plate Bracer")?.points).toBe(100);
  const finished = await planRoute(dataset, { character: { ...character, questsDone: [...quests.keys()] }, preferences });
  expect(finished.steps.some(s => s.kind === "train" && s.npcId === 14567)).toBe(false);
  const excluded = await planRoute(dataset, { character, preferences: { ...preferences, excludedZones: [440] } });
  expect(excluded.steps.some(s => s.kind === "train" && s.npcId === 14567)).toBe(false);
  const young = await planRoute(dataset, { character: { ...character, level: 49 }, preferences: { ...preferences, targetLevel: 49 } });
  expect(young.steps.some(s => s.kind === "train" && s.npcId === 14567)).toBe(false);
});

it("uses an Imperial Plate plan earned by a regular quest turn-in later in the same guide", async () => {
  const quest = sourceWorld.questById.get(7655)!;
  const dataset = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]) };
  const character = { ...emptyCharacter(2, 1, 59), zone: 440, x: 51.38, y: 28.67,
    professions: [{ id: 164, name: "Blacksmithing", skill: 260, max: 300 }], questsDone: [7652],
    questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: true }], bagItems: { 12359: 20 } };
  const preferences = { ...defaultPreferences(60), professions: [164], professionTargets: [{ id: 164, target: 261 }] };
  const guide = await planRoute(dataset, { character, preferences });
  const handIn = guide.steps.findIndex(s => s.kind === "turnin" && s.questId === quest.id);
  expect(handIn).toBeGreaterThanOrEqual(0);
  expect(guide.steps.slice(handIn + 1).some(s => s.professionProgress?.skill === 261 &&
    s.detail?.includes("Read Plans: Imperial Plate Bracers from your bags."))).toBe(true);
  expect(guide.steps.some(s => s.kind === "train" && s.npcId === 14567)).toBe(false);
  const previouslyRedeemed = await planRoute(dataset, { preferences, character: {
    ...character, questsDone: [7652, quest.id], questLog: [], bagItems: {},
  } });
  expect(previouslyRedeemed.steps.some(s => s.detail?.includes("Read Plans: Imperial Plate Bracers from your bags."))).toBe(false);
});

it("leaves late Tailoring conditional on finding a pattern and uses a carried pattern to reach 300", async () => {
  const character = { ...emptyCharacter(1, 8, 60), zone: 1519, x: 53, y: 63,
    professions: [{ id: 197, name: "Tailoring", skill: 295, max: 300 }] };
  const preferences = { ...defaultPreferences(60), professionTargets: [{ id: 197, target: 300 }] };
  const blocked = await planRoute(world, { character, preferences });
  expect(blocked.steps.some(s => s.kind === "note" && s.detail?.includes("auction house"))).toBe(true);
  expect(blocked.steps.some(s => s.professionProgress?.skill === 300)).toBe(false);
  const carried = await planRoute(world, { character: { ...character, bagItems: { 14504: 1 } }, preferences });
  expect(carried.steps.find(s => s.professionProgress?.skill === 300)?.detail).toContain("Read Pattern: Runecloth Shoulders from your bags.");
});
