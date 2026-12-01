import { describe, expect, it } from "vitest";
import { betterRoute, createRoutePlanner, RouteSearch, planRoute, optimizeRoute, scoreRoute } from "./planner";
import { optimizeRouteParallel } from "./parallel";
import { decodeForPrint, decodeGuide, encodeForPrint, encodeGuide, encodeGuideText, guideFromFile, guideToFile, guideToLua, parseProfile } from "./addon";
import { applyProfile, createProgress, filterExclusiveGoals } from "./guide";
import { questXpFactor, defaultDungeons, factionAvailable, zoneDistance } from "./data";
import { applyCommonQuestOverrides, QUEST_OVERRIDES } from "./foreverData";
import type { CharacterProfile, Dataset, DatasetMeta, Dungeon, EntityRef, FactionInfo, FlightLink, FlightPoint, Guide, PlanPreferences, Quest, Zone } from "./types";

const npc = (id: number, zone: number, x: number, y: number, name: string): EntityRef => ({
  type: "npc",
  id,
  name,
  zone,
  x,
  y,
  locations: [{ zone, x, y }],
});

function quest(partial: Partial<Quest> & Pick<Quest, "id" | "name" | "level" | "zone">): Quest {
  return {
    minLevel: 1,
    maxLevel: null,
    races: 0,
    classes: 0,
    area: partial.zone,
    xp: 100,
    flags: 0,
    objectives: [],
    start: npc(partial.zone * 10 + partial.id, partial.zone, 50, 50, "Giver"),
    end: npc(partial.zone * 10 + partial.id, partial.zone, 50, 50, "Giver"),
    preAll: [],
    preAny: [],
    exclusive: [],
    inGroup: [],
    breadcrumb: [],
    classReqs: [],
    requiredSkill: null,
    requiredSkillValue: null,
    requiredSpell: null,
    timeLimit: null,
    rewardSpell: null,
    rewardMoney: 0,
    rewardItems: [],
    sourceItem: null,
    objectivesText: null,
    reputationRewards: [],
    ...partial,
  };
}

function dataset(): Dataset {
  const zone = (id: number, name: string): Zone => ({
    id,
    name,
    internal: name.replace(/\s+/g, ""),
    continent: 0,
    parent: 0,
    levelMin: 1,
    levelMax: 10,
    quests: 2,
    centerX: 50,
    centerY: 50,
    map: {
      file: `${id}.webp`,
      width: 1002,
      height: 668,
      bounds: { map: 0, minX: -1000, maxX: 1000, minY: -1000, maxY: 1000 },
      parent: 1415,
      id: 1000 + id,
    },
  });
  const zones = [zone(12, "Elwynn Forest"), zone(13, "Westfall")];
  const q1 = quest({
    id: 1,
    name: "Wolves",
    level: 1,
    zone: 12,
    xp: 600,
    objectives: [{ i: 1, type: "creature", target: 2, name: "Wolf", amount: 3, text: null, locations: [{ zone: 12, x: 52, y: 52 }] }],
  });
  const q2 = quest({ id: 2, name: "Follow Up", level: 2, zone: 12, xp: 600, preAll: [1] });
  const q3 = quest({ id: 3, name: "Far Away", level: 3, zone: 13, xp: 900 });
  const meta: DatasetMeta = {
    edition: "forever",
    editionName: "WoW Forever",
    builtAt: "2026-01-01T00:00:00Z",
    dataVersion: "test",
    source: "test",
    xpTable: [0, 200, 400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000],
    races: [{ id: 1, name: "Human", faction: "Alliance", startZone: 12, classes: [1] }],
    classes: [{ id: 1, name: "Warrior", color: "#c79c6e" }],
    professions: [],
    startZones: { "1": 12 },
    classRequirements: [],
    continents: [],
    worldMap: null,
    counts: { quests: 3, zones: 2, dungeons: 0, npcs: 3, objects: 0 },
  };
  const quests = [q1, q2, q3];
  return {
    meta,
    zones,
    quests,
    dungeons: [],
    factions: [{ id: 72, name: "Stormwind", races: 0xff, exclusiveWith: [] }],
    repeatables: [],
    mobReputation: [],
    npcs: {},
    objects: {},
    items: {},
    maps: [],
    flightPoints: [],
    flightLinks: [],
    zoneById: new Map(zones.map((z) => [z.id, z])),
    questById: new Map(quests.map((q) => [q.id, q])),
    dungeonById: new Map(),
    factionById: new Map([[72, { id: 72, name: "Stormwind", races: 0xff, exclusiveWith: [] }]]),
    flightById: new Map(),
    flightByZone: new Map(),
    flightEdges: new Map(),
    flightTransports: new Map(),
    inns: [],
    innByZone: new Map(),
    children: new Map([[1, [2]]]),
  };
}

describe("reputation source eligibility", () => {
  it("preserves an expiring kill award before leveling when a late grind cannot reach the selected standing", async () => {
    const data = dataset();
    const letter = quest({ id: 9981, name: "A letter for the quartermaster", level: 1, zone: 12,
      xp: 200, reputationRewards: [{ faction: 72, amount: 6000 }] });
    data.quests = [letter];
    data.questById = new Map([[letter.id, letter]]);
    const mob = { creatureId: 9982, name: "Border raider", minLevel: 1, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction: 72, amount: 5, maxRank: 3 }] };
    data.mobReputation = [mob];
    const request = {
      character: { ...character, zone: 12, reputations: [{ id: 72, name: "Stormwind", value: 2995, standing: 4, min: 0, max: 3000 }] },
      preferences: { ...preferences, targetLevel: 2, reputationGoals: [{ factionId: 72, target: "honored" as const }] },
    };
    const reportedTimes: number[] = [];
    const guide = await planRoute(data, request, { onProgress: progress => {
      if (progress.phase === "finish" || progress.phase === "done") reportedTimes.push(progress.minutes);
    } });
    expect(reportedTimes).toEqual([guide.summary.estimatedMinutes, guide.summary.estimatedMinutes]);
    const turnin = guide.steps.findIndex(s => s.kind === "turnin" && s.questId === letter.id);
    const grind = guide.steps.findIndex(s => s.kind === "reputation" && s.npcId === mob.creatureId);
    expect(grind).toBeGreaterThanOrEqual(0);
    expect(grind).toBeLessThan(turnin);
    expect(guide.summary.reachedLevel).toBe(2);
    expect(guide.summary.reputations[0]).toMatchObject({ reached: true, earned: 9000 });

    data.mobReputation.push({ ...mob, creatureId: 9983, minLevel: 2, name: "Hill raider",
      awards: [{ faction: 72, amount: 5, maxRank: 7 }] });
    const late = await planRoute(data, request);
    const lateTurnin = late.steps.findIndex(s => s.questId === letter.id && s.kind === "turnin");
    expect(late.steps.findIndex(s => s.kind === "reputation" && s.npcId === 9983)).toBeGreaterThan(lateTurnin);
    expect(late.steps.some(s => s.npcId === mob.creatureId)).toBe(false);
    expect(late.summary.reputations[0]).toMatchObject({ reached: true, earned: 9000 });
  });

  it("keeps the leveling quest when a post-level farm can protect the other faction's reward", async () => {
    const data = dataset();
    const first = quest({ id: 9984, name: "Last dispatch", level: 1, maxLevel: 1, zone: 12, xp: 200,
      reputationRewards: [{ faction: 72, amount: 5 }, { faction: 21, amount: 25 }] });
    const last = quest({ id: 9985, name: "Quartermaster's reward", level: 2, minLevel: 2, zone: 12,
      reputationRewards: [{ faction: 21, amount: 6000 }] });
    data.quests = [first, last];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.mobReputation = [72, 21].map(faction => ({ creatureId: 11000 + faction, name: "Raider " + faction, minLevel: 1,
      outdoor: true, locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction, amount: 5, maxRank: 3 }] }));
    const guide = await planRoute(data, {
      character: { ...character, zone: 12, xp: 195, reputations: [72, 21].map(id =>
        ({ id, name: "Faction " + id, standing: 4, value: id === 72 ? 2995 : 2970, min: 0, max: 3000 })) },
      preferences: { ...preferences, targetLevel: 2, reputationGoals: [72, 21].map(factionId => ({ factionId, target: "honored" })) },
    });
    const levelingTurnIn = guide.steps.findIndex(s => s.questId === first.id && s.kind === "turnin");
    expect(levelingTurnIn).toBeGreaterThanOrEqual(0);
    expect(guide.steps.findIndex(s => s.npcId === 11021)).toBeGreaterThan(levelingTurnIn);
    expect(guide.summary.reputations.find(r => r.factionId === 21)?.reached).toBe(true);
  });

  function repeatable(data: Dataset, id: number, extra: Partial<Dataset["repeatables"][number]>) {
    const source = quest({ id, name: `Delivery ${id}`, level: 60, zone: 12, xp: 0 });
    data.quests.push(source);
    data.questById.set(id, source);
    data.repeatables.push({
      id, name: source.name, minLevel: 1, schedule: "repeatable", maxTurnInsPerReset: 8,
      requiredItems: [], rewards: [{ faction: 72, amount: 499 }], start: source.start, end: source.end, ...extra,
    });
    return source;
  }

  function atCap(data: Dataset, points: number, profile: Partial<CharacterProfile> = {}, prefs: Partial<PlanPreferences> = {}, reputationSeed?: number) {
    return planRoute(data, {
      character: { ...character, level: 60, zone: 12, questsDone: [1, 2, 3],
        reputations: [{ id: 72, name: "Stormwind", standing: 4, value: points, min: 0, max: 3000 }], ...profile },
      preferences: { ...preferences, targetLevel: 60, reputationGoals: [{ factionId: 72, target: "honored" }], ...prefs },
    }, { reputationSeed });
  }

  it("recovers enabled dungeon rewards after the level target, including outdoor turn-ins and follow-up waves", async () => {
    const data = dataset();
    const id = 951;
    const make = (qid: number, reward: number, fields: Partial<Quest> = {}) =>
      quest({ id: qid, name: `Reward ${qid}`, level: 60, minLevel: 60, zone: 12, area: id,
        reputationRewards: [{ faction: 72, amount: reward }], ...fields });
    const objective = { i: 1, type: "creature", target: 101, name: "Boss", amount: 1,
      text: null, locations: [{ zone: 12, area: id, x: 50, y: 50 }] };
    const prerequisite = quest({ id: 958, name: "Get the key", level: 60, zone: 12 });
    const deadEnd = quest({ id: 959, name: "Unusable key", level: 60, zone: 12 });
    const quests = [make(952, 150), make(953, 200, { objectives: [objective], preAll: [958] }),
      make(954, 275, { sourceItem: 986 }), make(955, 500, { objectives: [objective], minRepGate: [72, 3000] }),
      make(956, 50, { preAll: [953] }), make(957, 1000, { objectives: [objective], reputationRewards: [
        { faction: 72, amount: 1000 }, { faction: 21, amount: -100 },
      ] }), make(960, 600, { objectives: [objective], end: null, preAll: [959] })];
    data.quests.push(...quests, prerequisite, deadEnd);
    data.questById.set(prerequisite.id, prerequisite);
    data.questById.set(deadEnd.id, deadEnd);
    for (const q of quests) data.questById.set(q.id, q);
    const dungeon: Dungeon = { id, name: "Raid", levelMin: 60, levelMax: 60, areas: [id], quests: quests.map(q => q.id),
      entrance: { zone: 13, x: 50, y: 50 }, map: null };
    data.dungeons.push(dungeon);
    data.dungeonById.set(id, dungeon);
    const settings: Partial<PlanPreferences> = { dungeons: [id], reputationGoals: [
      { factionId: 72, target: "exalted" }, { factionId: 21, target: "neutral" },
    ] };
    const enabled = await atCap(data, 0, {}, settings);
    expect(enabled.summary.reputations.map(r => r.earned)).toEqual([675, 0]);
    expect(enabled.steps.filter(s => s.kind === "dungeon").map(s => s.dungeonId)).toEqual([id]);
    expect(enabled.steps.find(s => s.kind === "dungeon")?.questRewards?.map(q => q.id).sort()).toEqual([953, 954]);
    expect(enabled.steps.some(s => s.kind === "turnin" && s.questId === prerequisite.id)).toBe(true);
    expect(enabled.steps.some(s => s.questId === deadEnd.id)).toBe(false);
    expect(enabled.steps.findIndex(s => s.questId === 956)).toBeGreaterThan(enabled.steps.findIndex(s => s.kind === "dungeon"));
    expect((await atCap(data, 0, {}, { ...settings, dungeons: [] })).summary.reputations[0].earned).toBe(0);
    const excluded = await atCap(data, 0, {}, { ...settings, excludedZones: [13] });
    expect(excluded.steps.some(s => s.dungeonId === id)).toBe(false);
    expect(excluded.steps.some(s => s.questId === prerequisite.id)).toBe(false);
    expect(excluded.summary.reputations[0].earned).toBe(150);
  });

  it("uses a later eligible farm after a quest closes a better farm's rank window in every variation", async () => {
    const data = dataset();
    const reward = quest({ id: 901, name: "Final Delivery", level: 60, zone: 12,
      reputationRewards: [{ faction: 72, amount: 6000 }] });
    data.quests.push(reward);
    data.questById.set(reward.id, reward);
    const pirate = { creatureId: 903, name: "Coastal Pirate", minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 45, y: 45 }], awards: [{ faction: 72, amount: 5, maxRank: 3 }] };
    data.mobReputation.push(pirate, { ...pirate, creatureId: 904, name: "Uncapped Pirate",
      awards: [{ faction: 72, amount: 1000, maxRank: 7 }] });
    for (const seed of [undefined, 0, 7]) {
      const guide = await atCap(data, 2995, {}, {}, seed);
      expect(guide.steps.filter(s => s.title.startsWith("Grind")).map(s => s.npcId)).toEqual([904]);
      expect(guide.summary.reputations[0]).toMatchObject({ earned: 9995, reached: true });
    }
    data.mobReputation.pop();
    const early = await atCap(data, 2995, {}, {}, 0);
    expect(early.summary.reputations[0]).toMatchObject({ earned: 9000, reached: true });
    const farm = early.steps.findIndex(s => s.npcId === 903);
    expect(farm).toBeGreaterThanOrEqual(0);
    expect(farm).toBeLessThan(early.steps.findIndex(s => s.kind === "turnin"));
    expect(early.steps[farm].detail).toMatch(/before|later/i);
    reward.reputationRewards[0].amount = 6005;
    const questsAlone = await atCap(data, 2995, {}, {}, 0);
    expect(questsAlone.steps.some(s => s.title.startsWith("Grind"))).toBe(false);
  });

  it("retries a dungeon with the viable exclusive sibling and drops prerequisites belonging only to an expired quest", async () => {
    const data = dataset();
    const dungeon: Dungeon = { id: 943, name: "Raid", levelMin: 60, levelMax: 60, areas: [943], quests: [944, 945, 946],
      entrance: { zone: 12, x: 50, y: 50 }, map: null };
    data.dungeons.push(dungeon);
    data.dungeonById.set(dungeon.id, dungeon);
    for (const [id, extras] of [
      [944, { timeLimit: 1, preAll: [941], exclusive: [945] }],
      [945, { preAll: [942], exclusive: [944] }], [946, {}],
    ] as const) {
      const q = quest({ id, name: `Reward ${id}`, zone: 12, area: 943, level: 60, sourceItem: id, reputationRewards: [{ faction: 72, amount: 100 }],
        ...extras, preAll: "preAll" in extras ? [...extras.preAll] : [], exclusive: "exclusive" in extras ? [...extras.exclusive] : [] });
      data.quests.push(q);
      data.questById.set(id, q);
    }
    for (const id of [941, 942]) {
      const q = quest({ id, name: `Key ${id}`, zone: 12, level: 60 });
      data.quests.push(q);
      data.questById.set(id, q);
    }
    const guide = await atCap(data, 0, {}, { dungeons: [dungeon.id] });
    expect(guide.summary.reputations[0].earned).toBe(200);
    expect(guide.steps.find(s => s.kind === "dungeon")?.questRewards?.map(q => q.id)).toEqual([945, 946]);
    expect(guide.steps.some(s => s.questId === 941)).toBe(false);
    expect(guide.steps.some(s => s.questId === 942 && s.kind === "turnin")).toBe(true);
  });

  it("exhausts other factions' available quests and deliveries before farming to unlock their remaining reward", async () => {
    const data = dataset();
    repeatable(data, 907, { schedule: "once", rewards: [{ faction: 21, amount: 25 }] });
    for (const [id, gate] of [[908, false], [909, true]] as const) {
      const q = quest({ id, name: `Quest ${id}`, level: 60, zone: 12, reputationRewards: [{ faction: 21, amount: 25 }],
        minRepGate: gate ? [72, 9000] : undefined });
      data.quests.push(q);
      data.questById.set(id, q);
    }
    data.mobReputation.push({ creatureId: 910, name: "Pirate", minLevel: 60, outdoor: true, locations: [{ zone: 12, x: 50, y: 50 }],
      awards: [{ faction: 72, amount: 100, maxRank: 7 }] });
    const prefs: Partial<PlanPreferences> = { reputationGoals: [{ factionId: 72, target: "honored" }, { factionId: 21, target: "honored" }] };
    for (const seed of [undefined, 0, 7]) {
      const guide = await atCap(data, 8900, {}, prefs, seed);
      const grind = guide.steps.findIndex(s => s.title.startsWith("Grind"));
      expect(guide.steps.slice(0, grind).some(s => s.kind === "turnin" && s.questId === 908)).toBe(true);
      expect(guide.steps.slice(0, grind).some(s => s.title === "Turn in Delivery 907")).toBe(true);
      expect(guide.summary.reputations.map(r => r.earned)).toEqual([9000, 75]);
      expect(guide.steps.slice(grind + 1).some(s => s.kind === "turnin" && s.questId === 909)).toBe(true);
    }
  });

  it.each(["quest", "delivery"])("preserves two independent rank windows before one shared %s reward", async kind => {
    const data = dataset();
    const rewards = [{ faction: 72, amount: 6000 }, { faction: 21, amount: 6000 }];
    if (kind === "delivery") repeatable(data, 924, { schedule: "once", rewards });
    else {
      const q = quest({ id: 924, name: "Two Factions", level: 60, zone: 12, reputationRewards: rewards });
      data.quests.push(q);
      data.questById.set(q.id, q);
    }
    for (const faction of [72, 21]) data.mobReputation.push({ creatureId: faction, name: `Bandit ${faction}`, minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction, amount: 5, maxRank: 3 }] });
    const guide = await atCap(data, 0, { reputations: [72, 21].map(id => ({
      id, name: `Faction ${id}`, standing: 4, value: 2995, min: 0, max: 3000,
    })) }, { reputationGoals: [{ factionId: 72, target: "honored" }, { factionId: 21, target: "honored" }] });
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([9000, 9000]);
    expect(guide.steps.filter(s => s.title.startsWith("Grind")).map(s => s.npcId)).toEqual([72, 21]);
  });

  it("moves the entire payable farm before a small quest reward to keep the points above the later cap", async () => {
    const data = dataset();
    const q = quest({ id: 927, name: "Local Favor", level: 60, zone: 12, reputationRewards: [{ faction: 72, amount: 25 }] });
    data.quests.push(q);
    data.questById.set(q.id, q);
    data.mobReputation.push({ creatureId: 928, name: "Bandit", minLevel: 60, outdoor: true, locations: [{ zone: 12, x: 50, y: 50 }],
      awards: [{ faction: 72, amount: 5, maxRank: 3 }] });
    const guide = await atCap(data, 2900);
    expect(guide.summary.reputations[0].earned).toBe(3025);
    expect(guide.steps.filter(s => s.title.startsWith("Grind")).map(s => s.title)).toEqual(["Grind 20 Bandit"]);
  });

  it("forecasts the standing cutoff from a required quest kill before losing a different creature's spillover", async () => {
    const data = dataset();
    const locations = [{ zone: 12, x: 50, y: 50 }];
    const guard = { creatureId: 930, name: "Guard", minLevel: 60, outdoor: true, locations,
      awards: [{ faction: 72, amount: 5, maxRank: 3 }] };
    data.mobReputation.push(guard, { ...guard, creatureId: 931, name: "Pirate",
      awards: [{ faction: 72, amount: 5, maxRank: 3, spillover: [{ faction: 21, rate: 1, maxRank: 7 }] }] });
    const q = quest({ id: 929, name: "Bandit Orders", level: 60, zone: 12, reputationRewards: [{ faction: 21, amount: 8995 }],
      objectives: [{ i: 1, type: "creature", target: guard.creatureId, name: guard.name, text: null, amount: 1, locations }] });
    data.quests.push(q);
    data.questById.set(q.id, q);
    const guide = await atCap(data, 2995, {}, { reputationGoals: [{ factionId: 21, target: "honored" }] });
    expect(guide.summary.reputations[0].earned).toBe(9000);
    const farm = guide.steps.findIndex(s => s.title === "Grind 1 Pirate");
    expect(farm).toBeGreaterThanOrEqual(0);
    expect(farm).toBeLessThan(guide.steps.findIndex(s => s.kind === "kill" && s.questId === q.id));
    expect(guide.steps.filter(s => s.kind === "kill" && s.questId === q.id)).toHaveLength(1);
  });

  it.each(["quest", "delivery"])("farms only to a prerequisite standing when a late farm unlocks a necessary %s", async kind => {
    const data = dataset();
    const rewards = [{ faction: 72, amount: 9000 }];
    if (kind === "delivery") repeatable(data, 923, { schedule: "once", rewards, minRepGate: [21, 3000] });
    else {
      const q = quest({ id: 923, name: "Faction introductions", level: 60, zone: 12, reputationRewards: rewards, minRepGate: [21, 3000] });
      data.quests.push(q);
      data.questById.set(q.id, q);
    }
    const pirate = { creatureId: 925, name: "Pirate", outdoor: true, minLevel: 60, locations: [{ zone: 12, x: 50, y: 50 }],
      awards: [{ faction: 21, amount: 5, maxRank: 7 }] };
    data.mobReputation.push(pirate);
    const run = () => atCap(data, 0, { reputations: [{ id: 21, name: "Booty Bay", standing: 4, value: 2995, min: 0, max: 3000 }] },
      { reputationGoals: [{ factionId: 72, target: "honored" }, { factionId: 21, target: "honored" }] });
    const guide = await run();
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([9000, 9000]);
    const award = guide.steps.findIndex(s => s.kind === "turnin" || s.title === "Turn in Delivery 923");
    expect(guide.steps.slice(0, award).filter(s => s.title.startsWith("Grind")).map(s => s.title)).toEqual(["Grind 1 Pirate"]);
    expect(guide.steps.slice(award + 1).some(s => s.npcId === 925)).toBe(true);
    data.mobReputation.push({ ...pirate, creatureId: 926, name: "Guard", awards: [{ faction: 72, amount: 9000, maxRank: 7 }] });
    const late = await run();
    expect(late.summary.reputations.every(r => r.reached)).toBe(true);
    expect(late.steps.some(s => s.questId === 923 || s.title === "Turn in Delivery 923")).toBe(false);
  });

  it("uses level-appropriate late farms after a sub-60 target and avoids a farm that damages another selected goal", async () => {
    const data = dataset();
    const location = [{ zone: 12, x: 50, y: 50 }];
    const mob = { creatureId: 915, name: "Local Bandit", outdoor: true, minLevel: 2, locations: location,
      awards: [{ faction: 72, amount: 5, maxRank: 7 }] };
    data.mobReputation.push({ ...mob, creatureId: 916, name: "High Level Bandit", minLevel: 60,
      awards: [{ faction: 72, amount: 1000, maxRank: 7 }] },
      { ...mob, creatureId: 917, name: "Allied Bandit", awards: [{ faction: 72, amount: 50, maxRank: 7 }, { faction: 21, amount: -10, maxRank: 7 }] }, mob);
    const prefs: Partial<PlanPreferences> = {targetLevel: 2, reputationGoals: [{ factionId: 72, target: "friendly" }, { factionId: 21, target: "neutral" }] };
    const guide = await atCap(data, 2990, { level: 1, questsDone: [] }, prefs);
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([3000, 0]);
    expect(guide.steps.filter(s => s.title.startsWith("Grind")).map(s => [s.npcId, s.level])).toEqual([[915, 2]]);
    const early = await atCap(data, 2990, { level: 1 }, prefs);
    expect(early.steps.some(s => s.title.startsWith("Grind"))).toBe(false);
    expect(early.steps.some(s => s.detail?.includes("level 2") && s.kind === "reputation")).toBe(true);
  });

  it("revisits a quest when farming another goal opens its standing gate", async () => {
    const data = dataset();
    const reward = quest({ id: 12501, name: "A rival's favor", level: 60, zone: 12,
      maxRepGate: [47, 0], reputationRewards: [{ faction: 72, amount: 3000 }] });
    data.quests.push(reward);
    data.questById.set(reward.id, reward);
    data.mobReputation.push({ creatureId: 12502, name: "Raider", minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }],
      awards: [{ faction: 21, amount: 3000, maxRank: 7 }, { faction: 47, amount: -5, maxRank: 7 }] });
    const guide = await atCap(data, 0, { reputations: [72, 21, 47].map(id =>
      ({ id, name: String(id), standing: 4, value: 0, min: 0, max: 3000 })) },
      { reputationGoals: [72, 21].map(factionId => ({ factionId, target: "friendly" })) });
    expect(guide.summary.reputations.map(goal => goal.earned)).toEqual([3000, 3000]);
    expect(guide.steps.findIndex(s => s.kind === "turnin" && s.questId === reward.id))
      .toBeGreaterThan(guide.steps.findIndex(s => s.kind === "reputation" && s.npcId === 12502));
  });

  it("explains when an unmet target hits the forecast limit on an estimated repeatable", async () => {
    const data = dataset();
    repeatable(data, 12503, { maxTurnInsPerReset: null, rewards: [{ faction: 72, amount: 50 }] });
    const guide = await atCap(data, 0);
    expect(guide.summary.reputations[0]).toMatchObject({ reached: false, earned: 2500 });
    expect(guide.steps.at(-1)?.detail).toContain("6,500 more");
    expect(guide.steps.at(-1)?.detail).toContain("50 turn-ins of Delivery 12503");
  });

  it("spends a gated delivery before a one-time reward crosses its ceiling", async () => {
    const data = dataset();
    repeatable(data, 905, { maxRepGate: [72, 3000], rewards: [{ faction: 72, amount: 5 }] });
    const reward = quest({ id: 906, name: "Final Delivery", level: 60, zone: 12,
      reputationRewards: [{ faction: 72, amount: 6000 }] });
    data.quests.push(reward);
    data.questById.set(reward.id, reward);
    expect((await atCap(data, 2995)).summary.reputations[0].earned).toBe(8995);
    expect((await atCap(data, 2995, {}, {}, 0)).summary.reputations[0].earned).toBe(9000);
  });

  it("searches alternate faction orders without changing the requested goals or bypassing exclusive quests", async () => {
    const data = dataset();
    for (const [id, faction, other] of [[901, 72, 902], [902, 21, 901]]) {
      const q = quest({ id, name: `Faction quest ${id}`, level: 60, zone: 12,
        reputationRewards: [{ faction, amount: 9000 }], exclusive: [other] });
      data.quests.push(q);
      data.questById.set(id, q);
    }
    const reputationGoals: PlanPreferences["reputationGoals"] = [{ factionId: 72, target: "honored" }, { factionId: 21, target: "honored" }];
    const run = (seed: number) => atCap(data, 0, {}, { reputationGoals }, seed);
    const guides = await Promise.all([0, 7, 7].map(run));
    expect(guides.map(g => g.summary.reputations.map(r => r.earned))).toEqual([[9000, 0], [0, 9000], [0, 9000]]);
    for (const g of guides) expect(g.preferences.reputationGoals).toEqual(reputationGoals);
  });

  it("checks the repair gate before each turn-in and keeps the full crossing reward", async () => {
    const data = dataset();
    repeatable(data, 711, { maxRepGate: [72, 0] });
    const guide = await atCap(data, -500);
    expect(guide.summary.reputations[0]).toMatchObject({ earned: 498, reached: false });
    expect(guide.steps.some((step) => step.title.includes("×2"))).toBe(true);
    expect(guide.steps.some((step) => step.title.includes("No reliable Stormwind"))).toBe(true);
  });

  it("caps signed quest rewards at both Classic standing limits", async () => {
    const data = dataset();
    repeatable(data, 720, { schedule: "once", rewards: [
      { faction: 72, amount: 10 }, { faction: 21, amount: -25 }, { faction: 47, amount: 25 },
    ] });
    const guide = await atCap(data, 2999, { reputations: [
      { id: 72, name: "Stormwind", standing: 4, value: 2999, min: 0, max: 3000 },
      { id: 21, name: "Booty Bay", standing: 1, value: -42000, min: -42000, max: -6000 },
      { id: 47, name: "Ironforge", standing: 8, value: 42990, min: 42000, max: 43000 },
    ] }, { reputationGoals: [
      { factionId: 72, target: "friendly" }, { factionId: 21, target: "neutral" }, { factionId: 47, target: "exalted" },
    ] });
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([3009, -42000, 42999]);
  });

  it("requires both current prerequisites and catalog prerequisites and an inclusive lower standing", async () => {
    const data = dataset();
    const source = repeatable(data, 712, { minRepGate: [72, 3000], preAll: [8], preAny: [10, 11] });
    source.preAny = [6, 7];
    for (const [points, done] of [[2999, [7, 8, 11]], [3000, [7, 11]], [3000, [7, 8]], [3000, [8, 10]]] as const) {
      expect((await atCap(data, points, { questsDone: [1, 2, 3, ...done] })).summary.reputations[0].earned).toBe(points);
    }
    expect((await atCap(data, 3000, { questsDone: [1, 2, 3, 7, 8, 10] })).summary.reputations[0].earned).toBe(6992);
  });

  it("does not assume writ supply or repeat a ready daily in a single guide", async () => {
    const data = dataset();
    const source = repeatable(data, 713, { readyOnly: true, schedule: "daily", maxTurnInsPerReset: 1 });
    expect((await atCap(data, 0)).summary.reputations[0].earned).toBe(0);
    const guide = await atCap(data, 0, { questLog: [{ questId: source.id, title: source.name, objectives: [{ text: "Writ", done: true }] }] });
    expect(guide.summary.reputations[0].earned).toBe(499);
  });

  it("honors quest races, excluded zones and one-time completion history for deliveries", async () => {
    const data = dataset();
    repeatable(data, 714, { schedule: "once" });
    repeatable(data, 715, {}).races = 2;
    repeatable(data, 716, {}).zone = 13;
    const guide = await atCap(data, 0, { questsDone: [1, 2, 3, 714] }, { excludedZones: [13] });
    expect(guide.summary.reputations[0].earned).toBe(0);
  });

  it("applies signed Classic slots through their last eligible kill and checks each spawn", async () => {
    const data = dataset();
    const mob = { creatureId: 777, name: "Coastal Pirate", minLevel: 60, outdoor: true,
      locations: [{ zone: 13, x: 20, y: 20 }, { zone: 12, x: 60, y: 60 }],
      awards: [{ faction: 72, amount: 5, maxRank: 4 }, { faction: 21, amount: -25, maxRank: 7 }] };
    data.mobReputation.push(mob, { ...mob, creatureId: 778, name: "Instance Pirate", outdoor: false,
      awards: [{ faction: 72, amount: 250, maxRank: 7 }] });
    const guide = await atCap(data, 8999, {}, { excludedZones: [13], reputationGoals: [
      { factionId: 72, target: "exalted" }, { factionId: 21, target: "neutral" },
    ] });
    expect(guide.summary.reputations.map((r) => r.earned)).toEqual([9004, -25]);
    expect(guide.summary.reputations[1].standing).toBe("unfriendly");
    expect(guide.steps.filter((s) => s.title.includes("Pirate")).map((s) => [s.title, s.zone])).toEqual([["Grind 1 Coastal Pirate", 12]]);
    expect(guide.steps.some((s) => s.title.includes("No reliable Faction 21"))).toBe(true);
  });

  it("chooses the closest legal spawn among equally rewarding ordinary farms", async () => {
    const data = dataset();
    for (const [id, rank, xs] of [[930, 1, [50]], [931, 0, [5]], [932, 0, [95, 53]]] as const) {
      const locations = xs.map(x => ({ zone: 12, x, y: 50 }));
      const name = `Mob ${id}`;
      data.npcs[id] = { id, name, rank, level: 60, subname: null, friendly: null, zone: 12, locations };
      data.mobReputation.push({ creatureId: id, name, minLevel: 60, outdoor: true, locations,
        awards: [{ faction: 72, amount: 5, maxRank: 7 }] });
    }
    const guide = await atCap(data, 8985, { zone: 12, x: 50, y: 50 });
    expect(guide.steps.filter(s => s.title.startsWith("Grind"))).toMatchObject([
      { title: "Grind 3 Mob 932", npcId: 932, zone: 12, x: 53, y: 50 },
    ]);
    expect(guide.summary.reputations[0].earned).toBe(9000);
  });

  it("starts omitted standings at the matching race and class baseline and prefers synced points", async () => {
    const data = dataset();
    data.meta.reputationBases = { "72": [
      { races: 2, classes: 0, points: 4000 }, { races: 1, classes: 4, points: 200 },
      { races: 1, classes: 1, points: -6500 },
    ] };
    const guide = await atCap(data, 0, { reputations: [] });
    expect(guide.summary.reputations[0]).toMatchObject({ earned: -6500, standing: "hated" });
    expect((await atCap(data, 58)).summary.reputations[0].earned).toBe(58);
  });

  it("applies gray kill scaling and truncates spillover before batching", async () => {
    const data = dataset();
    data.mobReputation.push({ creatureId: 779, name: "Pirate", minLevel: 35, outdoor: true,
      locations: [{ zone: 12, x: 45, y: 45 }],
      awards: [{ faction: 72, amount: 25, maxRank: 4, spillover: [{ faction: 21, rate: 0.5, maxRank: 7 }] }] });
    const guide = await atCap(data, 8994, {}, { reputationGoals: [
      { factionId: 72, target: "honored" }, { factionId: 21, target: "neutral" },
    ] });
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([9004, 4]);
    expect(guide.steps.some(s => s.title === "Grind 2 Pirate")).toBe(true);
  });

  it("requires a known standing for a rank-limited kill slot", async () => {
    const data = dataset();
    data.mobReputation.push({ creatureId: 780, name: "Guard", minLevel: 60, outdoor: true,
      locations: [{ zone: 12, x: 40, y: 40 }], awards: [{ faction: 72, amount: 25, maxRank: 4 }] });
    expect((await atCap(data, 0, { reputations: [] })).summary.reputations[0].earned).toBe(0);
  });
});

const character: CharacterProfile = {
  name: "Tester",
  race: 1,
  class: 1,
  level: 1,
  xp: 0,
  questsDone: [],
  questLog: [],
  professions: [],
  source: "manual",
};

const preferences: PlanPreferences = {
  targetLevel: 4,
  professions: [],
  preferredZones: [],
  excludedZones: [],
  dungeons: [],
  mandatoryDungeons: [],
  reputationGoals: [],
  includeClassQuests: true,
};

describe("planner", () => {
  it("builds a readable route and reaches the target level", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    expect(guide.format).toBe("wayfarer");
    expect(guide.steps.length).toBeGreaterThan(4);
    expect(guide.steps.some((s) => s.kind === "accept" && s.questId === 1)).toBe(true);
    expect(guide.steps.some((s) => s.kind === "turnin" && s.questId === 1)).toBe(true);
    expect(guide.summary.reachedLevel).toBe(4);
    expect(guide.summary.questCount).toBeGreaterThanOrEqual(2);
    expect(guide.summary.levelCurve.at(-1)?.level).toBe(4);
  });

  it("tracks selected reputation rewards", async () => {
    const data = dataset();
    data.quests[0].reputationRewards = [{ faction: 72, amount: 100 }];
    const guide = await planRoute(data, {
      character,
      preferences: { ...preferences, reputationGoals: [{ factionId: 72, target: "friendly" }] },
    });
    expect(guide.summary.reputations).toHaveLength(1);
    expect(guide.summary.reputations[0].name).toBe("Stormwind");
    expect(guide.summary.reputations[0].earned).toBeGreaterThanOrEqual(100);
    expect(guide.summary.reputations[0].reached).toBe(false);
  });

  it("keeps a grey quest that still advances a selected reputation goal", async () => {
    const data = dataset();
    const grey = quest({
      id: 500,
      name: "Grey Reputation Quest",
      level: 1,
      zone: 12,
      xp: 100,
      reputationRewards: [{ faction: 72, amount: 150 }],
    });
    data.quests = [grey];
    data.questById = new Map([[grey.id, grey]]);
    data.children = new Map();
    const guide = await planRoute(data, {
      character: { ...character, level: 45, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 46, reputationGoals: [{ factionId: 72, target: "friendly" }] },
    });
    expect(guide.steps.some((step) => step.questId === grey.id)).toBe(true);
  });

  it("filters a grey quest when its selected reputation goal is already reached", async () => {
    const data = dataset();
    const grey = quest({
      id: 501,
      name: "Grey Reputation Quest",
      level: 1,
      zone: 12,
      xp: 100,
      reputationRewards: [{ faction: 72, amount: 150 }],
    });
    data.quests = [grey];
    data.questById = new Map([[grey.id, grey]]);
    data.children = new Map();
    const guide = await planRoute(data, {
      character: {
        ...character,
        level: 45,
        zone: 12,
        x: 50,
        y: 50,
        reputations: [{ id: 72, name: "Stormwind", standing: 6, value: 15977, min: 9000, max: 21000, atWar: false }],
      },
      preferences: { ...preferences, targetLevel: 46, reputationGoals: [{ factionId: 72, target: "friendly" }] },
    });
    expect(guide.steps.some((step) => step.questId === grey.id)).toBe(false);
  });

  it("prefers a local quest over a distant one", async () => {
    const data = dataset();
    // Remove the chain and move the second quest to another zone so both
    // quests compete directly, with the same reward.
    data.quests[1].preAll = [];
    data.quests[1].zone = 13;
    data.quests[1].start = npc(999, 13, 10, 10, "Far Giver");
    data.quests[1].end = npc(999, 13, 10, 10, "Far Giver");
    data.quests[2].minLevel = 10;
    const guide = await planRoute(data, { character, preferences });
    const order = guide.steps.filter((s) => s.kind === "accept").map((s) => s.questId);
    expect(order[0]).toBe(1);
  });
});

describe("routes starting inside a dungeon", () => {
  function badlands() {
    const data = dataset();
    const outside = { ...data.zones[0], id: 3, name: "Badlands" };
    data.zones.push(outside);
    data.zoneById.set(outside.id, outside);
    const dungeon = {
      id: 1337, name: "Uldaman", areas: [1337, 1517], levelMin: 35, levelMax: 50,
      quests: [], map: null, entrance: { zone: 3, x: 44.6, y: 12.1 },
    };
    data.dungeons.push(dungeon);
    data.dungeonById.set(dungeon.id, dungeon);
    const giver = npc(707, 3, 44.6, 12.1, "Scout");
    const nearby = quest({ id: 707, name: "Meet the scout", level: 1, zone: 3, start: giver, end: giver, xp: 600 });
    data.quests.push(nearby);
    data.questById.set(nearby.id, nearby);
    return data;
  }

  it.each([
    { zoneName: "Uldaman", x: null, y: null },
    { zoneName: "  ULDAMAN ", x: 91, y: 88 },
    { zone: 1517, x: 91, y: 88 },
  ])("uses the outdoor entrance for an imported instance snapshot %j", async (location) => {
    const data = badlands();
    const snapshot = parseProfile(JSON.stringify({ ...character, ...location }), data);
    const inside = await planRoute(data, { character: snapshot, preferences });
    const outside = await planRoute(data, { character: { ...character, zone: 3, x: 44.6, y: 12.1 }, preferences });
    expect(inside.steps[0]).toMatchObject({ kind: "accept", questId: 707, zone: 3 });
    expect(inside.steps).toEqual(outside.steps);
    expect(inside.character).toEqual(snapshot);
  });

  it("keeps a known outdoor position when a saved profile also has an old dungeon name", async () => {
    const data = badlands();
    const snapshot = { ...character, zone: 12, x: 23, y: 31 };
    const direct = await planRoute(data, { character: snapshot, preferences });
    const stale = await planRoute(data, { character: { ...snapshot, zoneName: "Uldaman" }, preferences });
    expect(stale.steps).toEqual(direct.steps);
    expect(stale.steps[0].zone).toBe(12);
  });

  it("recognizes the client map name when it differs from the dungeon catalog", async () => {
    const data = badlands();
    data.dungeons[0].name = "The Temple of Atal'Hakkar";
    data.dungeons[0].aliases = ["Sunken Temple"];
    const snapshot = parseProfile(JSON.stringify({ ...character, zoneName: "Sunken Temple", x: 1, y: 2 }), data);
    const inside = await planRoute(data, { character: snapshot, preferences });
    const outside = await planRoute(data, { character: { ...character, zone: 3, x: 44.6, y: 12.1 }, preferences });
    expect(inside.steps).toEqual(outside.steps);
  });

  it("uses the shared outdoor zone when a dungeon name leaves the wing ambiguous", async () => {
    const data = badlands();
    const dungeon = data.dungeons[0];
    data.dungeons.push({ ...dungeon, id: 999, areas: [999], entrance: { zone: 3, x: 12, y: 90 } });
    const sameZone = await planRoute(data, { character: { ...character, zone: 3 }, preferences });
    const ambiguous = await planRoute(data, { character: { ...character, zoneName: dungeon.name, x: 1, y: 2 }, preferences });
    expect(ambiguous.steps).toEqual(sameZone.steps);
  });
});

describe("flight paths", () => {
  function withFlights() {
    const data = dataset();
    const points = [
      { id: 1, name: "Goldshire, Elwynn", zone: 12, x: 50, y: 50 },
      { id: 2, name: "Sentinel Hill, Westfall", zone: 13, x: 50, y: 50 },
    ];
    data.flightPoints = points;
    data.flightLinks = [
      [1, 2, 100],
      [2, 1, 100],
    ];
    data.flightById = new Map(points.map((p) => [p.id, p]));
    data.flightByZone = new Map([[12, [points[0]]], [13, [points[1]]]]);
    data.flightEdges = new Map([
      [1, [{ to: 2, cost: 100 }]],
      [2, [{ to: 1, cost: 100 }]],
    ]);
    return data;
  }

  it("flies instead of walking when the taxi network connects the zones", async () => {
    const data = withFlights();
    data.quests[1].preAll = [];
    // Force the route to need the far quest, so it must cross into zone 13.
    data.quests[0].xp = 100;
    data.quests[1].xp = 100;
    const guide = await planRoute(data, { character, preferences });
    const flight = guide.steps.find((step) => step.kind === "fly");
    expect(flight).toBeTruthy();
    expect(flight?.title).toContain("Sentinel Hill");
    expect(flight?.detail).toContain("Goldshire");
  });

  it("compares the ride and both walks when choosing departure and arrival stations", async () => {
    const data = withFlights();
    const stations = [
      { id: 3, name: "East gate", zone: 12, x: 60, y: 50 },
      { id: 4, name: "West gate", zone: 13, x: 60, y: 50 },
      { id: 5, name: "Distant gate", zone: 13, x: 100, y: 100 },
    ];
    for (const station of stations) {
      data.flightPoints.push(station);
      data.flightById.set(station.id, station);
      data.flightByZone.get(station.zone)!.push(station);
    }
    // Nearest pair takes 12 minutes in the air. The fastest ride has a long final walk.
    data.flightEdges.set(1, [{ to: 2, cost: 1200 }, { to: 5, cost: 150 }]);
    data.flightEdges.set(3, [{ to: 4, cost: 300 }]);
    const guide = await planRoute(data, {
      character: { ...character, questsDone: [1, 2], zone: 12, x: 50, y: 50 },
      preferences,
    });
    expect(guide.steps[0]).toMatchObject({ kind: "fly", zone: 12, x: 60, flightTo: 4 });
    expect(guide.steps[0].time).toBeCloseTo(1 + 200 / 420 + 3 + 200 / 420);
  });

  it("keeps the character off the opposing faction's taxi network", async () => {
    const data = withFlights();
    data.quests[0].xp = 100;
    data.quests[1].xp = 100;
    data.flightPoints[1].factionMask = 2;
    const guide = await planRoute(data, { character, preferences });
    expect(guide.steps.some(s => s.questId === 3)).toBe(true);
    expect(guide.steps.some(s => s.kind === "fly")).toBe(false);
  });

  it("falls back to walking when no flight path connects the zones", async () => {
    const data = withFlights();
    data.flightLinks = [];
    data.flightEdges = new Map();
    data.quests[1].preAll = [];
    data.quests[0].xp = 100;
    data.quests[1].xp = 100;
    const guide = await planRoute(data, { character, preferences });
    expect(guide.steps.some((step) => step.kind === "fly")).toBe(false);
  });

  it("keeps a walking connection when the nearest stations are disconnected and a remote taxi is slower", async () => {
    const data = withFlights();
    const remote = { id: 9, name: "Remote landing", zone: 13, x: 5, y: 5 };
    data.flightPoints.push(remote);
    data.flightById.set(remote.id, remote);
    data.flightByZone.get(13)!.push(remote);
    data.flightEdges.set(1, [{ to: remote.id, cost: 3000 }]);
    const guide = await planRoute(data, {
      character: { ...character, questsDone: [1, 2], zone: 12, x: 50, y: 50 },
      preferences,
    });
    expect(guide.steps[0]).toMatchObject({ kind: "travel", zone: 13 });
  });

  it("takes a boat when only a boat connects the zones", async () => {
    const data = withFlights();
    data.flightLinks = [];
    data.flightEdges = new Map();
    data.flightTransports = new Map([
      [1, [{ from: 1, to: 2, minutes: 4, kind: "boat" as const }]],
    ]);
    data.quests[1].preAll = [];
    data.quests[0].xp = 100;
    data.quests[1].xp = 100;
    const guide = await planRoute(data, { character, preferences });
    const boat = guide.steps.find((step) => step.kind === "transport");
    expect(boat).toBeTruthy();
    expect(boat?.title).toContain("boat");
    expect(boat?.title).toContain("Sentinel Hill");
  });

  it("walks to a reachable port and from its landing when both local stations are disconnected", async () => {
    const data = withFlights();
    const overseas = data.zones[1];
    overseas.continent = 1;
    overseas.map!.bounds.map = 1;
    function port(zone: Zone, id: number, offset: number, name: string) {
      const b = zone.map!.bounds;
      const harbor = { ...zone, id, name, map: { ...zone.map!, bounds: { ...b, minY: b.minY + offset, maxY: b.maxY + offset } } };
      data.zones.push(harbor);
      data.zoneById.set(id, harbor);
      const station = { zone: id, id: id + 10, x: 50, y: 50, name };
      data.flightPoints.push(station);
      data.flightByZone.set(id, [station]);
      data.flightById.set(station.id, station);
      return station;
    }
    const board = port(data.zones[0], 71, 840, "Departure Harbor");
    const dock = port(overseas, 72, 1260, "Arrival Harbor");
    const slow = port(overseas, 73, 420, "Slow Harbor");
    data.flightEdges.clear();
    data.flightTransports.set(board.id, [
      { from: board.id, to: slow.id, kind: "boat", minutes: 20 },
      { from: board.id, to: dock.id, kind: "boat", minutes: 4 },
    ]);
    data.quests = [quest({ id: 329, level: 1, zone: overseas.id, name: "Meet the courier" })];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character, preferences });
    const ferry = guide.steps.find(s => s.kind === "transport");
    expect(ferry?.zone).toBe(board.zone);
    expect(ferry?.arrival?.zone).toBe(dock.zone);
    expect(guide.steps.map(s => s.detail).join(" ")).toContain("Departure Harbor");
    expect(guide.steps.map(s => s.detail).join(" ")).toContain("Westfall");
    // Walk 840 yards, 1 min boarding, 4 min passage, walk 1,260 yards.
    expect(guide.steps.find(s => s.kind === "accept")?.time).toBeCloseTo(10.2);
  });
});

describe("hearthstone", () => {
  it("saves the cooldown for the longer return to the bound inn", async () => {
    const data = dataset();
    const errand = quest({ id: 381, name: "Report back", level: 1, zone: 12, objectives: [
      { i: 1, type: "talk", target: 903, name: "Lookout", amount: 1, text: null, locations: [{ zone: 12, x: 98, y: 50 }] },
    ] });
    data.quests = [errand];
    data.questById = new Map([[errand.id, errand]]);
    const inn = { id: 295, name: "Farley", zone: 12, x: 50, y: 50 };
    data.inns = [inn];
    data.innByZone = new Map([[12, [inn]]]);
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 29, y: 50, hearth: "Goldshire" }, preferences });
    expect(guide.steps.map(s => s.kind)).toEqual(["accept", "talk", "hearth", "turnin"]);
  });

  it("leaves the route unchanged when an inn has no useful return trip", async () => {
    const data = dataset();
    const walking = await planRoute(data, { character, preferences });
    data.inns = [{ id: 295, name: "Farley", zone: 12, x: 44, y: 66 }];
    data.innByZone = new Map([[12, data.inns]]);
    const guide = await planRoute(data, { character, preferences });
    expect(guide.steps).toEqual(walking.steps);
    expect(guide.summary).toEqual(walking.summary);
  });

  it("starts from the hearthstone the character already has", async () => {
    const data = dataset();
    const goldshire = { id: 295, name: "Farley", zone: 12, x: 44, y: 66 };
    const sentinel = { id: 8931, name: "Heather", zone: 13, x: 53, y: 54 };
    data.inns = [goldshire, sentinel];
    data.innByZone = new Map([[12, [goldshire]], [13, [sentinel]]]);
    const guide = await planRoute(data, {
      character: { ...character, hearth: "Goldshire" },
      preferences,
    });
    expect(guide.steps.some((step) => step.kind === "hearth" && step.title.startsWith("Set hearthstone"))).toBe(false);
  });

  it("can rebind later in the route", async () => {
    const data = dataset();
    const goldshire = { id: 295, name: "Farley", zone: 12, x: 44, y: 66 };
    const sentinel = { id: 8931, name: "Heather", zone: 13, x: 53, y: 54, friendly: "A" };
    data.inns = [goldshire, sentinel];
    data.innByZone = new Map([[12, [goldshire]], [13, [sentinel]]]);
    const errand = quest({ id: 310, name: "Return to the inn", level: 1, zone: 13, objectives: [
      { i: 1, type: "talk", name: "Scout", target: 1, amount: 1, text: null, locations: [{ zone: 12, x: 95, y: 95 }] },
    ] });
    data.zoneById.get(12)!.map!.bounds.maxX = 10000;
    data.zoneById.get(12)!.map!.bounds.maxY = 10000;
    data.quests = [errand];
    data.questById = new Map([[errand.id, errand]]);
    const guide = await planRoute(data, {
      character: { ...character, zone: 13, hearth: "Goldshire" },
      preferences: { ...preferences, targetLevel: 8 },
    });
    const rebind = guide.steps.find((step) => step.kind === "hearth" && step.title.startsWith("Set hearthstone"));
    expect(rebind?.title, guide.steps.map(s => s.title).join(", ")).toBe("Set hearthstone: Sentinel Hill");
    expect(guide.steps.some((step) => step.title.startsWith("Hearth to Sentinel Hill"))).toBe(true);
    sentinel.friendly = "H";
    const hostile = await planRoute(data, {
      character: { ...character, zone: 13, hearth: "Goldshire" },
      preferences: { ...preferences, targetLevel: 8 },
    });
    expect(hostile.steps.some((step) => step.kind === "hearth")).toBe(false);
  });
});

describe("route timeline", () => {
  it("avoids a binding detour while a timed quest from the imported log is running", async () => {
    const data = dataset();
    const q = quest({ id: 326, name: "Deliver the parcel", zone: 12, level: 1, timeLimit: 3600,
      end: npc(900, 13, 50, 50, "Receiver"),
      objectives: [13, 12].map((zone, i) => ({ i, type: "talk", name: "Witness", target: i, amount: 1,
        text: null, locations: [{ zone, x: 50, y: 50 }] })),
    });
    data.quests = [q];
    data.questById = new Map([[q.id, q]]);
    data.inns = [{ id: 8931, name: "Heather", zone: 13, x: 50, y: 50 }];
    data.innByZone = new Map([[13, data.inns]]);
    const guide = await planRoute(data, {
      character: { ...character, questLog: [{ questId: q.id, title: q.name }] }, preferences,
    });
    expect(guide.steps.at(-1)?.kind).toBe("turnin");
    expect(guide.steps.some(s => s.kind === "hearth")).toBe(false);
  });

  it("waits for a full cooldown after a cast even when the next objective takes over an hour", async () => {
    const data = dataset();
    const roundTrip = quest({ id: 321, name: "Shuttle", level: 1, zone: 12, objectives: [
      ...[13, 12, 13, 12].map((zone, i) => ({
        i, type: "talk", name: "Scout", target: 1, amount: 1, text: null, locations: [{ zone, x: 50, y: 50 }],
      })),
      { i: 4, type: "creature", name: "Wolf", target: 2, amount: 500, text: null, locations: [{ zone: 12, x: 50, y: 50 }] },
      { i: 5, type: "talk", name: "Scout", target: 1, amount: 1, text: null, locations: [{ zone: 13, x: 50, y: 50 }] },
    ] });
    data.quests = [roundTrip];
    data.questById = new Map([[roundTrip.id, roundTrip]]);
    data.inns = [{ id: 8931, name: "Heather", zone: 13, x: 50, y: 50 }];
    data.innByZone = new Map([[13, data.inns]]);
    const guide = await planRoute(data, { character: { ...character, hearth: "Sentinel Hill" }, preferences });
    const casts = guide.steps.filter((s) => s.kind === "hearth");
    expect(casts).toHaveLength(2);
    expect(casts[1].time! - casts[0].time!).toBeGreaterThanOrEqual(60);
    const kill = guide.steps.findIndex((s) => s.kind === "kill");
    expect(guide.steps[kill].time! - guide.steps[kill - 1].time!).toBeCloseTo(500 * 8 / 60);
    expect(guide.steps.indexOf(casts[1])).toBeGreaterThan(kill);
  });

  it("retains actual walking and work at every local quest after polishing", async () => {
    const data = dataset();
    data.meta.xpTable[1] = 1e8;
    data.quests = [94, 6, 86, 14, 78, 22, 70, 30].map((x, i) => {
      const giver = npc(4000 + i, 12, x, 50, "Giver");
      return quest({ id: 340 + i, name: `Errand ${i}`, level: 1, zone: 12, start: giver, end: giver,
        xp: 10 ** ((8 - i) / 2), objectives: [{ i: 1, type: "talk", name: "Neighbor", target: i, amount: 1,
          text: null, locations: [{ zone: 12, x, y: 70 }] }] });
    });
    data.questById = new Map(data.quests.map((q) => [q.id, q]));
    const guide = await planRoute(data, { character, preferences });
    let previous = { x: 50, y: 50 };
    let elapsed = 0;
    expect(guide.steps).toHaveLength(24);
    for (const step of guide.steps) {
      const yards = Math.hypot(step.x - previous.x, step.y - previous.y) * 20;
      const walk = yards < 45 ? 0 : 0.3 + yards / 420;
      elapsed += walk + ({ accept: 0.2, talk: 0.35, turnin: 0.25 }[step.kind as "accept" | "talk" | "turnin"]);
      expect(step.time).toBeCloseTo(elapsed, 7);
      previous = step;
    }
    expect(guide.summary.estimatedMinutes).toBeCloseTo(elapsed, 7);
  });

  function ferryTrip() {
    const data = dataset();
    const remote = quest({ id: 311, name: "Ferry errand", level: 1, zone: 13, xp: 200,
      start: npc(3001, 13, 90, 50, "Harbormaster"), end: npc(3001, 13, 90, 50, "Harbormaster") });
    data.quests = [remote];
    data.questById = new Map([[remote.id, remote]]);
    const points = [
      { id: 1, name: "Goldshire", zone: 12, x: 50, y: 50 },
      { id: 2, name: "Dock", zone: 14, x: 50, y: 50 },
      { id: 3, name: "Sentinel Hill", zone: 13, x: 50, y: 50 },
    ];
    data.flightById = new Map(points.map((point) => [point.id, point]));
    data.flightByZone = new Map(points.map((point) => [point.zone, [point]]));
    data.flightEdges = new Map([[1, [{ to: 2, cost: 240 }]]]);
    data.flightTransports = new Map([[2, [{ from: 2, to: 3, kind: "boat", minutes: 3.7 }]]]);
    data.inns = [{ id: 295, name: "Farley", zone: 12, x: 50, y: 50 },
      { id: 8931, name: "Heather", zone: 13, x: 50, y: 50 }];
    data.innByZone = new Map(data.inns.map((inn) => [inn.zone, [inn]]));
    return data;
  }

  it("keeps each leg's elapsed time and never hearths to the departure inn", async () => {
    const guide = await planRoute(ferryTrip(), { character: { ...character, hearth: "Goldshire" }, preferences });
    expect(guide.steps.map((s) => s.kind)).toEqual(["fly", "transport", "accept", "turnin"]);
    const [fly, boat, accept, turnin] = guide.steps;
    expect(fly.time).toBeGreaterThanOrEqual(2.4);
    expect(boat.time! - fly.time!).toBeGreaterThanOrEqual(3.7 - 1e-8);
    // 0.3 min to board, 1 min overhead, 2.4 flight, 3.7 boat, 800 yards to giver.
    expect(accept.time).toBeCloseTo(0.3 + 1 + 2.4 + 3.7 + 800 / 420 + 0.2);
    expect(turnin.time! - accept.time!).toBeCloseTo(0.25);
    expect(guide.summary.levelCurve.at(-1)?.minutes).toBeCloseTo(turnin.time!);
    expect(guide.summary.estimatedMinutes).toBeCloseTo(turnin.time!);
  });

  it("replaces a whole flight and boat trip with one cast and the walk to the actual giver", async () => {
    const guide = await planRoute(ferryTrip(), { character: { ...character, hearth: "Sentinel Hill" }, preferences });
    expect(guide.steps.map((s) => s.kind)).toEqual(["hearth", "accept", "turnin"]);
    expect(guide.steps[0].title).toContain("Hearth to Sentinel Hill");
    expect(guide.steps[1].time).toBeCloseTo(0.5 + 800 / 420 + 0.2);
    expect(guide.summary.levelCurve.at(-1)?.minutes).toBeCloseTo(guide.steps[2].time!);
    expect(guide.summary.estimatedMinutes).toBeCloseTo(0.5 + 800 / 420 + 0.2 + 0.25);
  });
});

describe("post-60 one-time quest ordering", () => {
  const reputationQuest = (id: number, zone: number, amount: number, fields: Partial<Quest> = {}) =>
    quest({ id, name: `Quest ${id}`, zone, minLevel: 60, level: 60, reputationRewards: [{ faction: 72, amount }], ...fields });

  async function run(quests: Quest[], questLog: CharacterProfile["questLog"] = [],
    goals: PlanPreferences["reputationGoals"] = [{ factionId: 72, target: "friendly" }]) {
    const data = dataset();
    const levelUp = quest({ id: 81000, name: "Reach level 60", level: 59, zone: 12, xp: 100 });
    data.meta.xpTable[59] = levelUp.xp;
    data.quests = [levelUp, ...quests];
    data.questById = new Map(data.quests.map((q) => [q.id, q]));
    data.children = new Map();
    return planRoute(data, {
      character: { ...character, level: 59, zone: 12, x: 50, y: 50, questLog },
      preferences: { ...preferences, targetLevel: 60, reputationGoals: goals },
    });
  }

  it("visits the nearby giver first and completes the same reward-selected work", async () => {
    const quests = [reputationQuest(81101, 13, 1300), reputationQuest(81102, 12, 950), reputationQuest(81103, 13, 750)];
    const guide = await run(quests);
    const turnIns = guide.steps.filter((s) => s.kind === "turnin" && s.questId !== 81000).map((s) => s.questId);
    expect(turnIns).toEqual([81102, 81101, 81103]);
    expect(guide.summary.reputations[0]).toMatchObject({ earned: 3000, reached: true });
  });

  it("relocates a whole quest when the nearest-giver tour leaves a long final trip", async () => {
    // After quests 4 and 2 finish, quest 3's giver is closest. It would
    // leave the player at x=90 with a long trip back to quest 1 at x=30.
    const legs = [[30, 10], [80, 10], [20, 90], [50, 80]];
    const guide = await run(legs.map(([giver, receiver], i) => reputationQuest(81501 + i, 12, 900 - i * 100, {
      start: npc(81501 + i, 12, giver, 50, "Giver"), end: npc(81511 + i, 12, receiver, 50, "Receiver"),
    })));
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([81000, 81504, 81502, 81501, 81503]);
    expect(guide.summary.reputations[0].earned).toBe(3000);
  });

  it("rechecks competing alternatives before completing the next quest in a snapshot", async () => {
    const guide = await run([
      reputationQuest(81201, 13, 1000, { exclusive: [81202] }),
      reputationQuest(81202, 12, 900, { exclusive: [81201] }),
      reputationQuest(81203, 12, 800, { preAny: [81201, 81202] }),
    ]);
    expect(guide.steps.filter((s) => s.kind === "turnin").map((s) => s.questId)).toEqual([81000, 81201, 81203]);
    expect(guide.summary.reputations[0].earned).toBe(1800);
  });

  it("returns to an earlier goal when a later standing unlocks its quest", async () => {
    const guide = await run([
      reputationQuest(81601, 12, 3000, { minRepGate: [1000, 9000] }),
      reputationQuest(81602, 12, 0, { reputationRewards: [{ faction: 1000, amount: 9000 }] }),
    ], [], [{ factionId: 72, target: "friendly" }, { factionId: 1000, target: "honored" }]);
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([81000, 81602, 81601]);
    expect(guide.summary.reputations.every(goal => goal.reached)).toBe(true);
    const phases = guide.steps.filter(s => s.title.startsWith("Level 60 reputation"));
    expect(phases).toHaveLength(2);
    expect(guide.steps.indexOf(phases[1])).toBeGreaterThan(guide.steps.findIndex(s => s.kind === "turnin" && s.questId === 81602));
  });

  it("finishes a carried quest with no giver and skips missing turn-ins and infeasible timers", async () => {
    const guide = await run([
      reputationQuest(81301, 13, 1000, { end: null }),
      reputationQuest(81302, 13, 900, { timeLimit: 60, end: npc(81302, 12, 50, 50, "Receiver") }),
      reputationQuest(81303, 12, 800, { start: null }),
    ], [{ questId: 81303, title: "Quest 81303" }]);
    expect(guide.steps.filter((s) => s.kind === "turnin").map((s) => s.questId)).toEqual([81000, 81303]);
    expect(guide.steps.some((s) => s.kind === "accept" && s.questId === 81303)).toBe(false);
    expect(guide.steps.some((s) => s.title === "No reliable Stormwind source left")).toBe(true);
    expect(guide.summary.reputations[0].earned).toBe(800);
  });

  it("keeps the incumbent when a shorter quest wave leaves a longer trip to the next goal", async () => {
    const east = npc(81401, 12, 88, 50, "East giver");
    const west = npc(81402, 12, 20, 50, "West giver");
    const guide = await run([
      reputationQuest(81401, 12, 2000, { start: east, end: east }),
      reputationQuest(81402, 12, 1000, { start: west, end: west }),
      reputationQuest(81403, 12, 0, { start: west, end: west, reputationRewards: [{ faction: 1000, amount: 3000 }] }),
    ], [], [{ factionId: 72, target: "friendly" }, { factionId: 1000, target: "friendly" }]);
    expect(guide.steps.filter((s) => s.kind === "turnin").map((s) => s.questId)).toEqual([81000, 81401, 81402, 81403]);
    expect(guide.summary.reputations.every(goal => goal.reached)).toBe(true);
  });
});

describe("crafted quest items", () => {
  it("passes up a summoned reaper and reports a supplier's limited stock for Gyro... What?", async () => {
    const data = dataset();
    const camp = { zone: 12, x: 50, y: 50, source: "npc", sourceId: 2676, chance: 1 };
    const shop = { zone: 12, x: 75, y: 75, source: "vendor", sourceId: 2685 };
    const city = { ...data.zones[0], id: 1519, name: "Stormwind" };
    data.zoneById.set(city.id, city);
    data.npcs[2685] = { id: 2685, name: "Mazk Snipeshot", subname: null, level: 40, rank: 0,
      zone: shop.zone, friendly: "AH", locations: [shop] };
    data.items[4389] = { id: 4389, name: "Gyrochronatom", itemLevel: 34, requiredLevel: 0, crafted: true,
      sources: [{ type: "npc", id: 2676, chance: 1, locations: [camp] },
        { type: "vendor", id: 2685, chance: 0, locations: [shop], maxCount: 1 }] };
    const delivery = quest({ id: 714, name: "Gyro... What?", level: 1, zone: 12, xp: 600,
      objectives: [{ i: 1, type: "item", target: 4389, name: "Gyrochronatom", amount: 1, text: null, locations: [camp, shop] }] });
    data.quests = [delivery];
    data.questById = new Map([[delivery.id, delivery]]);
    const run = () => planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50 }, preferences });
    const purchase = (await run()).steps.find(s => s.kind === "collect" && s.questId === 714);
    expect(purchase).toMatchObject({ title: "Buy Gyrochronatom from Mazk Snipeshot", x: shop.x, y: shop.y });
    expect(purchase?.detail).toContain("Limited stock");
    delivery.objectives[0].amount = 2;
    const largerPurchase = (await run()).steps.find(s => s.kind === "collect" && s.questId === 714);
    expect(largerPurchase).toMatchObject({ title: "Buy Gyrochronatom ×2 at the auction house", zone: city.id });
  });

  it.each([
    { chance: 0.0002, expected: "Buy Frost Oil at the auction house", zone: 1519 },
    { chance: 1, expected: "Collect Frost Oil", zone: 12 },
  ])("compares an actual drop chance of $chance against buying Frost Oil", async ({ chance, expected, zone }) => {
    const data = dataset();
    const stormwind = { ...data.zones[0], id: 1519, name: "Stormwind" };
    data.zones.push(stormwind);
    data.zoneById.set(stormwind.id, stormwind);
    data.items["3829"] = { id: 3829, name: "Frost Oil", itemLevel: 40, requiredLevel: 30, crafted: true, sources: [] };
    const oil = quest({ id: 713, name: "Coolant Heads Prevail", level: 1, zone: 12, xp: 600,
      objectives: [{ i: 1, type: "item", target: 3829, name: "Frost Oil", amount: 1, text: null,
        locations: [{ zone: 12, x: 50, y: 50, source: "npc", sourceId: 2640, chance }] }] });
    data.quests = [oil];
    data.questById = new Map([[oil.id, oil]]);
    const guide = await planRoute(data, { character, preferences });
    const step = guide.steps.find(s => s.questId === oil.id && s.kind === "collect");
    expect(step).toMatchObject({ title: expected, zone, objectiveRefs: [{ questId: 713, index: 1, name: "Frost Oil" }] });
    if (chance < 1) {
      expect(step?.detail).toContain("Alchemy");
      expect(step?.xp ?? 0).toBe(0);
    }
  });

  it("sends a crafted item objective to an auction house", async () => {
    const data = dataset();
    const stormwind = { ...data.zones[0], id: 1519, name: "Stormwind" };
    data.zoneById.set(stormwind.id, stormwind);
    data.items = {
      "2868": { id: 2868, name: "Patterned Bronze Bracers", itemLevel: 25, requiredLevel: 20, crafted: true, sources: [] },
    };
    const questWithCraft = quest({
      id: 300,
      name: "Stone Is Better than Cloth",
      level: 1,
      zone: 12,
      xp: 100,
      objectives: [{ i: 1, type: "item", target: 2868, name: "Patterned Bronze Bracers", amount: 1, text: null, locations: [] }],
    });
    data.quests = [questWithCraft];
    data.questById = new Map([[questWithCraft.id, questWithCraft]]);
    data.children = new Map();
    const guide = await planRoute(data, { character, preferences });
    const buy = guide.steps.find((step) => step.questId === questWithCraft.id && step.kind === "collect");
    expect(buy?.title).toBe("Buy Patterned Bronze Bracers at the auction house");
    expect(buy?.detail).toContain("auction house");
    expect(buy?.xp ?? 0).toBe(0);
    expect(guide.summary.xpBreakdown.mobs).toBe(0);
  });
});

describe("anytime optimizer", () => {
  it("tries alternative reputation orders and both deterministic lookahead routes on one search lane", () => {
    const search = new RouteSearch(17);
    expect(search.initial().batchLookahead).toBeUndefined();
    expect(search.next()).toMatchObject({ batchLookahead: "late", reputationSeed: 0 });
    expect(search.next()).toMatchObject({ batchLookahead: "full", exactDungeonStops: true });
    expect(search.next().variation?.jitter).toBe(0.35);
  });

  it("repairs a saved route from a bounded checkpoint, retaining its prefix and quest eligibility", async () => {
    const data = dataset();
    data.quests = Array.from({ length: 300 }, (_, i) => quest({ id: 500 + i, name: String(i), level: 1, zone: 12, xp: 1 }));
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const generate = createRoutePlanner(data, { character, preferences: { ...preferences, targetLevel: 60 } });
    const search = new RouteSearch(17);
    const initial = search.initial();
    const guide = await generate({ ...initial, background: true });
    search.observe(scoreRoute(guide));
    expect(initial.trace!.checkpoints.length).toBeLessThanOrEqual(32);
    expect(initial.trace!.checkpoints.at(-1)!.at).toBeGreaterThan(250);

    let incumbent = guide;
    for (let trial = 0; trial < 3; trial++) {
      const candidate = await generate({ ...search.next(), background: true });
      if ((search.observe(scoreRoute(candidate)) ?? 0) > 0) incumbent = candidate;
    }
    const branch = search.next();
    const cut = branch.repair!.at;
    expect(branch.repair!.checkpoint.at).toBeGreaterThan(0);
    const snapshot = structuredClone(incumbent);
    const before = incumbent.steps.filter(s => s.kind === "turnin").map(s => s.questId);
    const repaired = await generate({ ...branch, background: true });
    const after = repaired.steps.filter(s => s.kind === "turnin").map(s => s.questId);
    expect(after.slice(0, cut)).toEqual(before.slice(0, cut));
    expect(after[cut]).not.toBe(before[cut]);
    expect(new Set(after)).toEqual(new Set(before));
    expect(after).toHaveLength(300);
    expect(incumbent).toEqual(snapshot);
  });

  it("discards checkpoints past the first early farm in a winning replay", async () => {
    const data = dataset();
    data.quests = [
      quest({ id: 9800, name: "Close the rank window", level: 1, zone: 12, xp: 200,
        reputationRewards: [{ faction: 72, amount: 6000 }] }),
      ...Array.from({ length: 24 }, (_, i) => quest({ id: 9801 + i, name: String(i), level: 1, zone: 12, xp: 22 })),
    ];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.mobReputation = [{ creatureId: 9900, name: "Rank-limited farm", minLevel: 1, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [{ faction: 72, amount: 5, maxRank: 3 }] }];
    const request = {
      character: { ...character, zone: 12, reputations: [{ id: 72, name: "Stormwind", value: 2995, standing: 4, min: 0, max: 3000 }] },
      preferences: { ...preferences, targetLevel: 3, reputationGoals: [{ factionId: 72, target: "honored" as const }] },
    };
    const search = new RouteSearch(1);
    const options = search.initial();
    const guide = await createRoutePlanner(data, request)({ ...options, background: true });
    expect(guide.summary.reputations[0].reached).toBe(true);
    expect(guide.summary.questCount).toBeGreaterThan(10);
    expect(options.trace!.checkpoints.map(point => point.at)).toEqual([0]);
    expect(options.trace!.branches).toEqual([0]);
    search.observe(scoreRoute(guide));
    // A single valid branch still gets a repair. The remaining search can
    // explore new routes even if the same rescued incumbent survives.
    search.next();
    search.next();
    expect(search.next().variation).toBeDefined();
    expect(search.next().repair?.at).toBe(0);
    expect(search.next().variation).toBeDefined();
  });

  it("protects progress on each requested standing and ignores rewards beyond the target", async () => {
    const base = await planRoute(dataset(), { character, preferences });
    function score(minutes: number, first: number, second: number) {
      const reputations = [first, second].map((earned, index) => ({
        factionId: index + 1, name: String(index), target: "friendly" as const, targetPoints: 3000,
        standing: "neutral" as const, earned, reached: earned >= 3000,
      }));
      return scoreRoute({ ...base, summary: { ...base.summary, estimatedMinutes: minutes, reputations } });
    }
    const incumbent = score(100, 3000, 2000);
    expect(betterRoute(score(80, 3500, 1900), incumbent)).toBe(false);
    expect(betterRoute(score(70, 2900, 2500), incumbent)).toBe(false);
    expect(betterRoute(score(120, 3000, 2200), incumbent)).toBe(true);
    expect(betterRoute(score(80, 3000, 2000), score(100, 3500, 2000))).toBe(true);
    expect(betterRoute({ ...incumbent, minutes: 99.9, quests: 1 }, incumbent)).toBe(true);
  });

  it("prefers a higher level among incomplete guides and can start a reputation guide at 60", async () => {
    const guide = await planRoute(dataset(), { character, preferences: { ...preferences, targetLevel: 60 } });
    const score = scoreRoute(guide);
    expect(betterRoute({ ...score, level: 12, minutes: 90 }, { ...score, level: 10, minutes: 45 })).toBe(true);
    const capped = await planRoute(dataset(), { character: { ...character, level: 60 }, preferences: { ...preferences, targetLevel: 60 } });
    expect(scoreRoute(capped).reached).toBe(true);
    expect(capped.preferences.targetLevel).toBe(60);
  });

  it("returns a usable best route and a score", async () => {
    const result = await optimizeRoute(dataset(), { character, preferences }, { maxRuns: 2, timeBudgetMs: 500 });
    expect(result.guide.steps.length).toBeGreaterThan(0);
    expect(result.runs).toBeGreaterThanOrEqual(1);
    expect(result.score.minutes).toBeGreaterThan(0);
    expect(result.score.steps).toBe(result.guide.steps.length);
  });

  it("scores a finished route above an unfinished one", async () => {
    const finished = await planRoute(dataset(), { character, preferences });
    const unfinished = await planRoute(dataset(), {
      character,
      preferences: { ...preferences, targetLevel: 60 },
    });
    expect(scoreRoute(finished).reached).toBe(true);
    expect(scoreRoute(unfinished).reached).toBe(false);
  });

  it("falls back to a single search when workers are unavailable", async () => {
    const result = await optimizeRouteParallel(dataset(), { character, preferences }, { maxRuns: 2, timeBudgetMs: 400 });
    expect(result.guide.steps.length).toBeGreaterThan(0);
    expect(result.runs).toBeGreaterThanOrEqual(1);
  });

  it("pauses and resumes the variation search", async () => {
    let control: { pause: () => void; resume: () => void } | null = null;
    let runs = 0;
    const search = optimizeRoute(dataset(), { character, preferences }, {
      maxRuns: 100,
      timeBudgetMs: 800,
      onRuns: (count) => {
        runs = count;
      },
      onControl: (next) => {
        control = next;
      },
    });
    for (let index = 0; index < 100 && !control; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(control).not.toBeNull();
    control!.pause();
    const pausedRuns = runs;
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(runs).toBe(pausedRuns);
    control!.resume();
    const result = await search;
    expect(result.runs).toBeGreaterThan(pausedRuns);
  });
});

describe("quest log", () => {
  it("does not send the player back to accept a quest already in the log", async () => {
    const guide = await planRoute(dataset(), {
      character: { ...character, questLog: [{ title: "Wolves", questId: 1 }] },
      preferences,
    });
    expect(guide.steps.some((step) => step.kind === "accept" && step.questId === 1)).toBe(false);
    expect(guide.steps.some((step) => step.kind === "kill" && step.questId === 1)).toBe(true);
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === 1)).toBe(true);
  });

  it("leaves only the turn-in for a quest whose objectives are done", async () => {
    const guide = await planRoute(dataset(), {
      character: {
        ...character,
        questLog: [{ title: "Wolves", questId: 1, objectives: [{ text: "Wolf slain", done: true }] }],
      },
      preferences,
    });
    expect(guide.steps.some((step) => step.kind === "accept" && step.questId === 1)).toBe(false);
    expect(guide.steps.some((step) => step.kind === "kill" && step.questId === 1)).toBe(false);
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === 1)).toBe(true);
  });

  it("ticks the accept and objective steps when syncing a ready quest", async () => {
    const data = dataset();
    const guide = await planRoute(data, { character, preferences });
    const profile: CharacterProfile = {
      ...character,
      questLog: [{ title: "Wolves", questId: 1, objectives: [{ text: "Wolf slain", done: true }] }],
    };
    const applied = applyProfile(data, guide, createProgress(guide, profile), profile);
    const wolves = guide.steps.filter((step) => step.questId === 1);
    const accept = wolves.find((step) => step.kind === "accept");
    const kill = wolves.find((step) => step.kind === "kill");
    const turnin = wolves.find((step) => step.kind === "turnin");
    expect(accept && applied.completed).toContain(accept!.id);
    expect(kill && applied.completed).toContain(kill!.id);
    expect(applied.completed).not.toContain(turnin!.id);
  });

  it("turns in a completed dungeon quest outside the dungeon when that dungeon is not selected", async () => {
    const base = dataset();
    const giver = npc(4242, 12, 50, 50, "Rigglefuzz");
    const powerStones = quest({
      id: 2418,
      name: "Power Stones",
      level: 36,
      minLevel: 30,
      zone: 12,
      area: 99,
      xp: 3500,
      objectives: [
        { i: 1, type: "item", target: 8009, name: "Dentrium Power Stone", amount: 8, text: null, locations: [] },
      ],
      start: giver,
      end: giver,
    });
    const dungeon: Dungeon = {
      id: 99,
      name: "Test Dungeon",
      areas: [99],
      levelMin: 38,
      levelMax: 47,
      quests: [powerStones.id],
      entrance: { zone: 12, x: 50, y: 50 },
      map: null,
    };
    const data: Dataset = {
      ...base,
      quests: [powerStones],
      questById: new Map([[powerStones.id, powerStones]]),
      dungeons: [dungeon],
      dungeonById: new Map([[dungeon.id, dungeon]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: {
        ...character,
        level: 45,
        zone: 12,
        x: 50,
        y: 50,
        questLog: [{ title: powerStones.name, questId: powerStones.id, objectives: [{ text: "Dentrium Power Stone", done: true }] }],
      },
      preferences: { ...preferences, targetLevel: 46, dungeons: [] },
    });
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === powerStones.id)).toBe(true);
    expect(guide.steps.some((step) => step.kind === "dungeon")).toBe(false);
  });

  it("does not send the player inside an unselected dungeon for a ready turn-in", async () => {
    const base = dataset();
    const inside = {
      ...npc(4242, 12, 50, 50, "Dungeon Boss"),
      area: 99,
      locations: [{ zone: 12, x: 50, y: 50, area: 99 }],
    };
    const dungeonQuest = quest({
      id: 2419,
      name: "Dungeon Turn-In",
      level: 36,
      zone: 12,
      area: 99,
      objectives: [{ i: 1, type: "item", target: 1, name: "Stone", amount: 1, text: null, locations: [] }],
      start: inside,
      end: inside,
    });
    const dungeon: Dungeon = {
      id: 99,
      name: "Test Dungeon",
      areas: [99],
      levelMin: 38,
      levelMax: 47,
      quests: [dungeonQuest.id],
      entrance: { zone: 12, x: 50, y: 50 },
      map: null,
    };
    const data: Dataset = {
      ...base,
      quests: [dungeonQuest],
      questById: new Map([[dungeonQuest.id, dungeonQuest]]),
      dungeons: [dungeon],
      dungeonById: new Map([[dungeon.id, dungeon]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: {
        ...character,
        level: 45,
        zone: 12,
        x: 50,
        y: 50,
        questLog: [{ title: dungeonQuest.name, questId: dungeonQuest.id, objectives: [{ text: "Stone", done: true }] }],
      },
      preferences: { ...preferences, targetLevel: 46, dungeons: [] },
    });
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === dungeonQuest.id)).toBe(false);
    expect(guide.steps.some((step) => step.kind === "dungeon")).toBe(false);
  });

  it("does not invent a location for a quest with no start or end data", async () => {
    const data = dataset();
    const unknown = quest({
      id: 610,
      name: "Unknown Start",
      level: 10,
      zone: 12,
      xp: 1000,
      start: null,
      end: null,
    });
    data.quests = [unknown];
    data.questById = new Map([[unknown.id, unknown]]);
    data.children = new Map();
    const guide = await planRoute(data, {
      character: { ...character, level: 10, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 11 },
    });
    expect(guide.steps.some((step) => step.questId === unknown.id)).toBe(false);
  });

  it("starts an item-started quest at the item's drop source", async () => {
    const data = dataset();
    data.items["9001"] = {
      id: 9001,
      name: "Ancient Key",
      itemLevel: 1,
      requiredLevel: 1,
      sources: [{ type: "npc", id: 5000, chance: 1, locations: [{ zone: 12, x: 40, y: 40, count: 1 }] }],
    };
    const lootQuest = quest({
      id: 602,
      name: "Key Quest",
      level: 10,
      zone: 12,
      xp: 1000,
      sourceItem: 9001,
      start: null,
      end: npc(5001, 12, 50, 50, "Turn-in NPC"),
    });
    data.quests = [lootQuest];
    data.questById = new Map([[lootQuest.id, lootQuest]]);
    data.children = new Map();
    const guide = await planRoute(data, {
      character: { ...character, level: 10, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 11 },
    });
    const loot = guide.steps.find((step) => step.kind === "accept" && step.questId === lootQuest.id);
    expect(loot?.title).toBe("Loot: Key Quest");
    expect(loot?.x).toBe(40);
    expect(loot?.y).toBe(40);
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === lootQuest.id)).toBe(true);
  });

  it("turns in a carried quest with a known end but no start", async () => {
    const data = dataset();
    const end = npc(4243, 12, 50, 50, "Turn-in NPC");
    const carried = quest({
      id: 611,
      name: "Carried Quest",
      level: 10,
      zone: 12,
      xp: 1000,
      start: null,
      end,
    });
    data.quests = [carried];
    data.questById = new Map([[carried.id, carried]]);
    data.children = new Map();
    const guide = await planRoute(data, {
      character: {
        ...character,
        level: 10,
        zone: 12,
        x: 50,
        y: 50,
        questLog: [{ title: carried.name, questId: carried.id, objectives: [{ text: "Done", done: true }] }],
      },
      preferences: { ...preferences, targetLevel: 11 },
    });
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === carried.id)).toBe(true);
  });

  it("turns in a grey ready quest when the player is at the NPC", async () => {
    const base = dataset();
    const oldQuest = quest({
      id: 2420,
      name: "Old Quest",
      level: 1,
      zone: 12,
      objectives: [{ i: 1, type: "item", target: 1, name: "Old Token", amount: 1, text: null, locations: [] }],
    });
    const data: Dataset = {
      ...base,
      quests: [oldQuest],
      questById: new Map([[oldQuest.id, oldQuest]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: {
        ...character,
        level: 45,
        zone: 12,
        x: 50,
        y: 50,
        questLog: [{ title: oldQuest.name, questId: oldQuest.id, objectives: [{ text: "Old Token", done: true }] }],
      },
      preferences: { ...preferences, targetLevel: 46 },
    });
    expect(guide.steps.some((step) => step.kind === "turnin" && step.questId === oldQuest.id)).toBe(true);
  });
});

describe("city flight routing", () => {
  it("boards a taxi from a city to the next region", async () => {
    const base = dataset();
    const city: Zone = { ...base.zones[0], id: 1638, name: "Thunder Bluff", continent: 1, centerX: 50, centerY: 50 };
    const mulgore: Zone = { ...base.zones[0], id: 215, name: "Mulgore", continent: 1, centerX: 50, centerY: 50 };
    const desolace: Zone = { ...base.zones[0], id: 405, name: "Desolace", continent: 1, centerX: 50, centerY: 50 };
    const desolaceQuest = quest({
      id: 99,
      name: "Desolace Quest",
      level: 10,
      zone: 405,
      xp: 5000,
      start: npc(990, 405, 50, 50, "Giver"),
      end: npc(990, 405, 50, 50, "Giver"),
    });
    const thunderBluff: FlightPoint = { id: 22, name: "Thunder Bluff, Mulgore", zone: 215, x: 39.8, y: 35.69 };
    const shadowprey: FlightPoint = { id: 38, name: "Shadowprey Village, Desolace", zone: 405, x: 21.56, y: 74.04 };
    const flightPoints = [thunderBluff, shadowprey];
    const flightLinks: FlightLink[] = [[22, 38, 530], [38, 22, 530]];
    const flightById = new Map(flightPoints.map((point) => [point.id, point]));
    const flightByZone = new Map<number, FlightPoint[]>();
    for (const point of flightPoints) {
      const list = flightByZone.get(point.zone) ?? [];
      list.push(point);
      flightByZone.set(point.zone, list);
    }
    const flightEdges = new Map<number, { to: number; cost: number }[]>();
    for (const [from, to, cost] of flightLinks) {
      const list = flightEdges.get(from) ?? [];
      list.push({ to, cost });
      flightEdges.set(from, list);
    }
    const zones = [...base.zones, city, mulgore, desolace];
    const data: Dataset = {
      ...base,
      zones,
      quests: [desolaceQuest],
      zoneById: new Map(zones.map((zone) => [zone.id, zone])),
      questById: new Map([[desolaceQuest.id, desolaceQuest]]),
      flightPoints,
      flightLinks,
      flightById,
      flightByZone,
      flightEdges,
      flightTransports: new Map(),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: { ...character, level: 10, zone: 1638, zoneName: "Thunder Bluff", x: 41.3, y: 60.11 },
      preferences: { ...preferences, targetLevel: 11 },
    });
    const fly = guide.steps.find((step) => step.kind === "fly");
    expect(fly?.title).toContain("Shadowprey");
    expect(fly?.detail).toContain("Thunder Bluff");
  });
});

describe("dungeon level gating", () => {
  function dungeonDataset(giverZone = 12) {
    const base = dataset();
    const dungeonQuest = quest({
      id: 200,
      name: "Dungeon Quest",
      level: 13,
      minLevel: 8,
      zone: 12,
      area: 12,
      xp: 1000,
      rewardItems: [{ id: 1, count: 1, choice: false }],
      objectives: [{ i: 1, type: "creature", target: 2001, name: "Boss", amount: 1, text: null, locations: [{ zone: 12, x: 50, y: 50 }] }],
      start: npc(2000, giverZone, 50, 50, "Giver"),
      end: npc(2000, giverZone, 50, 50, "Giver"),
    });
    const dungeon: Dungeon = {
      id: 99,
      name: "Test Dungeon",
      areas: [12],
      levelMin: 8,
      levelMax: 20,
      quests: [dungeonQuest.id],
      entrance: { zone: 12, x: 50, y: 50 },
      map: null,
    };
    const data: Dataset = {
      ...base,
      quests: [dungeonQuest],
      questById: new Map([[dungeonQuest.id, dungeonQuest]]),
      dungeons: [dungeon],
      dungeonById: new Map([[dungeon.id, dungeon]]),
      children: new Map(),
    };
    return { data, dungeon };
  }

  it("waits until the character is close to the dungeon quest level", async () => {
    const { data, dungeon } = dungeonDataset();
    const guide = await planRoute(data, {
      character: { ...character, level: 10, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 11, dungeons: [dungeon.id] },
    });
    expect(guide.steps.some((step) => step.kind === "dungeon")).toBe(false);
  });

  it("credits only dungeon quests still eligible after the previous turn-in crosses a standing gate", async () => {
    const { data, dungeon } = dungeonDataset();
    const first = data.questById.get(200)!;
    first.maxRepGate = [72, 3000];
    first.reputationRewards = [{ faction: 72, amount: 25 }];
    const second = { ...first, id: 201, name: "Second delivery" };
    data.quests.push(second);
    data.questById.set(second.id, second);
    dungeon.quests.push(second.id);
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, reputations: [
        { id: 72, name: "Stormwind", standing: 4, value: 2999, min: 0, max: 3000 },
      ] },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id],
        reputationGoals: [{ factionId: 72, target: "honored" }] },
    });
    const run = guide.steps.find(step => step.kind === "dungeon")!;
    expect(run.questRewards).toHaveLength(1);
    expect(run.xp).toBe(1120);
    expect(guide.steps.filter(step => step.kind === "turnin")).toHaveLength(1);
    expect(guide.summary.reputations[0].earned).toBe(3024);
  });

  it("runs the dungeon once the quest is within one level", async () => {
    const { data, dungeon } = dungeonDataset();
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id] },
    });
    expect(guide.steps.some((step) => step.kind === "dungeon")).toBe(true);
  });

  async function dungeonStopTour(timed = false, withInn = false, exactDungeonStops?: boolean) {
    const { data, dungeon } = dungeonDataset();
    dungeon.entrance = { zone: 12, x: 10, y: 50 };
    const first = data.quests[0];
    data.quests = [[20, 20], [20, 40], [20, 70], [85, 30]].map(([x, y], i) => ({
      ...first, id: 240 + i, name: `Dungeon delivery ${i}`,
      start: npc(700 + i, 12, i ? 90 : 40, 50, "Giver"),
      end: npc(710 + i, 12, x, y, "Collector"),
      timeLimit: timed && i === 0 ? 600 : null,
    }));
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    dungeon.quests = data.quests.map(q => q.id);
    if (withInn) {
      const inn = { id: 610, name: "Westfall", zone: 13, x: 50, y: 50 };
      data.inns.push(inn);
      data.innByZone.set(inn.zone, [inn]);
    }
    return planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id] },
    }, { exactDungeonStops });
  }

  it("visits the far dungeon givers first when that shortens the trip to the entrance", async () => {
    const guide = await dungeonStopTour();
    expect(guide.steps.filter(s => s.kind === "accept").map(s => s.questId)).toEqual([241, 242, 243, 240]);
    expect(guide.steps.find(s => s.kind === "dungeon")?.questRewards).toHaveLength(4);
  });

  it("shortens independent dungeon turn-ins while finishing at the same last collector", async () => {
    const guide = await dungeonStopTour();
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([242, 241, 240, 243]);
  });

  it("keeps the original pickup order for a dungeon with a timed quest", async () => {
    const guide = await dungeonStopTour(true);
    expect(guide.steps.filter(s => s.kind === "accept").map(s => s.questId)).toEqual([240, 241, 242, 243]);
  });

  it("retains the original tour as a search candidate when hearth scheduling can affect the result", async () => {
    const incumbent = await dungeonStopTour(false, true);
    const alternative = await dungeonStopTour(false, true, true);
    expect(incumbent.steps.find(s => s.kind === "accept")?.questId).toBe(240);
    expect(alternative.steps.find(s => s.kind === "accept")?.questId).toBe(241);
    expect(alternative.summary.estimatedMinutes).toBeLessThan(incumbent.summary.estimatedMinutes);
  });

  it("runs a selected dungeon once, even when a later quest becomes available", async () => {
    const base = dataset();
    const first = quest({
      id: 210,
      name: "First Dungeon Quest",
      level: 12,
      minLevel: 8,
      zone: 12,
      area: 12,
      xp: 1000,
      rewardItems: [{ id: 1, count: 1, choice: false }],
      objectives: [{ i: 1, type: "creature", target: 2001, name: "Boss", amount: 1, text: null, locations: [{ zone: 12, x: 50, y: 50 }] }],
      start: npc(3010, 12, 50, 50, "Giver"),
      end: npc(3010, 12, 50, 50, "Giver"),
    });
    const second = quest({
      id: 211,
      name: "Second Dungeon Quest",
      level: 13,
      minLevel: 13,
      zone: 12,
      area: 12,
      xp: 1000,
      rewardItems: [{ id: 1, count: 1, choice: false }],
      objectives: [{ i: 1, type: "creature", target: 2002, name: "Boss", amount: 1, text: null, locations: [{ zone: 12, x: 50, y: 50 }] }],
      start: npc(3011, 12, 50, 50, "Giver"),
      end: npc(3011, 12, 50, 50, "Giver"),
    });
    const dungeon: Dungeon = {
      id: 99,
      name: "Test Dungeon",
      areas: [12],
      levelMin: 8,
      levelMax: 20,
      quests: [first.id, second.id],
      entrance: { zone: 12, x: 50, y: 50 },
      map: null,
    };
    const data: Dataset = {
      ...base,
      quests: [first, second],
      questById: new Map([[first.id, first], [second.id, second]]),
      dungeons: [dungeon],
      dungeonById: new Map([[dungeon.id, dungeon]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 14, dungeons: [dungeon.id] },
    });
    const runs = guide.steps.filter((step) => step.kind === "dungeon");
    expect(runs.length).toBe(1);
    expect(runs[0].detail).toContain("First Dungeon Quest");
    expect(runs[0].detail).not.toContain("Second Dungeon Quest");
  });

  it("runs a required dungeon ahead of a better-scoring quest", async () => {
    const { data, dungeon } = dungeonDataset();
    const dungeonQuest = data.questById.get(200)!;
    const easy = quest({
      id: 230,
      name: "Easy Quest",
      level: 12,
      minLevel: 8,
      zone: 12,
      area: 99,
      xp: 100_000,
      start: npc(4000, 12, 50, 50, "Easy Giver"),
      end: npc(4000, 12, 50, 50, "Easy Giver"),
      objectives: [
        { i: 1, type: "creature", target: 5001, name: "Easy Mob", amount: 1, text: null, locations: [{ zone: 12, x: 50, y: 50 }] },
      ],
    });
    data.quests = [dungeonQuest, easy];
    data.questById = new Map([[dungeonQuest.id, dungeonQuest], [easy.id, easy]]);
    data.children = new Map();
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id], mandatoryDungeons: [dungeon.id] },
    });
    const run = guide.steps.findIndex((step) => step.kind === "dungeon");
    const easyAccept = guide.steps.findIndex((step) => step.kind === "accept" && step.questId === easy.id);
    expect(run).toBeGreaterThanOrEqual(0);
    expect(easyAccept === -1 || run < easyAccept).toBe(true);
    expect(scoreRoute(guide, [dungeon.id]).missingMandatory).toBe(0);
  });

  it("keeps a no-objective breadcrumb out of the dungeon card", async () => {
    const base = dataset();
    const breadcrumb = quest({
      id: 201,
      name: "Breadcrumb",
      level: 12,
      zone: 12,
      area: 12,
      xp: 100,
      start: npc(3000, 12, 50, 50, "Guide"),
      end: npc(3001, 12, 50, 50, "Guide"),
    });
    const real = quest({
      id: 202,
      name: "Real Dungeon Quest",
      level: 12,
      zone: 12,
      area: 12,
      xp: 1000,
      rewardItems: [{ id: 1, count: 1, choice: false }],
      objectives: [{ i: 1, type: "creature", target: 2001, name: "Boss", amount: 1, text: null, locations: [{ zone: 12, x: 50, y: 50 }] }],
      start: npc(3002, 12, 50, 50, "Giver"),
      end: npc(3002, 12, 50, 50, "Giver"),
    });
    const dungeon: Dungeon = {
      id: 99,
      name: "Test Dungeon",
      areas: [12],
      levelMin: 8,
      levelMax: 20,
      quests: [breadcrumb.id, real.id],
      entrance: { zone: 12, x: 50, y: 50 },
      map: null,
    };
    const data: Dataset = {
      ...base,
      quests: [breadcrumb, real],
      questById: new Map([[breadcrumb.id, breadcrumb], [real.id, real]]),
      dungeons: [dungeon],
      dungeonById: new Map([[dungeon.id, dungeon]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id] },
    });
    const run = guide.steps.find((step) => step.kind === "dungeon");
    expect(run?.detail).toContain("Real Dungeon Quest");
    expect(run?.detail).not.toContain("Breadcrumb");
  });

  it("runs a no-objective item-start dungeon quest as a loot pickup", async () => {
    const base = dataset();
    const lootQuest = quest({
      id: 203,
      name: "Boss Drop",
      level: 12,
      zone: 12,
      area: 12,
      xp: 800,
      sourceItem: 5000,
      start: {
        ...npc(3004, 12, 50, 50, "Boss"),
        area: 12,
        locations: [{ zone: 12, x: 50, y: 50, area: 12 }],
      },
      end: {
        ...npc(3005, 12, 50, 50, "Collector"),
        area: 12,
        locations: [{ zone: 12, x: 50, y: 50, area: 12 }],
      },
    });
    const dungeon: Dungeon = {
      id: 100,
      name: "Loot Dungeon",
      areas: [12],
      levelMin: 8,
      levelMax: 20,
      quests: [lootQuest.id],
      entrance: { zone: 12, x: 50, y: 50 },
      map: null,
    };
    const data: Dataset = {
      ...base,
      quests: [lootQuest],
      questById: new Map([[lootQuest.id, lootQuest]]),
      dungeons: [dungeon],
      dungeonById: new Map([[dungeon.id, dungeon]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id] },
    });
    const accept = guide.steps.find((step) => step.kind === "accept" && step.questId === lootQuest.id);
    const run = guide.steps.find((step) => step.kind === "dungeon");
    expect(accept?.title).toBe("Loot: Boss Drop");
    expect(accept?.detail).toContain("Inside Loot Dungeon");
    expect(run?.detail).toContain("Boss Drop");
  });

  it("sends the player to the dungeon quest giver before the run", async () => {
    const { data, dungeon } = dungeonDataset(12);
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13, dungeons: [dungeon.id] },
    });
    const accept = guide.steps.findIndex((step) => step.kind === "accept" && step.questId === 200);
    const run = guide.steps.findIndex((step) => step.kind === "dungeon");
    const turnin = guide.steps.findIndex((step) => step.kind === "turnin" && step.questId === 200);
    expect(accept).toBeGreaterThanOrEqual(0);
    expect(run).toBeGreaterThan(accept);
    expect(turnin).toBeGreaterThan(run);
    expect(guide.steps[accept].zone).toBe(12);
    expect(guide.steps[turnin].zone).toBe(12);
  });
});

describe("quest batching", () => {
  const purchases = [[3829, "Frost Oil", false], [4389, "Gyrochronatom", true]] as const;
  it.each(purchases)("keeps the purchase of item %i (%s) out of a shared kill camp", async (itemId, itemName, hasVendor) => {
    const data = dataset();
    const camp = { zone: 12, x: 50, y: 50, source: "npc", sourceId: 2640, chance: 0.0002 };
    const merchant = { zone: 12, x: 52, y: 51 };
    const city = { ...data.zones[0], id: 1519, name: "Stormwind" };
    data.zones.push(city);
    data.zoneById.set(city.id, city);
    data.items[itemId] = { id: itemId, name: itemName, itemLevel: 40, requiredLevel: 30, crafted: true,
      sources: [{ type: "npc", id: camp.sourceId, chance: camp.chance, locations: [camp] }] };
    if (hasVendor) {
      data.items[itemId].sources.push({ type: "vendor", id: 9985, chance: 0, locations: [merchant] });
      data.npcs["9985"] = { id: 9985, name: "Supplier", subname: null, level: 12, rank: 0,
        zone: merchant.zone, friendly: "AH", locations: [merchant] };
    }
    const kill = quest({ id: 9321, name: "Clear the camp", level: 1, zone: 12, objectives: [
      { i: 1, type: "creature", target: camp.sourceId, name: "Witch Doctor", amount: 2, text: null, locations: [camp] },
    ] });
    const delivery = quest({ id: 9322, name: "Bring supplies", level: 1, zone: 12, objectives: [
      { i: 1, type: "item", target: itemId, name: itemName, amount: 1, text: null, locations: [camp] },
    ] });
    data.quests = [kill, delivery];
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const guide = await planRoute(data, { character: { ...character, zone: 12, x: 50, y: 50 }, preferences });
    const buy = guide.steps.find(s => s.kind === "collect" && s.questId === delivery.id);
    expect(buy?.title).toContain(`Buy ${itemName}`);
    expect(buy?.group).toBeUndefined();
    if (hasVendor) expect([buy?.zone, buy?.x, buy?.y]).toEqual([merchant.zone, merchant.x, merchant.y]);
    const fight = guide.steps.find(s => s.kind === "kill" && s.questId === kill.id);
    expect(fight?.title).toContain("Witch Doctor");
    expect(fight?.title).not.toContain(itemName);
    expect(buy?.xp ?? 0).toBe(0);
  });

  function killReputationFixture(amounts: number[]) {
    const data = dataset();
    data.quests = amounts.map((amount, i) => quest({ id: 9100 + i, name: `Pirates ${i}`, zone: 12, level: 1,
      xp: 300, objectives: [{ i: 1, type: "creature", target: 1563, name: "Pirate", amount, text: null,
        locations: [{ zone: 12, x: 50, y: 50 }] }] }));
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    data.mobReputation = [{ creatureId: 1563, name: "Pirate", minLevel: 1, outdoor: true,
      locations: [{ zone: 12, x: 50, y: 50 }], awards: [
        { faction: 72, amount: 5, maxRank: 3, side: "A" }, { faction: 21, amount: -10, maxRank: 7 },
        { faction: 21, amount: 100, maxRank: 7, side: "H" },
      ] }];
    const request = {
      character: { ...character, zone: 12, reputations: [{ id: 72, name: "Stormwind", value: 2980, standing: 4, min: 0, max: 3000 }] },
      preferences: { ...preferences, targetLevel: 2, reputationGoals: [
        { factionId: 72, target: "friendly" as const }, { factionId: 21, target: "neutral" as const },
      ] },
    };
    return { data, request };
  }

  it("credits only remaining confirmed solo kills and scales awards at the level of each kill", async () => {
    const { data, request } = killReputationFixture([3]);
    request.character.xp = 150;
    request.character.reputations[0].value = 2994;
    request.character.questLog = [{ questId: 9100, title: "Pirates 0", objectives: [{ text: "1/3 Pirates slain", done: false }] }];
    const guide = await planRoute(data, request);
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([3000, -20]);
    expect(guide.steps.some(s => s.title.startsWith("Grind"))).toBe(false);
    expect(guide.steps.find(s => s.kind === "kill")?.title).toContain("×2");
  });

  it("credits overlapping creature kills only once and excludes speculative loot and spell credit", async () => {
    const { data, request } = killReputationFixture([2, 4]);
    data.quests[0].objectives.push(
      { i: 2, type: "item", target: 567, name: "Badge", amount: 6, text: null,
        locations: [{ zone: 12, x: 50, y: 50, source: "npc", sourceId: 1563, chance: 0.1 }] },
      { i: 3, type: "spell", target: 1563, name: "Pirate", amount: 7, text: null, locations: [{ zone: 12, x: 50, y: 50 }] },
    );
    const guide = await planRoute(data, request);
    expect(guide.steps.filter(s => s.kind === "kill")).toHaveLength(1);
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([3000, -40]);
    expect(guide.steps.some(s => s.title.startsWith("Grind"))).toBe(false);
  });

  it("keeps a rank-limited kill in its scored position when polishing local quest order", async () => {
    const { data, request } = killReputationFixture([1]);
    data.meta.xpTable[1] = 1e9;
    data.quests = [94, 6, 86, 14, 78, 22, 70, 30].map((x, i) => {
      const giver = npc(9200 + i, 12, x, 50, "Giver");
      return quest({ id: 9200 + i, name: String(i), start: giver, end: giver, zone: 12, level: 1,
        xp: 10 ** ((8 - i) / 2), objectives: [{ i: 1, type: i === 1 ? "creature" : "talk",
          target: i === 1 ? 1563 : i, amount: 1, text: null, name: String(i), locations: [{ zone: 12, x, y: 70 }] }] });
    });
    data.questById = new Map(data.quests.map(q => [q.id, q]));
    const options = new RouteSearch(1).initial();
    const guide = await planRoute(data, request, options);
    const scored = options.trace!.actions.map(action => Number(action.split("/")[1]));
    const displayed = guide.steps.filter(s => s.kind === "accept").map(s => s.questId);
    expect(new Set(displayed.slice(0, displayed.indexOf(9201)))).toEqual(new Set(scored.slice(0, scored.indexOf(9201))));
  });

  it("counts a shared creature requirement once across different batch waypoints", async () => {
    const { data, request } = killReputationFixture([2, 4]);
    data.quests[1].objectives[0].locations = [{ zone: 12, x: 80, y: 50 }];
    const guide = await planRoute(data, request);
    expect(guide.steps.filter(s => s.kind === "kill")).toHaveLength(2);
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([3000, -40]);
  });
  it("looks ahead to a nearby batch that reaches the level target sooner", async () => {
    const data = dataset();
    const quests = [91, 92, 93].map(id => quest({ id, name: "Report " + id, level: 1, zone: 12,
      xp: id === 91 ? 15000 : 100, objectives: [
        { i: 1, type: "talk", name: "Scout", amount: 1, target: id, text: null,
          locations: [{ zone: 12, x: id === 91 ? 2 : 50, y: 50 }] },
      ],
    }));
    data.quests = quests;
    data.questById = new Map(quests.map(q => [q.id, q]));
    const request = { character: { ...character, zone: 12, x: 50, y: 50 }, preferences: { ...preferences, targetLevel: 2 } };
    const greedy = await planRoute(data, request);
    const preview = await planRoute(data, request, { batchLookahead: "late" });
    expect(greedy.steps.find(s => s.kind === "accept")?.questId).toBe(91);
    expect(preview.steps.filter(s => s.kind === "accept").map(s => s.questId).sort()).toEqual([92, 93]);
    expect(preview.summary.reachedLevel).toBe(2);
    expect(preview.summary.estimatedMinutes).toBeLessThan(greedy.summary.estimatedMinutes);
  });

  it("accepts overlapping quests first and merges their shared work", async () => {
    const base = dataset();
    const cleanup = quest({
      id: 300,
      name: "Camp Cleanup",
      level: 12,
      minLevel: 8,
      zone: 12,
      area: 12,
      xp: 1000,
      start: npc(4000, 12, 50, 50, "Camp Giver"),
      end: npc(4000, 12, 50, 50, "Camp Giver"),
      objectives: [
        { i: 1, type: "creature", target: 5001, name: "Camp Bandit", amount: 10, text: null, locations: [{ zone: 12, x: 50, y: 50 }] },
        { i: 2, type: "creature", target: 5002, name: "Camp Thief", amount: 10, text: null, locations: [{ zone: 12, x: 50, y: 51 }] },
      ],
    });
    const water = quest({
      id: 301,
      name: "Water Run",
      level: 12,
      minLevel: 8,
      zone: 12,
      area: 12,
      xp: 800,
      start: npc(4000, 12, 50, 50, "Camp Giver"),
      end: npc(4000, 12, 50, 50, "Camp Giver"),
      objectives: [
        { i: 1, type: "item", target: 6001, name: "Water Pouch", amount: 5, text: null, locations: [{ zone: 12, x: 50, y: 51, source: "npc", sourceId: 5002, chance: 0.5 }] },
      ],
    });
    const data: Dataset = {
      ...base,
      quests: [cleanup, water],
      questById: new Map([[cleanup.id, cleanup], [water.id, water]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: { ...character, level: 12, zone: 12, x: 50, y: 50 },
      preferences: { ...preferences, targetLevel: 13 },
    });
    const acceptCleanup = guide.steps.findIndex((step) => step.kind === "accept" && step.questId === cleanup.id);
    const acceptWater = guide.steps.findIndex((step) => step.kind === "accept" && step.questId === water.id);
    const merged = guide.steps.findIndex(
      (step) => step.questId === cleanup.id && step.kind === "kill" && Boolean(step.title.includes("Water Pouch")),
    );
    const turninCleanup = guide.steps.findIndex((step) => step.kind === "turnin" && step.questId === cleanup.id);
    const turninWater = guide.steps.findIndex((step) => step.kind === "turnin" && step.questId === water.id);
    expect(acceptCleanup).toBeGreaterThanOrEqual(0);
    expect(acceptWater).toBeGreaterThanOrEqual(0);
    expect(merged).toBeGreaterThan(acceptCleanup);
    expect(merged).toBeGreaterThan(acceptWater);
    expect(guide.steps[merged].title).toContain("Camp Bandit");
    expect(guide.steps[merged].title).toContain("Thief");
    expect(guide.steps[merged].title).toContain("Water Pouch");
    const refs = [
      { questId: 300, index: 1, name: "Camp Bandit" },
      { questId: 300, index: 2, name: "Camp Thief" },
      { questId: 301, index: 1, name: "Water Pouch" },
    ];
    expect(guide.steps[merged].objectiveRefs).toEqual(refs);
    expect(decodeGuide(encodeGuide(guide)).steps[merged].objectiveRefs).toEqual(refs);
    expect(guideToLua([guide], guide.id)).toContain('objectives={{quest=300,index=1,name="Camp Bandit"},{quest=300,index=2,name="Camp Thief"},{quest=301,index=1,name="Water Pouch"}}');
    expect(turninCleanup).toBeGreaterThan(merged);
    expect(turninWater).toBeGreaterThan(merged);
    expect(guide.steps.filter((step) => step.kind === "kill" && step.questId === cleanup.id).length).toBe(1);
  });

  it("marks a batched collect step at a source shared by every objective", async () => {
    const base = dataset();
    const wings = quest({
      id: 600,
      name: "Wings",
      level: 1,
      zone: 12,
      xp: 100,
      start: npc(4000, 12, 20, 20, "Giver"),
      end: npc(4000, 12, 20, 20, "Giver"),
      objectives: [
        {
          i: 1,
          type: "item",
          target: 1,
          name: "Buzzard Wing",
          amount: 4,
          text: null,
          locations: [
            { zone: 12, x: 20, y: 20, source: "npc", sourceId: 100, chance: 1 },
            { zone: 12, x: 50, y: 50, source: "npc", sourceId: 101, chance: 1 },
          ],
        },
      ],
    });
    const gizzards = quest({
      id: 601,
      name: "Gizzards",
      level: 1,
      zone: 12,
      xp: 100,
      start: npc(4000, 12, 20, 20, "Giver"),
      end: npc(4000, 12, 20, 20, "Giver"),
      objectives: [
        {
          i: 1,
          type: "item",
          target: 2,
          name: "Buzzard Gizzard",
          amount: 5,
          text: null,
          locations: [
            { zone: 12, x: 22, y: 20, source: "npc", sourceId: 102, chance: 1 },
            { zone: 12, x: 50, y: 50, source: "npc", sourceId: 101, chance: 1 },
          ],
        },
      ],
    });
    const data: Dataset = {
      ...base,
      quests: [wings, gizzards],
      questById: new Map([[wings.id, wings], [gizzards.id, gizzards]]),
      children: new Map(),
    };
    const guide = await planRoute(data, {
      character: { ...character, zone: 12, x: 20, y: 20 },
      preferences: { ...preferences, targetLevel: 2 },
    });
    const collect = guide.steps.find(
      (step) => step.kind === "collect" && step.title.includes("Buzzard") && (step.questId === wings.id || step.questId === gizzards.id),
    );
    expect(collect).toBeDefined();
    expect(collect!.x).toBe(50);
    expect(collect!.y).toBe(50);
  });
});

describe("reputation goals", () => {
  it("drops a goal that conflicts with an earlier one", () => {
    const factions = new Map<number, FactionInfo>([
      [1, { id: 1, name: "Gelkis", races: 0xff, exclusiveWith: [2] }],
      [2, { id: 2, name: "Magram", races: 0xff, exclusiveWith: [1] }],
      [3, { id: 3, name: "Argent Dawn", races: 0xff, exclusiveWith: [] }],
    ]);
    const goals = [
      { factionId: 1, target: "honored" as const },
      { factionId: 2, target: "honored" as const },
      { factionId: 3, target: "honored" as const },
    ];
    expect(filterExclusiveGoals(goals, factions).map((goal) => goal.factionId)).toEqual([1, 3]);
  });
});

describe("guide strings", () => {
  it("preserves map edges and leaves unavailable waypoint coordinates empty in both addon exports", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    guide.steps[0] = { ...guide.steps[0], x: 0, y: 100 };
    guide.steps[1] = { ...guide.steps[1], x: NaN, y: -1 };
    const [edge, missing] = decodeGuide(encodeGuide(guide)).steps;
    expect([edge.x, edge.y]).toEqual([0, 100]);
    expect([missing.x, missing.y]).toEqual([undefined, undefined]);
    expect(encodeGuideText(guide).split("\n")[2].split("~").slice(4, 6)).toEqual(["", ""]);
    expect(guideToLua([guide], guide.id)).toContain("x=nil, y=nil");
  });

  it("round-trips the compact addon format", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const encoded = encodeGuide(guide);
    const decoded = decodeGuide(encoded);
    expect(decoded.name).toBe(guide.name);
    expect(decoded.steps.length).toBe(guide.steps.length);
    expect(decoded.steps[0].questName).toBe(guide.steps[0].questName);
    expect(decoded.steps[0].title).toBe(guide.steps[0].title);
  });

  it("compresses the addon string and still reads the old plain format", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const plain = encodeGuideText(guide);
    const encoded = encodeGuide(guide);
    expect(encoded.startsWith("WAYZ1:")).toBe(true);
    expect(encoded.length).toBeLessThan(plain.length);
    expect(decodeGuide(plain).steps.length).toBe(guide.steps.length);
  });

  it("matches LibDeflate's printable form", () => {
    expect(encodeForPrint(Uint8Array.from([0, 0, 0]))).toBe("aaaa");
    expect(encodeForPrint(Uint8Array.from([255, 255, 255]))).toBe("))))");
    expect(encodeForPrint(Uint8Array.from([1]))).toBe("ba");
    expect(Array.from(decodeForPrint("ba"))).toEqual([1]);
  });

  it("writes the character into the data addon", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const lua = guideToLua([guide], guide.id);
    expect(lua).toContain('character = { name = "Tester", realm = "" }');
  });

  it("writes NPC targets for nameplate markers", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const accept = guide.steps.find((step) => step.kind === "accept" && step.questId === 1);
    const kill = guide.steps.find((step) => step.kind === "kill" && step.questId === 1);
    const turnin = guide.steps.find((step) => step.kind === "turnin" && step.questId === 1);
    expect(accept).toMatchObject({ npcId: 121, npcName: "Giver" });
    expect(kill).toMatchObject({ npcId: 2, npcName: "Wolf" });
    expect(turnin).toMatchObject({ npcId: 121, npcName: "Giver" });
    expect(guideToLua([guide], guide.id)).toContain('npc=121, npcName="Giver"');
  });

  it("writes quest starter items for item-started quests", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    guide.steps[0] = { ...guide.steps[0], kind: "accept", sourceItem: 278744 };
    const lua = guideToLua([guide], guide.id);
    expect(lua).toContain("item=278744");
    expect(decodeGuide(encodeGuideText(guide)).steps[0].sourceItem).toBe(278744);
  });

  it("exports a saved single-objective index and leaves older batches without precise links usable", async () => {
    const guide = await planRoute(dataset(), { character, preferences });
    const single = { ...guide.steps[0], kind: "collect" as const, questId: 1420, objectiveIndex: 2 };
    guide.steps = [single, { ...single, id: "batch", group: "batch:1" }];
    const plain = encodeGuideText(guide);
    const decoded = decodeGuide(plain).steps;
    expect(decoded[0].objectiveRefs).toEqual([{ questId: 1420, index: 2 }]);
    expect(decoded[1].objectiveRefs).toBeUndefined();
    expect(guideToLua([guide], guide.id).match(/objectives=\{\{quest=1420,index=2\}\}/g)).toHaveLength(1);
    const legacy = plain.split("\n").map((line, i) => i ? line.split("~").slice(0, 16).join("~") : line).join("\n");
    expect(decodeGuide(legacy).steps[0].objectiveRefs).toBeUndefined();
  });

  it("writes off-route item requirements to the data addon", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const lua = guideToLua([guide], guide.id, undefined, { 716: [[2868, 1]] });
    expect(lua).toContain("WayfarerQuestItems = {");
    expect(lua).toContain("[716] = {{2868,1}},");
  });

  it("treats an imported guide file as a new guide with fresh progress", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const imported = guideFromFile(guideToFile(guide));
    expect(imported.id).not.toBe(guide.id);
    expect(imported.name).toBe(guide.name);
    expect(imported.steps.map((step) => step.id)).toEqual(guide.steps.map((step) => step.id));
    expect(createProgress(imported).currentStepId).toBe(imported.steps[0].id);
  });

  it("writes per-quest dungeon rewards to the data addon", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    guide.steps[0] = {
      ...guide.steps[0],
      kind: "dungeon",
      questRewards: [{ id: 7028, name: "Twisted Evils", xp: 10250, money: 12345 }],
    };
    const lua = guideToLua([guide], guide.id);
    expect(lua).toContain('rewards={{id=7028,name="Twisted Evils",xp=10250,money=12345}}');
  });
});

describe("route layout", () => {
  it("scales map coordinates using the same world axes as the extracted flight points", () => {
    const data = dataset();
    data.zones[0].map!.bounds = { map: 0, minX: -300, maxX: 300, minY: -450, maxY: 450 };
    expect(zoneDistance(data, 12, { x: 0, y: 0 }, { x: 100, y: 0 })).toBe(900);
    expect(zoneDistance(data, 12, { x: 0, y: 0 }, { x: 0, y: 100 })).toBe(600);
  });

  it("does not add travel cards for movement inside one zone", async () => {
    const guide: Guide = await planRoute(dataset(), { character, preferences });
    const sameZoneTravel = guide.steps.filter(
      (step, index) => index > 0 && step.kind === "travel" && guide.steps[index - 1].zone === step.zone,
    );
    expect(sameZoneTravel).toEqual([]);
  });
});

describe("character profiles", () => {
  it("reads a pasted addon profile and maps its zone name", () => {
    const profile = parseProfile(
      JSON.stringify({
        name: "Tester",
        race: 1,
        class: 1,
        level: 12,
        xp: 3456,
        zoneName: "Elwynn Forest",
        hearth: "Kargath",
        questsDone: [1],
        questLog: [{ title: "Wolves" }],
        professions: [{ id: 171, name: "Alchemy", skill: 75, max: 150 }],
        reputations: [{ id: 72, name: "Stormwind", standing: 6, value: 1200, min: 0, max: 6000, atWar: false }],
      }),
      dataset(),
    );
    expect(profile.name).toBe("Tester");
    expect(profile.level).toBe(12);
    expect(profile.zone).toBe(12);
    expect(profile.source).toBe("addon");
    expect(profile.hearth).toBe("Kargath");
    expect(profile.questsDone).toContain(1);
    expect(profile.reputations?.[0]).toMatchObject({ id: 72, standing: 6, value: 1200, max: 6000 });
  });
});

describe("xp rules", () => {
  it("penalises grey quests", () => {
    expect(questXpFactor(10, 10)).toBe(1);
    expect(questXpFactor(15, 10)).toBe(0.8);
    expect(questXpFactor(20, 10)).toBe(0.05);
  });
});

describe("faction availability", () => {
  // 77 = Human, Dwarf, Night Elf, Gnome: the Alliance capitals.
  const stormwind = { id: 72, name: "Stormwind", races: 77, exclusiveWith: [] };

  it("hides an enemy capital from the other side", () => {
    expect(factionAvailable(stormwind, 1)).toBe(true);
    expect(factionAvailable(stormwind, 3)).toBe(true);
    expect(factionAvailable(stormwind, 2)).toBe(false);
    expect(factionAvailable(stormwind, 8)).toBe(false);
  });

  it("keeps neutral factions open to everyone", () => {
    expect(factionAvailable({ id: 21, name: "Booty Bay", races: 0xff, exclusiveWith: [] }, 2)).toBe(true);
    expect(factionAvailable({ id: 21, name: "Booty Bay", races: 0, exclusiveWith: [] }, 2)).toBe(true);
  });
});

describe("default dungeons", () => {
  const dungeon = (id: number, name: string, levelMin: number, levelMax: number, quests: number[]): Dungeon => ({
    id,
    name,
    areas: [],
    levelMin,
    levelMax,
    quests,
    entrance: { zone: 12, x: 50, y: 50 },
    map: null,
  });

  const wc = dungeon(718, "Wailing Caverns", 16, 26, [1]);
  const sm = dungeon(796, "Scarlet Monastery", 33, 42, [2]);
  const zg = dungeon(1977, "Zul'Gurub", 60, 60, [3]);
  const withDungeons: Dataset = { ...dataset(), dungeons: [wc, sm, zg] };

  it("keeps dungeons the character has not outleveled", () => {
    expect(defaultDungeons(withDungeons, { ...character, level: 42 })).toEqual([796, 1977]);
  });

  it("keeps a dungeon on its top level and drops it one level later", () => {
    expect(defaultDungeons(withDungeons, { ...character, level: 26 })).toContain(718);
    expect(defaultDungeons(withDungeons, { ...character, level: 27 })).not.toContain(718);
  });

  it("drops dungeons whose quests are for another class", () => {
    const warriorOnly = quest({ id: 9, name: "Only Warriors", level: 10, zone: 12, classes: 1 });
    const base = dataset();
    const withQuest: Dataset = {
      ...base,
      quests: [...base.quests, warriorOnly],
      questById: new Map([...base.questById, [9, warriorOnly]]),
      dungeons: [dungeon(1, "Warrior Hall", 10, 20, [9])],
    };
    expect(defaultDungeons(withQuest, { ...character, level: 10 })).toEqual([1]);
    expect(defaultDungeons(withQuest, { ...character, level: 10, class: 8 })).toEqual([]);
  });
});

describe("generated quest data repairs", () => {
  function patchedQuest(partial: Partial<Quest> & Pick<Quest, "id" | "name" | "level" | "zone">): Quest {
    const base = dataset();
    const input = quest({ ...partial, start: null, end: null });
    return applyCommonQuestOverrides({
      ...base,
      quests: [input],
      questById: new Map([[input.id, input]]),
    }).questById.get(input.id)!;
  }

  it("fills a Duskwood mission start and turn-in", () => {
    const repaired = patchedQuest({ id: 81730, name: "Duskwood Mission I: Defeat Worgen", level: 20, zone: 10 });
    expect(repaired.start?.name).toBe("Field Captain Palandar");
    expect(repaired.end?.name).toBe("Field Captain Palandar");
    expect(repaired.start?.zone).toBe(10);
    expect(repaired.end?.x).toBeCloseTo(45.4, 1);
  });

  it("turns a WANTED poster into an object start", () => {
    const repaired = patchedQuest({ id: 92858, name: "WANTED: Ohk'zi", level: 43, zone: 357 });
    expect(repaired.start?.type).toBe("object");
    expect(repaired.start?.name).toBe("WANTED!");
    expect(repaired.end?.name).toBe("Latronicus Moonspear");
  });

  it("keeps the hand-written Mirage Mirror faction split", () => {
    const override = QUEST_OVERRIDES[97821];
    expect(override?.common?.sourceItem).toBe(278744);
    expect(override?.common?.start?.locations?.length).toBe(37);
    expect(override?.alliance?.end?.name).toBe("Dorgaron");
    expect(override?.horde?.end?.name).toBe("Mus'hale");
  });
});

describe("prerequisites for end-of-route reputation rewards", () => {
  const stage = (id: number, fields: Partial<Quest> = {}) =>
    quest({ id, name: `Stage ${id}`, zone: 12, level: 40, ...fields });
  const reward = (id: number, fields: Partial<Quest> = {}) =>
    stage(id, { reputationRewards: [{ faction: 72, amount: 3000 }], ...fields });

  async function plan(quests: Quest[], prefs: Partial<PlanPreferences> = {}, delivery?: Dataset["repeatables"][number]) {
    const data = dataset();
    data.quests = quests;
    data.questById = new Map(quests.map(q => [q.id, q]));
    data.children.clear();
    if (delivery) data.repeatables.push(delivery);
    return planRoute(data, { character: { ...character, level: 60, zone: 12 }, preferences: {
      ...preferences, targetLevel: 60, reputationGoals: [{ factionId: 72, target: "friendly" }], ...prefs,
    } });
  }

  it("completes both zero-reward precursors before their faction quest", async () => {
    const guide = await plan([reward(5049, { preAny: [5023] }), stage(5023, { preAny: [5021], zone: 13 }), stage(5021)]);
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([5021, 5023, 5049]);
    expect(guide.steps.some(s => s.kind === "travel" && s.zone === 13)).toBe(true);
    expect(guide.summary.reputations[0].earned).toBe(3000);
  });

  it("tries another prerequisite when the first choice blocks another required quest", async () => {
    const guide = await plan([reward(904, { preAll: [902, 903] }), stage(902, { preAny: [900, 901] }),
      stage(900, { exclusive: [903] }), stage(901), stage(903)]);
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([901, 902, 903, 904]);
  });

  it("leaves no speculative steps for cyclic, excluded, timed-out, or unlocated prerequisites", async () => {
    const guide = await plan([reward(819, { preAll: [810], preAny: [811, 812, 813, 814, 815] }), stage(810),
      stage(811, { preAll: [819] }), stage(812, { zone: 13 }), stage(813, { timeLimit: 1 }), stage(814, { end: null }),
      stage(815, { objectives: [{ i: 1, type: "item", target: 7, name: "Missing item", amount: 1, text: null, locations: [] }] })],
      { excludedZones: [13] });
    expect(guide.steps.filter(s => s.questId != null)).toEqual([]);
    expect(guide.summary.reputations[0].earned).toBe(0);
  });

  it("satisfies the separate quest and delivery requirements before accepting the repeatable reward", async () => {
    const q = stage(924, { preAll: [920], preAny: [921] });
    const guide = await plan([q, stage(920), stage(921), stage(922), stage(923)], {}, {
      id: q.id, name: q.name, minLevel: 1, schedule: "once", maxTurnInsPerReset: 1, requiredItems: [],
      start: q.start, end: q.end, preAll: [922], preAny: [923], rewards: [{ faction: 72, amount: 3000 }],
    });
    expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId).sort()).toEqual([920, 921, 922, 923]);
    expect(guide.steps.at(-1)?.title).toBe("Turn in Stage 924");
    expect(guide.summary.reputations[0].earned).toBe(3000);
  });
});

it("acquires only the remaining items on a partially completed carried quest", async () => {
  const data = dataset();
  const names = ["Frost Oil", "Crystal", "Shard", "Dust", "Cloth"];
  const carried = quest({ id: 9340, name: "Gather supplies", level: 1, zone: 12, xp: 500,
    objectives: names.map((name, index) => ({ i: index + 1, type: "item", target: 9341 + index,
      name, amount: index === 0 ? 1 : 5, text: null, locations: [{ zone: 12, x: 51 + index, y: 52 }] })) });
  data.quests = [carried];
  data.questById = new Map([[carried.id, carried]]);
  const guide = await planRoute(data, { character: { ...character, zone: 12, questLog: [{
    questId: carried.id, title: carried.name, objectives: [
      { text: "Frost Oil", done: true }, { text: "Crystal: 3 / 5", done: false },
      { text: "Shard: 5/5", done: false }, { text: "Dust: 2/8", done: false },
    ],
  }] }, preferences: { ...preferences, targetLevel: 2 } });
  expect(guide.steps.filter(s => s.kind === "collect").map(s => [s.objectiveIndex, s.title]))
    .toEqual([[2, "Collect Crystal ×2"], [4, "Collect Dust ×5"], [5, "Collect Cloth ×5"]]);
  expect(guide.steps.some(s => s.kind === "turnin" && s.questId === carried.id)).toBe(true);
});


