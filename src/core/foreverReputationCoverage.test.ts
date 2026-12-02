import { fetchForeverFixture } from "../../tests/foreverFixture";
import { beforeAll, expect, it, vi } from "vitest";
import { hasClass, isClassQuest, loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { decodeGuide, encodeGuideText, guideToLua } from "./addon";
import { planRoute } from "./planner";
import { PlannerQuestIndex } from "./plannerIndex";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("awards the witnessed Gadgetzan hand-in to the towns once and checks the cartel's opening rank", async () => {
  const quest = world.questById.get(10)!;
  const scope = { ...world, quests: [quest], questById: new Map([[10, quest]]), children: new Map(),
    dungeons: [], repeatables: [], mobReputation: [] };
  for (const [race, cartel, expected] of [[6, 20990, 21040], [3, 21000, 21000]]) {
    const ids = [369, 21, 470, 577, 2827, 169];
    const route = await planRoute(scope, { character: { name: "Courier", source: "addon", race, class: 1,
      level: 60, xp: 0, zone: 440, x: quest.end!.x!, y: quest.end!.y!, professions: [], bagItems: { 8593: 1 },
      questsDone: quest.preAny, questLog: [{ questId: 10, title: quest.name, readyForTurnIn: true }],
      reputations: ids.map(id => id === 169
        ? { id, name: "Cartel", value: cartel, standing: cartel < 21000 ? 6 : 7, min: cartel < 21000 ? 9000 : 21000, max: cartel < 21000 ? 21000 : 42000 }
        : { id, name: "Town", value: 2950, standing: 4, min: 0, max: 3000 }) },
      preferences: { ...defaultPreferences(60), reputationGoals: ids.map(factionId => ({ factionId, target: "exalted" })) } });
    expect(route.steps.filter(s => s.kind === "turnin" && s.questId === 10)).toHaveLength(1);
    expect(route.summary.reputations.map(r => [r.factionId,r.earned])).toEqual(ids.map(id =>
      [id, id === 169 ? expected : id === 369 ? 3050 : 3000]));
  }
});

it("skips a new Gadgetzan pickup when the sole selected recipient has already reached its share limit", async () => {
  const quest = world.questById.get(10)!;
  const scope = { ...world, quests: [quest], questById: new Map([[10, quest]]), children: new Map(),
    dungeons: [], repeatables: [], mobReputation: [] };
  const route = await planRoute(scope, { character: { name: "Courier", source: "addon", race: 6, class: 1,
    level: 60, xp: 0, zone: 440, x: quest.start!.x!, y: quest.start!.y!, professions: [], bagItems: { 8593: 1 },
    questsDone: quest.preAny, questLog: [], reputations: [
      { id: 169, name: "Steamwheedle Cartel", value: 21000, standing: 7, min: 21000, max: 42000 }] },
    preferences: { ...defaultPreferences(60), reputationGoals: [{ factionId: 169, target: "exalted" }] } });
  expect(route.steps.some(s => s.questId === quest.id)).toBe(false);
  expect(route.summary.reputations[0].earned).toBe(21000);
});

it("retains conflicting or unconfirmed turn-ins and counts already resolved cartel rewards once", () => {
  for (const id of [894,901,1221,97534]) {
    const quest = world.questById.get(id)!;
    expect(quest.reputationRewards.find(r => r.faction === (id === 97534 ? 369 : 470))?.amount).toBe(id === 1221 ? 150 : 100);
    expect(quest.reputationRewards).toHaveLength(6);
  }
  expect(world.questById.get(97253)!.reputationRewards).toHaveLength(6);
  expect(world.questById.get(887)!.reputationRewards.find(r => r.faction === 470)?.amount).toBe(75);
  expect(world.questById.get(2766)!.reputationRewards).toContainEqual({faction:87, amount:-500});
});

it.each([
  [7796, 72, 1, 8], [7801, 69, 4, 11], [7806, 47, 3, 2], [7812, 54, 7, 9],
  [7819, 68, 5, 8], [7825, 81, 6, 1], [7832, 76, 2, 1], [7837, 530, 8, 7],
])("lets a capital reach Exalted with two runecloth donations for quest %i", async (id, faction, race, classId) => {
  const quest = world.questById.get(id)!;
  const record = world.repeatables.find(r => r.id === id);
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), children: new Map(),
    repeatables: record ? [record] : [], mobReputation: [] };
  const request = { character: { name: "Donor", source: "addon" as const, race, class: classId,
    level: 60, xp: 0, zone: quest.zone, questsDone: quest.preAny, questLog: [], professions: [],
    bagItems: { 14047: 40 }, reputations: [{ id: faction, name: "Capital", standing: 7, min: 21000, max: 42000, value: 41900 }] },
    preferences: { ...defaultPreferences(60), dungeons: [], mandatoryDungeons: [],
      reputationGoals: [{ factionId: faction, target: "exalted" as const }] } };
  const route = await planRoute(data, request, { background: true });
  expect(route.summary.reputations[0]).toMatchObject({ reached: true });
  const deliveries = route.steps.filter(s => s.kind === "reputation" && s.questId === id);
  expect(deliveries.map(s => s.deliveryCount)).toEqual([2]);
  expect(decodeGuide(encodeGuideText(route)).steps.find(s => s.id === deliveries[0].id)?.deliveryCount).toBe(2);
  expect(guideToLua([route], route.id)).toContain("deliveryCount=2,");
  if (id === 7796) {
    const short = await planRoute(data, { ...request, character: { ...request.character, bagItems: { 14047: 7 } } }, { background: true });
    const collection = short.steps.find(s => s.shoppingItem?.id === 14047);
    expect(collection).toMatchObject({ kind: "collect", shoppingItem: { bagTarget: 40, quantity: 33 } });
    expect(data.items[14047].sources.some(source => source.locations?.some(p =>
      p.zone === collection!.zone && p.x === collection!.x && p.y === collection!.y))).toBe(true);
    expect(short.summary.reputations[0].reached).toBe(true);
    // Two partially filled stacks already occupy two ordinary slots.
    const split = await planRoute(data, { ...request, character: { ...request.character,
      bagItems: { 14047: 7 }, bagFreeSlots: 0, bagSplitStacks: { 14047: 2 } } }, { background: true });
    expect(split.steps.flatMap(s => s.shoppingItem?.id === 14047 ? [s.shoppingItem.quantity] : [])).toEqual([33]);
    expect(split.summary.reputations[0].reached).toBe(true);
  }
  for (const change of [{ race: [1, 3, 4, 7].includes(race) ? 6 : 1, class: 1 }, { questsDone: [] }]) {
    const unavailable = await planRoute(data, { ...request, character: { ...request.character, ...change } }, { background: true });
    expect(unavailable.summary.reputations.some(r => r.reached)).toBe(false);
    expect(unavailable.steps.some(s => s.title.includes("Additional Runecloth"))).toBe(false);
  }
});

it("recognizes the other Morrowgrain and Scourgestone turn-ins and requires their materials", () => {
  for (const [id, amount, reward] of [[3792, 5, 25], [3803, 10, 50], [5406, 1, 25], [5407, 10, 25],
    [5408, 20, 25], [5508, 1, 25], [5509, 10, 25], [5510, 20, 25]]) {
    const record = world.repeatables.find(r => r.id === id);
    expect(record, String(id)).toMatchObject({ schedule: "repeatable", readyOnly: true,
      requiredItems: [{ amount }], rewards: [{ amount: reward }] });
    expect(record!.preAny).toEqual(world.questById.get(id)!.preAny);
  }
});

it.each([[7796, 72, 3], [7825, 81, 6]])("uses the space freed by a mageweave donation for later cloth trips (%i)", async (id, faction, race) => {
  const repeat = world.questById.get(id)!;
  const first = world.questById.get(repeat.preAny[0])!;
  const mageweave = first.preAll.map(prerequisite => world.questById.get(prerequisite)!)
    .find(quest => quest.objectives.some(o => o.target === 4338))!;
  const quests = [mageweave, first, repeat];
  const ids = new Set(quests.map(q => q.id));
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(),
    repeatables: world.repeatables.filter(r => ids.has(r.id)), mobReputation: [], dungeons: [] };
  const guide = await planRoute(data, { character: { name: "Donor", source: "addon", race, class: 1,
    level: 60, xp: 0, zone: mageweave.end!.zone!, x: mageweave.end!.x!, y: mageweave.end!.y!,
    questsDone: first.preAll.filter(q => q !== mageweave.id), questLog: [], professions: [],
    bagItems: { 4338: 60 }, bagFreeSlots: 0,
    reputations: [{ id: faction, name: "City", value: 41600, standing: 7, min: 21000, max: 42000 }] },
    preferences: { ...defaultPreferences(60), reputationGoals: [{ factionId: faction, target: "exalted" }] } });
  expect(guide.summary.reputations[0]).toMatchObject({ reached: true, earned: 42000 });
  expect(guide.steps.filter(s => s.questId === id && s.shoppingItem?.id === 14047)
    .map(s => s.shoppingItem!.bagTarget)).toEqual([40]);
});

it("recognizes journal class quests for the class option and preserves shared Ravenholdt deliveries", () => {
  for (const [id, classId] of [[28, 11], [29, 11], [1442, 2], [3085, 5], [1858, 4], [3082, 3],
    [1498, 1], [63, 7], [1470, 9], [1860, 8]]) {
    const quest = world.questById.get(id)!;
    expect(hasClass(quest, classId)).toBe(true);
    expect(isClassQuest(quest), quest.name).toBe(true);
  }
  expect(isClassQuest(world.questById.get(8249)!)).toBe(false);
  const trials = [28, 29].map(id => world.questById.get(id)!);
  const data = { ...world, quests: trials };
  for (const [race, correct, other] of [[4, 29, 28], [6, 28, 29]]) {
    const character = { name: "Druid", source: "addon" as const, race, class: 11, level: 16,
      xp: 0, questsDone: [], questLog: [], professions: [] };
    for (const includeClassQuests of [false, true]) {
      const index = new PlannerQuestIndex(data, { character, preferences: { ...defaultPreferences(60), includeClassQuests } });
      expect(index.eligibleQuestIds.has(correct)).toBe(includeClassQuests);
      expect(index.eligibleQuestIds.has(other)).toBe(false);
    }
  }
});

it.each([
  [8195, 270, 33, 25], [8238, 270, 33, 25], [8239, 270, 33, 25], [8466, 576, 361, 50],
  [8467, 576, 361, 50], [8469, 576, 618, 50], [7737, 59, 51, 25],
])("credits complete carried sets for previously completed quest %i", async (id, faction, zone, gain) => {
  const quest = world.questById.get(id)!;
  const points = id === 7737 ? 8950 : 42000 - gain * 2;
  const records = world.repeatables.filter(r => r.id === id);
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), children: new Map(), repeatables: records, mobReputation: [] };
  const stock = Object.fromEntries(quest.objectives.map(o => [o.target!, o.amount * 3]));
  const request = { character: { name: "Courier", source: "addon" as const, race: 3, class: 3, level: 60,
    xp: 0, zone, questsDone: [...quest.preAny, id], questLog: [], professions: [], bagItems: stock,
    reputations: [{ id: faction, name: "Faction", standing: 7, min: 0, max: 42000, value: points }] },
    preferences: { ...defaultPreferences(60), dungeons: [], mandatoryDungeons: [],
      reputationGoals: [{ factionId: faction, target: "exalted" as const }] } };
  const route = await planRoute(data, request, { background: true });
  expect(route.summary.reputations[0].earned).toBe(points + gain * 2);
  const partial = { ...stock, [quest.objectives[0].target!]: quest.objectives[0].amount - 1 };
  for (const [bagItems, excludedZones] of [[partial, []], [stock, [zone]]] as const) {
    const blocked = await planRoute(data, { character: { ...request.character, bagItems },
      preferences: { ...request.preferences, excludedZones: [...excludedZones] } }, { background: true });
    expect(blocked.summary.reputations[0].earned).toBe(points);
  }
});

it("routes pre-instance work outdoors and requires Blackrock Depths for the Core Fragment", () => {
  const outdoors = [[167, 40], [168, 40], [959, 17], [2922, 1], [2843, 33], [7068, 405], [7070, 405],
    [6563, 331], [6626, 17], [6521, 17], [704, 3], [709, 3], [721, 3], [722, 3], [1360, 3], [2342, 3],
    [2199, 1537], [2361, 1537], [3375, 1537], [4122, 46]];
  for (const [id, zone] of outdoors) {
    const quest = world.questById.get(id)!;
    expect(quest.zone, quest.name).toBe(zone);
    expect(world.dungeons.some(d => d.quests.includes(id)), quest.name).toBe(false);
  }
  expect(world.questById.get(2843)!.objectives[0]).toMatchObject({ type: "talk", instruction: expect.stringMatching(/wait for Scooty/i) });
  expect(world.dungeonById.get(1584)?.quests).toContain(7848);
  expect(world.dungeonById.get(2717)?.quests).not.toContain(7848);
});

it.each([
  [2747, 8643, 81], [2748, 8644, 530], [2749, 8645, 81], [2750, 8646, 81],
])("redeems a previously appraised egg for the character's own capital on quest %i", async (id, item, horde) => {
  const quest = world.questById.get(id)!;
  const record = world.repeatables.find(r => r.id === id);
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), children: new Map(),
    repeatables: record ? [record] : [], mobReputation: [], dungeons: [] };
  for (const [race, faction, opposing] of [[6, horde, 69], [3, 69, horde]]) {
    const request = { character: { name: "Appraiser", source: "addon" as const, race, class: 1, level: 60, xp: 0,
      zone: 440, x: 52.36, y: 26.91, questsDone: [2741, id], questLog: [], professions: [], bagItems: { [item]: 1 },
      reputations: [{ id: faction, name: "Home", standing: 6, min: 9000, max: 21000, value: 12000 },
        { id: opposing, name: "Opposing", standing: 1, min: -42000, max: -6000, value: -42000 }] },
      preferences: { ...defaultPreferences(60), reputationGoals: [{ factionId: faction, target: "revered" as const }] } };
    const route = await planRoute(data, request, { background: true });
    expect(route.summary.reputations[0].earned).toBe(12010);
    expect(route.steps.filter(s => s.questId === id)).toEqual([expect.objectContaining({
      kind: "reputation", npcId: 7763, deliveryCount: 1, zone: 440,
    })]);
    expect(quest.reputationRewards.find(r => r.faction === opposing)?.races).toBe(
      world.factions.find(f => f.id === opposing)!.races);
    const missing: Partial<CharacterProfile>[] = [{ bagItems: {} }, { bagItems: { 8564: 1 } }, { questsDone: [] }];
    for (const changes of missing) {
      const blocked = await planRoute(data, { ...request, character: { ...request.character, ...changes } });
      expect(blocked.summary.reputations[0].earned).toBe(12000);
    }
  }
});

it("uses confirmed Ordinary Egg spillover for Horde goals and respects the umbrella standing cap", async () => {
  const quest = world.questById.get(2749)!;
  const record = world.repeatables.find(r => r.id === quest.id)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
    repeatables: [record], mobReputation: [], dungeons: [] };
  for (const [faction, value, expected] of [[68, 11970, 11972], [67, 20999, 21001], [67, 21000, 21000]]) {
    const route = await planRoute(data, { character: { name: "Courier", source: "addon", race: 6, class: 1,
      level: 60, xp: 0, zone: 440, x: 52.36, y: 26.91, questsDone: [2741, 2749], questLog: [], professions: [],
      bagItems: { 8645: 1 }, reputations: [{ id: faction, name: "Faction", standing: value === 21000 ? 7 : 6,
        min: value === 21000 ? 21000 : 9000, max: value === 21000 ? 42000 : 21000, value }] },
      preferences: { ...defaultPreferences(60), reputationGoals: [{ factionId: faction, target: "exalted" }] } });
    expect(route.summary.reputations[0].earned).toBe(expected);
    expect(route.steps.filter(s => s.questId === 2749)).toHaveLength(value === expected ? 0 : 1);
  }
});

it("redeems the Ordinary Egg in a full Forever route before leaving Gadgetzan", async () => {
  const quest = world.questById.get(2749)!;
  const character = { name: "Courier", source: "addon" as const, race: 6, class: 1, level: 60, xp: 0,
    zone: 440, x: quest.end!.x!, y: quest.end!.y!, moneyCopper: 0, questsDone: world.quests.map(q => q.id),
    questLog: [], professions: [], bagItems: { 8645: 1 },
    reputations: [{ id: 68, name: "Undercity", standing: 6, min: 9000, max: 21000, value: 20998 }] };
  const preferences = { ...defaultPreferences(60), reputationGoals: [{ factionId: 68, target: "revered" as const }],
    excludedZones: world.zones.filter(z => z.id !== 440).map(z => z.id) };
  const route = await planRoute(world, { character, preferences }, { background: true });
  expect(route.steps.find(s => s.questId === 2749)).toMatchObject({ npcId: 7763, kind: "reputation", deliveryCount: 1 });
  expect(route.summary.reputations[0]).toMatchObject({ factionId: 68, reached: true, earned: 21000 });
  const withoutEgg = await planRoute(world, { character: { ...character, bagItems: {} }, preferences }, { background: true });
  expect(withoutEgg.summary.reputations[0]).toMatchObject({ reached: false, earned: 20998 });
});
