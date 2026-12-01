import { fetchForeverFixture } from "../../tests/foreverFixture";
import { beforeAll, expect, it, vi } from "vitest";
import { loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import { PlannerQuestIndex } from "./plannerIndex";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

function request(faction: number, profile: Partial<CharacterProfile>) {
  const character: CharacterProfile = { name: "Tester", race: 3, class: 1, level: 60, xp: 0, source: "addon",
    zone: 1, x: 47, y: 53, professions: [], questLog: [], questsDone: [], ...profile };
  return { character, preferences: { ...defaultPreferences(character.level), targetLevel: Math.min(60, character.level + 1), dungeons: [], mandatoryDungeons: [],
    reputationGoals: [{ factionId: faction, target: "exalted" as const }] } };
}

function route(ids: number[], faction: number, profile: Partial<CharacterProfile>, includeDeliveries = false) {
  const quests = ids.map(id => world.questById.get(id)!);
  const repeatables = includeDeliveries ? world.repeatables.filter(record => ids.includes(record.id)) : [];
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables, mobReputation: [] };
  return planRoute(data, request(faction, profile), { background: true });
}

it.each([
  [676, 677, 76, 2],
  [420, 287, 47, 3],
  [854, 844, 76, 6],
  [535, 533, 76, 2],
])("keeps the reputation turn-in open after completing quest %i", async (lead, target, faction, race) => {
  const guide = await route([lead, target], faction, { race, questsDone: [lead, 498], bagItems: { 3601: 1 } });
  expect(guide.steps.some(step => step.kind === "turnin" && step.questId === target)).toBe(true);
});

it("closes the optional Hammerfall lead after taking Call to Arms", async () => {
  for (const profile of [{ questsDone: [677] }, { questLog: [{ questId: 677, title: "Call to Arms" }] }]) {
    const guide = await route([676, 677], 530, { race: 2, ...profile });
    expect(guide.steps.some(step => step.questId === 676)).toBe(false);
  }
});

it("earns both Undercity rewards by finishing Rude Awakening before The Mindless Ones", async () => {
  const guide = await route([363, 364], 68, { race: 5, zone: 85 });
  expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([363, 364]);
});

it("tries the preceding introductions in order before taking the quest that closes them", async () => {
  const guide = await route([1361, 1362, 1365], 76, { race: 2, zone: 17 });
  expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([1361, 1362, 1365]);
});

it("lets an Alliance character pick up From the Ashes directly after skipping Stoutfist's introduction", async () => {
  for (const questsDone of [[], [464]]) {
    const guide = await route([464, 473, 98221], 69, { zone: 11, questsDone });
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([98221]);
  }
});

it("routes the documented Dun Algaz crossing before handing in the Wetlands introduction", async () => {
  const guide = await route([455, 473, 464, 98221], 47, { zone: 11 });
  const crossing = guide.steps.find(step => step.questId === 455 && step.kind === "explore");
  expect(crossing).toMatchObject({ zone: 11, x: 53.72, y: 70.33 });
  expect(crossing?.title).toBe("Traverse Dun Algaz");
  const turns = guide.steps.filter(step => step.kind === "turnin").map(step => step.questId);
  expect(turns).toContain(98221);
  expect(turns.indexOf(473)).toBeLessThan(turns.indexOf(464));
});

it("allows Doomrigger's Clasp after Mayara's introduction and keeps the Brood ring choices exclusive", () => {
  const index = new PlannerQuestIndex(world, request(72, {}));
  expect(index.exclusiveWith.get(4764)?.has(4766) ?? false).toBe(false);
  expect(index.exclusiveWith.get(8752)?.has(8747)).toBe(true);
  expect(index.exclusiveWith.get(8747)?.has(8752)).toBe(true);
});

it("reserves the replacement Skyfury Helm for shamans who completed the retired Darkreaver quest", async () => {
  const shaman = { race: 2, class: 7, level: 59, zone: 1637 };
  const fresh = await route([8259], 76, shaman);
  expect(fresh.steps.some(s => s.questId === 8259)).toBe(false);
  const veteran = await route([8259], 76, { ...shaman, questsDone: [7668] });
  expect(veteran.steps.some(s => s.questId === 8259 && s.kind === "turnin")).toBe(true);
  const index = new PlannerQuestIndex(world, request(76, shaman));
  expect(index.exclusiveWith.get(8258)?.has(7668)).toBe(true);
});

it.each([[1, 1641, 1642, 6775], [3, 1645, 1646, 6916]])(
  "replaces a lost Tome of Divinity and uses it for a race %i paladin", async (race, giver, reader, item) => {
    const guide = await route([giver, reader], 47, { race, class: 2, level: 12, questsDone: [giver] });
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([giver, reader]);
    expect(guide.steps.find(s => s.kind === "accept" && s.questId === reader)?.sourceItem).toBe(item);
  },
);

it("takes Senir's Observations from its giver while carrying Grelin's Report", async () => {
  const guide = await route([420], 47, { questsDone: [282], bagItems: { 2619: 1 } });
  const accept = guide.steps.find(step => step.questId === 420 && step.kind === "accept");
  expect(accept?.npcId).toBe(1965);
  expect(accept?.sourceItem).toBeUndefined();
});

it("accepts Rot Hide Clues at the corpse-laden boat even when its provided clue is in the bags", async () => {
  const guide = await route([439], 68, { race: 5, questsDone: [438], bagItems: { 3234: 1 } });
  const accept = guide.steps.find(step => step.questId === 439 && step.kind === "accept");
  expect(accept?.zone).toBe(130);
  expect(accept?.sourceItem).toBeUndefined();
});

it.each([
  [123, 1307, 72, 3], [830, 4881, 76, 2], [8308, 20460, 609, 3],
])("uses quest %i's actual starter directly from the bags", async (id, item, faction, race) => {
  const guide = await route([id], faction, { race, bagItems: { [item]: 1 } });
  expect(guide.steps.find(s => s.kind === "accept" && s.questId === id)).toMatchObject({ sourceItem: item, x: 47, y: 53 });
  expect(guide.steps.some(s => s.kind === "turnin" && s.questId === id)).toBe(true);
});

it("accepts the Shipping Label from bags and delivers it to Dokimi exactly once", async () => {
  const profile = { race: 2, zone: 14, reputations: [{ id: 2587, name: "Durotar Supply and Logistics", value: 0,
    min: 0, max: 3000, standing: 4 }] };
  const guide = await route([98248], 2587, { ...profile, bagItems: { 280180: 1 } }, true);
  expect(guide.steps.find(s => s.kind === "accept" && s.questId === 98248)).toMatchObject({ sourceItem: 280180, zone: 14 });
  expect(guide.steps.find(s => s.kind === "reputation" && s.npcId === 256386)).toMatchObject({ zone: 17 });
  expect(guide.summary.reputations[0].earned).toBe(2000);
  const without = await route([98248], 2587, profile, true);
  expect(without.summary.reputations[0].earned).toBe(0);
});
