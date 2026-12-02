import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { applyPlanningOverrides } from "./planningOverrides";
import type { CharacterProfile, Dataset, GuideStep, PlanPreferences } from "./types";

const questId = 92707, mallet = 216483, wristguards = 253711;
let data: Dataset;

beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function route(profile: Partial<CharacterProfile> = {}, options: Partial<PlanPreferences> = {}) {
  const quest = data.questById.get(questId)!;
  const world = { ...data, quests: [quest], questById: new Map([[questId, quest]]),
    children: new Map(), repeatables: [], dungeons: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 38), zone: 45, x: 68, y: 74, ...profile };
  const guide = await planRoute(world, { character, preferences: {
    ...defaultPreferences(character.level + 1), ...options,
  } });
  return decodeGuide(encodeGuide(guide)).steps.filter(step => step.questId === questId);
}

function wording(step: GuideStep) { return `${step.title} ${step.detail}`; }
function gatherMallet(step: GuideStep) { return step.shoppingItem?.id === mallet; }
function gong(step: GuideStep) { return /gong/i.test(wording(step)) && !gatherMallet(step); }

it("keeps the wristguards as the quest giver in the character's resolved catalog", () => {
  const world = applyPlanningOverrides(data, emptyCharacter(2, 1, 38));
  expect(world.questById.get(questId)?.start).toMatchObject({ type: "item", id: wristguards });
});

it("obtains the mallet before ringing the gong and looting the Horde quest starter", async () => {
  const steps = await route();
  const farm = steps.findIndex(gatherMallet), summon = steps.findIndex(gong);
  expect(farm).toBeGreaterThanOrEqual(0);
  expect(steps[farm].shoppingItem).toMatchObject({ id: mallet, bagTarget: 1 });
  expect(steps[farm].npcId).toBeGreaterThanOrEqual(2552);
  expect(steps[farm].npcId).toBeLessThanOrEqual(2557);
  expect(summon).toBeGreaterThan(farm);
  expect(steps[summon]).toMatchObject({ kind: "collect", zone: 45, x: 68, y: 74,
    shoppingItem: { id: wristguards, bagTarget: 1 } });
  expect(steps.slice(summon).map(wording).join(" ")).toMatch(/(?:two|2) Witherbark Champions/i);
  expect(steps.findIndex(step => step.kind === "accept" && step.sourceItem === wristguards)).toBeGreaterThan(summon);
  expect(steps.filter(step => step.shoppingItem?.id === wristguards)).toHaveLength(1);
  expect(steps.at(-1)).toMatchObject({ kind: "turnin", npcId: 2771 });
});

it("uses an owned mallet but still requires an eligible fight", async () => {
  const bags = { [mallet]: 1 };
  const steps = await route({ bagItems: bags });
  expect(steps.some(gatherMallet)).toBe(false);
  expect(steps.some(gong)).toBe(true);
  expect(steps.at(-1)?.kind).toBe("turnin");
  expect((await route({ level: 32, bagItems: bags })).some(gong)).toBe(false);
  expect((await route({ level: 35, bagItems: bags }, { allowGroupQuests: true })).some(gong)).toBe(true);
});

it("skips the entire encounter for held wristguards, even below the solo fight level", async () => {
  const steps = await route({ level: 30, bagItems: { [wristguards]: 1 } });
  expect(steps.map(step => step.kind)).toEqual(["accept", "turnin"]);
  expect(steps[0].sourceItem).toBe(wristguards);
});

it("turns in an active quest with the wristguards and does not offer it to Alliance", async () => {
  const questLog = [{ questId, title: "The Giant in the Den", readyForTurnIn: true }];
  const steps = await route({ questLog, bagItems: { [wristguards]: 1 } });
  expect(steps.map(step => step.kind)).toEqual(["turnin"]);
  expect(await route({ race: 1, bagItems: { [mallet]: 1, [wristguards]: 1 } })).toEqual([]);
});

it("recovers missing wristguards for a quest in the log without accepting it again", async () => {
  const steps = await route({ questLog: [{ questId, title: "The Giant in the Den",
    objectives: [{ text: "Goliath's Wristguards: 0/1", done: false }] }], bagItems: {} });
  expect(steps.some(gatherMallet)).toBe(true);
  expect(steps.some(gong)).toBe(true);
  expect(steps.some(step => step.kind === "accept")).toBe(false);
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("does not send the player to the cave when Arathi is excluded or the quest has already been delivered", async () => {
  expect(await route({}, { excludedZones: [45] })).toEqual([]);
  expect(await route({ questsDone: [questId] })).toEqual([]);
});
