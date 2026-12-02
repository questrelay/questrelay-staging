import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide, parseProfile } from "./addon";
import { loadDataset } from "./data";
import { canLootNpc, eligibleItemLocations } from "./combat";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { PlannerQuestIndex } from "./plannerIndex";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("does not offer enemies from escort and defense waves as outdoor loot camps", () => {
  for (const npc of [1981, 2149, 2158, 2159, 2160, 3898, 3899, 3900, 3998, 4001, 4660, 6180, 9522, 9605, 12860]) {
    expect(canLootNpc(world, npc, 60, "group", 60, 1), world.npcs[npc].name).toBe(false);
  }
  // These dragonspawn also attack Grark, but have permanent spawns of their own.
  expect(canLootNpc(world, 7042, 60, "group", 60, 1)).toBe(true);
});

it("does not direct a cloth donor to Caedakar's escort ambush for their last Silk Cloth", async () => {
  const quest = world.questById.get(7793)!;
  const dataset = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]),
    repeatables: [], mobReputation: [], dungeons: [], children: new Map() };
  const character = { ...emptyCharacter(1, 1, 59), zone: 148, x: 43.52, y: 94.39, bagItems: { 4306: 59 },
    questLog: [{ questId: quest.id, title: quest.name }] };
  const preferences = { ...defaultPreferences(60), allowGroupQuests: true,
    excludedZones: world.zones.filter(z => z.id !== 148 && z.id !== 1519).map(z => z.id) };
  const guide = await planRoute(dataset, { character, preferences });
  const collect = guide.steps.find(s => s.questId === quest.id && s.kind === "collect");
  expect(collect?.detail ?? "").not.toMatch(/Caedakar|Aligar|Balizar/);
  const ready = await planRoute(dataset, { character: { ...character, bagItems: { 4306: 60 } }, preferences });
  expect(ready.steps.some(s => s.questId === quest.id && s.kind === "turnin")).toBe(true);
});

it.each([
  [5216, 11075, 176361], [5229, 11075, 176361], [5219, 11077, 177289], [5231, 11077, 177289],
  [5222, 11076, 176393], [5233, 11076, 176393], [5225, 11078, 176392], [5235, 11078, 176392],
  [5381, 11876, 176581], [7840, 14748, 179910],
])("retains the encounter for quest %i at its activation point", (id, npc, object) => {
  const quest = world.questById.get(id)!, objective = quest.objectives[0];
  expect(canLootNpc(world, npc, 60, "group", 60, 1)).toBe(false);
  expect(objective.itemAction).toBeTruthy();
  const places = eligibleItemLocations(world, objective, 60, "group", quest.level, 1, []);
  // The Hand of Iruxos Crystal has a Questie spawn but no public object entry.
  const anchor = object === 176581 ? { zone: 405, x: 54.95, y: 26.66 } : world.objects[object].locations[0];
  expect(places).toContainEqual(expect.objectContaining({ zone: anchor.zone, x: anchor.x, y: anchor.y, sourceId: npc }));
});

it("sends a group to the Darrowshire square to earn Joseph's forgiveness", async () => {
  const quest = world.questById.get(5721)!, ready = world.questById.get(4971)!;
  const dataset = { ...world, quests: [quest, ready], questById: new Map([[quest.id, quest], [ready.id, ready]]),
    repeatables: [], mobReputation: [], dungeons: [], children: new Map() };
  // Turning in A Matter of Time at Chromie brings the group to the event level.
  const character = { ...emptyCharacter(1, 1, 59), zone: 28, x: 49.4, y: 76.6, xp: world.meta.xpTable[59] - 1,
    bagItems: { 15209: 1, 12627: 1 }, questLog: [{ questId: quest.id, title: quest.name },
      { questId: ready.id, title: ready.name, readyForTurnIn: true }] };
  const guide = await planRoute(dataset, { character, preferences: { ...defaultPreferences(60), allowGroupQuests: true } });
  const steps = decodeGuide(encodeGuide(guide)).steps.filter(s => s.questId === quest.id);
  expect(steps[0]).toMatchObject({ kind: "use", zone: 139, x: 33.62, y: 78.46,
    title: expect.stringContaining("Relic Bundle"), detail: expect.stringContaining("speak with Joseph") });
  expect(steps.at(-1)).toMatchObject({ kind: "turnin", npcId: 10926 });
});

it.each([
  [93585, 255597, 1776, 26, 31.6],
  [94861, 258963, 256438, 46, 71],
  [94927, 259057, 259352, 67, 31],
  [94963, 259158, 625582, 41.9, 47.2],
  [94992, 259254, 258317, 55, 73],
])("keeps the escort pickup, destination and recipient distinct for %i", (id, actor, recipient, x, y) => {
  const quest = world.questById.get(id)!;
  expect(quest.start).toMatchObject({ id: actor, locations: [expect.anything()] });
  expect(quest.end?.id).toBe(recipient);
  expect(quest.objectives[0]).toMatchObject({ type: "trigger", locations: [{ x, y, source: "escort", zone: quest.zone, area: quest.zone }] });
  expect(quest.start?.locations[0]).not.toMatchObject({ x, y });
  expect(quest.orderedObjectives).toBe(true);
  expect(quest.unresolvedRequirements).toBeUndefined();
});

it("exports the ambush after the escort and waits for the two distinct log objectives", async () => {
  const quest = world.questById.get(94963)!;
  const dataset = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const level = 40, character = { ...emptyCharacter(1, 1, level), zone: quest.zone, x: quest.start!.x!, y: quest.start!.y!, questsDone: [94961] };
  const preferences = { ...defaultPreferences(level), targetLevel: level + 1 };
  const guide = await planRoute(dataset, { character, preferences });
  const steps = guide.steps.filter(s => s.questId === quest.id);
  expect(steps.map(s => s.kind)).toEqual(["accept", "explore", "kill", "turnin"]);
  expect(steps[1].time! - steps[0].time!).toBeGreaterThanOrEqual(5);
  expect(steps[1].travelMinutes).toBeUndefined();
  expect(steps[1].xp ?? 0).toBe(0);
  const exported = decodeGuide(encodeGuide(guide)).steps.filter(s => s.questId === quest.id);
  expect(exported[1].objectiveRefs?.[0]).toMatchObject({ index: 2, name: "Help Fuzzle escape Sunnyglade." });
  expect(exported[2]).toMatchObject({ npcId: 259158, objectiveRefs: [{ questId: 94963, index: 1, name: "Fuzzle" }] });
});

it("screens scripted combat without turning Sleebo's test into a kill", () => {
  const quest = world.questById.get(96067)!;
  const level = 36, request = { character: emptyCharacter(1, 1, level), preferences: defaultPreferences(level) };
  const index = new PlannerQuestIndex(world, request);
  expect(index.workObjectives(quest, 35, "solo")).toBeNull();
  expect(index.workObjectives(quest, 36, "solo")?.[0]).toMatchObject({ type: "trigger", target: null, eventCombatLevel: 38 });
});

it("offers Rokren's escort to an honored group while Checking Things Out is in the log", async () => {
  const quest = world.questById.get(93125)!;
  const dataset = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    dungeons: [], repeatables: [], mobReputation: [] };
  const cases = [
    { level: 43, honored: true, group: true, scouting: true, offered: true },
    { level: 43, honored: true, group: false, scouting: true, offered: false },
    { level: 46, honored: true, group: false, scouting: true, offered: true },
    { level: 43, honored: false, group: true, scouting: true, offered: false },
    { level: 43, honored: true, group: true, scouting: false, offered: false },
  ];
  for (const { level, honored, group, scouting, offered } of cases) {
    const character = { ...emptyCharacter(2, 1, level), source: "addon" as const, zone: quest.zone, x: quest.start!.x!, y: quest.start!.y!,
      reputations: [{ id: 92, name: "Gelkis Clan Centaur", value: honored ? 9000 : 8999,
        standing: honored ? 6 : 5, min: honored ? 9000 : 3000, max: honored ? 21000 : 9000 }],
      questLog: scouting ? [{ questId: 93122, title: "Checking Things Out" }] : [], questsDone: scouting ? [] : [93122] };
    const guide = await planRoute(dataset, { character, preferences: { ...defaultPreferences(level), targetLevel: level + 1, allowGroupQuests: group } });
    const steps = guide.steps.filter(s => s.questId === quest.id);
    expect(steps.map(s => s.kind)).toEqual(offered ? ["accept", "explore", "turnin"] : []);
    if (offered) {
      expect(steps[1].detail).toMatch(/three ambushes/i);
      expect(steps[1].objectiveRefs?.[0].index).toBe(2);
      expect(guide.steps.indexOf(steps[1])).toBe(guide.steps.indexOf(steps[0]) + 1);
    }
  }
});

it("requires live escort completion before honoring Rokren's ready turn-in", async () => {
  const quest = world.questById.get(93125)!;
  expect(quest.pickupWhileActive).toBe(93122);
  const dataset = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  for (const readyForTurnIn of [undefined, false, true]) {
    const character = parseProfile(JSON.stringify({ ...emptyCharacter(2, 1, 45), zone: quest.zone,
      reputations: [{ id: 92, name: "Gelkis Clan Centaur", value: 9000, standing: 6, min: 9000, max: 21000 }],
      questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn, objectives: [{ text: "Gelkis Clan Centaur: Honored", done: true }] }] }), dataset);
    expect(character.questLog[0].readyForTurnIn).toBe(readyForTurnIn);
    const guide = await planRoute(dataset, { character, preferences: { ...defaultPreferences(45), targetLevel: 46 } });
    expect(guide.steps.some(s => s.questId === quest.id && s.kind === "turnin")).toBe(readyForTurnIn === true);
  }
});
