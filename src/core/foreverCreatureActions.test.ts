import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function route(id: number, race: number, cls: number, level: number, profile: Partial<CharacterProfile> = {},
  { dungeonId, allSteps = false }: { dungeonId?: number; allSteps?: boolean } = {}) {
  const quest = world.questById.get(id)!;
  const dungeons = dungeonId ? [{ ...world.dungeonById.get(dungeonId)!, quests: [id] }] : [];
  const selected = dungeons.map(d => d.id);
  const data = { ...world, quests: [quest], questById: new Map([[id,quest]]), dungeons, mobReputation: [], repeatables: [] };
  const character = { ...emptyCharacter(race, cls, level), zone: quest.start!.zone!, x: quest.start!.x!, y: quest.start!.y!,
    questsDone: [...quest.preAll, ...quest.preAny], bagItems: {}, ...profile };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(Math.min(60, level + 1)), dungeons: selected,
    mandatoryDungeons: selected, allowGroupQuests: true } });
  const steps = decodeGuide(encodeGuide(guide)).steps;
  return allSteps ? steps : steps.filter(s => s.questId === id || (dungeonId && s.kind === "dungeon"));
}

it.each([[2954,1,1,50,"talk","Stone Watcher"],[4921,2,1,20,"use","Mankrik"],[1950,1,8,35,"talk","Plucky"],
  [5929,4,11,12,"talk","Bear Spirit"],[5930,6,11,12,"talk","Bear Spirit"]] as const)(
  "routes quest %i to its noncombat interaction at a legal character level", async (id,race,cls,level,kind,label) => {
    const steps = await route(id,race,cls,level);
    const action = steps.find(s => s.kind === kind);
    expect(action, JSON.stringify(steps)).toBeDefined();
    expect(action!.title).toContain(label);
    expect(action!.minCombatLevel).toBeUndefined();
    expect(steps.some(s => s.kind === "kill")).toBe(false);
    expect(steps.at(-1)?.kind).toBe("turnin");
  });

it("leads Tooga to his wife, and activates the Threshwackonator before its real fight at Gelkak", async () => {
  const turtle = await route(1560,1,1,50,{ hearth: "Gadgetzan", bagItems: { 6948: 1 } },{ allSteps: true });
  expect(turtle.find(s => s.kind === "explore")).toMatchObject({ title: expect.stringMatching(/Tooga.*Torta/), x: 66.58, y: 25.67 });
  expect(turtle.slice(turtle.findIndex(s => s.kind === "accept"), turtle.findIndex(s => s.kind === "turnin"))
    .some(s => ["fly","transport","hearth"].includes(s.kind))).toBe(false);
  const robot = await route(2078,1,1,21);
  expect(robot.map(s => s.kind)).toEqual(["accept","use","kill","turnin"]);
  expect(robot[1].title).toMatch(/key/i);
  expect(robot[2]).toMatchObject({ x: 56.66, y: 13.48 });
});

it("questions both Silithus witnesses without fighting either one", async () => {
  const steps = await route(8304,1,1,59);
  expect(steps.filter(s => s.kind === "talk").map(s => s.npcName).sort()).toEqual(["Frankal Stonebridge", "Rutgar Glyphshaper"]);
});

it("compares the Forever client dialogue counters to each reviewed monster entry", () => {
  for (const [quest, npc] of [[91209,246152],[92947,253576],[93926,252155],[95647,262681]]) {
    expect(world.questById.get(quest)?.objectives.find(o => o.target === npc)?.type).toBe("talk");
  }
  expect(world.questById.get(92947)?.objectives.filter(o => o.type === "creature").map(o => o.amount)).toEqual([7,7,7]);
});

it.each([[1,332,1519],[2,3401,1637]])("sends rogue race %i to their letter provider and the trapped chest", async (race,npc,zone) => {
  const provider = world.npcs[npc].locations[0];
  const steps = await route(6681,race,4,25,{ zone, x: provider.x, y: provider.y, knownSpells: [2836] });
  expect(steps[0]).toMatchObject({ kind: "accept", npcId: npc, detail: expect.stringMatching(/Ask .*Elegant Letter/) });
  expect(steps.find(s => s.kind === "explore")).toMatchObject({ title: "Pass the Rite of Cunning", detail: expect.stringMatching(/Detect Traps/) });
  expect(steps.at(-1)?.kind).toBe("turnin");
  expect(steps.some(s => s.kind === "kill")).toBe(false);
});

it("feeds Kyle a real piece of meat and skips hunting when the player carries it", async () => {
  const fresh = await route(99411,6,1,7);
  expect(fresh.map(s => s.kind)).toEqual(["accept","collect","use","turnin"]);
  expect(fresh[1].title).toMatch(/plainstrider.*Tender Strider Meat/);
  const held = await route(99411,6,1,7,{ bagItems: { 287505: 1 } });
  expect(held.map(s => s.kind)).toEqual(["accept","use","turnin"]);
});

it("requires a caravan offer for Writ of Safe Passage, then takes the actual writ to be signed", async () => {
  expect(await route(9165,1,1,59)).toEqual([]);
  const active = await route(9165,1,1,59,{ bagItems: { 22593: 1 }, questLog: [{ questId: 9165, title: "Writ of Safe Passage" }] });
  expect(active.find(s => s.kind === "talk")?.title).toMatch(/Chambers sign/);
});

it("offers blood before fighting the soul, and reads the Bloody Note before climbing the watchtower", async () => {
  const soul = await route(95885,2,1,24);
  expect(soul.map(s => s.kind)).toEqual(["accept","use","kill","turnin"]);
  expect(soul[2].objectiveRefs?.[0].index).toBe(3);
  const western = world.questById.get(93927)!.objectives;
  expect(western.map(o => o.target)).toEqual([254871,263415,263418,256966]);
  expect(western.map(o => o.i)).toEqual([1,3,4,2]);
});

it("gets the spider's poison inside Blackrock Spire before speaking to Ragged John outside", async () => {
  const steps = await route(4866,2,1,59,{},{ dungeonId: 1583 });
  expect(steps.map(s => s.kind)).toEqual(["accept", "dungeon", "talk", "turnin"]);
  expect(steps[1].detail).toMatch(/Mother Smolderweb.*poison/);
  expect(steps[2]).toMatchObject({ zone: 46, npcName: "Ragged John" });
});
