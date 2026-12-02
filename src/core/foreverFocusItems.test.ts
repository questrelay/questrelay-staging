import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { decodeGuide, encodeGuide, guideToLua } from "./addon";
import { applyProfile, createProgress, emptyCharacter, defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function replay(id: number, race: number, level: number, profile: Partial<CharacterProfile> = {}) {
  const q = world.questById.get(id)!;
  const data = { ...world, quests: [q], questById: new Map([[id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(race, 1, level), zone: q.start!.zone!, x: q.start!.x!, y: q.start!.y!,
    questsDone: [...q.preAny, ...q.preAll], ...profile };
  const guide = await planRoute(data, { character, preferences: defaultPreferences(Math.min(60, level + 1)) });
  return decodeGuide(encodeGuide(guide)).steps.filter(s => s.questId === id);
}

it("shows the supplied phial and its moonwell in the exported night elf route", async () => {
  const steps = await replay(921, 4, 5);
  expect(steps.find(s => s.title.includes("Shadowglen Moonwell"))).toMatchObject({
    title: "Fill the Crystal Phial at the Shadowglen Moonwell", zone: 141, x: 59.95, y: 33.05,
    objectiveRefs: [{ questId: 921, index: 1, name: "Filled Crystal Phial" }],
  });
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("places four Sentinel Owls with the supplied pendant and resumes only the unfinished locations", async () => {
  const id = 98067;
  const steps = await replay(id, 4, 11);
  const placements = steps.filter(s => s.kind === "use");
  expect(placements.map(s => s.title).sort()).toEqual([
    "Place a Sentinel Owl at the Cenarion Hold depths entrance", "Place a Sentinel Owl at the City Gate",
    "Place a Sentinel Owl at the Craftsman's Terrace Inn", "Place a Sentinel Owl at the Darnassus Bank",
  ]);
  expect(placements.every(s => s.zone === 1657 && !s.xp)).toBe(true);
  const entry = { title: "Eyes of the Sentinels", questId: id, objectives: [
    { text: "City Gate: 1/1", done: true }, { text: "Craftsman's Terrace Inn: 0/1", done: false },
  ] };
  const carried = await replay(id, 4, 11, { questLog: [entry], bagItems: { 279378: 1 } });
  expect(carried.filter(s => s.kind === "use")).toHaveLength(3);
  expect(carried.some(s => s.title.includes("City Gate"))).toBe(false);
  expect((await replay(id, 4, 11, { questLog: [entry], bagItems: {} })).some(s => s.kind === "turnin")).toBe(false);
});

it("visits the secluded house before examining the dead turncoat without farming quest credit NPCs", async () => {
  const steps = await replay(92643, 4, 14);
  const actions = steps.filter(s => s.objectiveRefs?.length);
  expect(actions.map(s => [s.kind, s.zone, s.x, s.y])).toEqual([
    ["explore", 16593, 56.16, 60.59], ["use", 16593, 56.04, 58.77],
  ]);
  expect(actions.every(s => !s.xp && !s.title.includes("KILL CREDIT"))).toBe(true);
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it.each([[5801, 1], [5802, 2]])("prepares two Thorium Bars before using the mold for quest %i", async (id, race) => {
  const q = world.questById.get(id)!;
  const log = { questLog: [{ title: q.name, questId: id, readyForTurnIn: false }] };
  const steps = await replay(id, race, 58, { ...log, bagItems: { 14644: 1, 12359: 1 } });
  const material = steps.findIndex(s => s.shoppingItem?.id === 12359);
  expect(material, JSON.stringify(steps.map(s => [s.kind, s.title, s.shoppingItem]))).toBeGreaterThanOrEqual(0);
  expect(steps[material].shoppingItem?.bagTarget).toBe(2);
  const forge = steps.findIndex(s => s.title.includes("Skeleton Key Mold"));
  expect(forge).toBeGreaterThan(material);
  expect(steps[forge]).toMatchObject({ zone: 490, x: 48.86, y: 47.01 });
  expect(steps.at(-1)?.kind).toBe("turnin");
  expect((await replay(id, race, 58, { ...log, bagItems: { 12359: 2 } })).some(s => s.kind === "turnin")).toBe(false);
  expect((await replay(id, race, 58, { ...log, bagItems: { 14645: 1 } })).map(s => s.kind)).toContain("turnin");
});

it("opens Cuely's box once and fills each numbered vial at its own tide pool", async () => {
  const steps = await replay(3568, 2, 52);
  const open = steps.filter(s => s.title === "Open Box of Empty Vials");
  expect(open).toHaveLength(1);
  expect(open[0].shoppingItem).toMatchObject({ id: 10687, bagTarget: 1,
    bundleItems: [10687, 10688, 10689, 10690].map(id => ({ id, count: 1, result: id + 4 })) });
  const fills = steps.filter(s => s.title.startsWith("Fill Empty Vial"));
  expect(fills.map(s => [s.objectiveRefs?.[0].index, s.zone, s.x, s.y])).toEqual([
    [1, 16, 47.98, 61.03], [2, 16, 47.84, 51.39], [3, 16, 48.65, 48.5], [4, 16, 47.39, 46.2],
  ]);
  expect(steps.indexOf(open[0])).toBeLessThan(steps.indexOf(fills[0]));
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("resumes an opened box with mixed empty and filled vials, and detects a missing vial", async () => {
  const log = { questLog: [{ title: "Seeping Corruption", questId: 3568, readyForTurnIn: false }] };
  const bags = { 10691: 1, 10692: 1, 10689: 1, 10690: 1 };
  const resumed = await replay(3568, 2, 52, { ...log, bagItems: bags });
  expect(resumed.some(s => s.title.startsWith("Open"))).toBe(false);
  expect(resumed.filter(s => s.title.startsWith("Fill Empty Vial")).map(s => s.objectiveRefs?.[0].index)).toEqual([3, 4]);
  expect(resumed.at(-1)?.kind).toBe("turnin");
  const missing = await replay(3568, 2, 52, { ...log, bagItems: { ...bags, 10690: 0 } });
  expect(missing.some(s => s.kind === "turnin")).toBe(false);
});

it("requires ordinary slots for the four different vials while the loot box is still carried", async () => {
  const questLog = [{ title: "Seeping Corruption", questId: 3568 }];
  for (const [profile, feasible] of [
    [{ bagItems: {}, bagFreeSlots: 2 }, false],
    [{ bagItems: {}, bagFreeSlots: 4 }, false],
    [{ bagItems: {}, bagFreeSlots: 5 }, true],
    [{ questLog, bagItems: { 10695: 1 }, bagFreeSlots: 3 }, false],
    [{ questLog, bagItems: { 10695: 1 }, bagFreeSlots: 4 }, true],
  ] as [Partial<CharacterProfile>, boolean][]) {
    const steps = await replay(3568, 2, 52, profile);
    expect(steps.some(step => step.title === "Open Box of Empty Vials"), JSON.stringify(profile)).toBe(feasible);
    expect(steps.some(step => step.kind === "turnin")).toBe(feasible);
  }
});

it.each([1, 2])("checks the three different quest items from A Small Pack for race %i", async race => {
  const questLog = [{ questId: 3845, title: "It's a Secret to Everybody" }];
  for (const [profile, feasible] of [
    [{ bagItems: {}, bagFreeSlots: 3 }, false],
    [{ bagItems: {}, bagFreeSlots: 4 }, true],
    [{ questLog, bagItems: { 11107: 1, 11104: 1 }, bagFreeSlots: 1 }, false],
    [{ questLog, bagItems: { 11107: 1, 11104: 1 }, bagFreeSlots: 2 }, true],
    [{ questLog, bagItems: { 11104: 1, 11105: 1, 11106: 1 }, bagFreeSlots: 0 }, true],
  ] as [Partial<CharacterProfile>, boolean][]) {
    const steps = await replay(3845, race, 52, profile);
    expect(steps.some(step => step.kind === "turnin"), JSON.stringify(profile)).toBe(feasible);
  }
});

it("reuses carried and already filled vials before looting the rest of a box", async () => {
  const profile = { questLog: [{ title: "Seeping Corruption", questId: 3568 }], bagFreeSlots: 2,
    bagItems: { 10695: 1, 10687: 1, 10692: 1 } };
  const steps = await replay(3568, 2, 52, profile);
  expect(steps.find(s => s.title === "Open Box of Empty Vials")?.shoppingItem).toMatchObject({ id: 10689, bagTarget: 1,
    bundleItems: [{ id: 10689, count: 1, result: 10693 }, { id: 10690, count: 1, result: 10694 }] });
  expect(steps.at(-1)?.kind).toBe("turnin");
  expect(await replay(3568, 2, 52, { ...profile, bagFreeSlots: 1 })).toHaveLength(0);
});

it("counts only the quest molt from the Hoard, with or without spare room for the other loot", async () => {
  for (const race of [1, 2]) {
    const character = { bagItems: { 10569: 1 }, questLog: [{ questId: 4022, title: "A Taste of Flame" }] };
    for (const [free, feasible] of [[0, false], [1, true]] as const) {
      const steps = await replay(4022, race, 54, { ...character, bagFreeSlots: free });
      expect(steps.some(s => s.kind === "turnin")).toBe(feasible);
    }
  }
});

it("reserves the paladin's satchel, scryer and barding on a full-catalog Scholomance route", async () => {
  const quest = world.questById.get(7647)!;
  const chain = new Set([quest.id]);
  for (const id of chain) for (const child of world.children.get(id) ?? []) chain.add(child);
  const recent = { ...emptyCharacter(1, 2, 60), zone: quest.start!.zone!, x: quest.start!.x!, y: quest.start!.y!,
    questsDone: world.quests.filter(q => !chain.has(q.id)).map(q => q.id) };
  const preferences = { ...defaultPreferences(60), dungeons: [2057], mandatoryDungeons: [2057] };
  for (const [bags, feasible] of [
    [{ bagFreeSlots: 2, bagItems: {} }, false],
    [{ bagFreeSlots: 3, bagItems: {} }, true],
    [{ bagFreeSlots: 1, bagItems: { 18804: 1 }, questLog: [{ questId: 7647, title: quest.name }] }, false],
    [{ bagFreeSlots: 1, bagItems: { 18804: 1, 18746: 1 }, questLog: [{ questId: 7647, title: quest.name }] }, true],
  ] as [Partial<CharacterProfile>, boolean][]) {
    const route = await planRoute(world, { character: { ...recent, ...bags }, preferences }, { background: true });
    expect(route.steps.some(s => s.questRewards?.some(r => r.id === quest.id))).toBe(feasible);
    expect(route.steps.some(s => s.kind === "turnin" && s.questId === quest.id)).toBe(feasible);
  }
});

it("syncs every vial from a real clipboard, file or older box step, including filled vials", async () => {
  const quest = world.questById.get(3568)!;
  const character = { ...emptyCharacter(2, 1, 52), source: "addon" as const, zone: quest.start!.zone!,
    x: quest.start!.x!, y: quest.start!.y!, questLog: [{ title: quest.name, questId: quest.id }], bagItems: { 10695: 1 } };
  const catalog = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), repeatables: [], mobReputation: [], dungeons: [] };
  const guide = await planRoute(catalog, { character, preferences: defaultPreferences(53) });
  const step = guide.steps.find(s => s.title === "Open Box of Empty Vials")!;
  expect(guideToLua([guide], guide.id)).toContain("bundleItems={{id=10687,count=1,result=10691},{id=10688,count=1,result=10692},{id=10689,count=1,result=10693},{id=10690,count=1,result=10694}}");
  const legacy = { ...step, shoppingItem: { id: 10687, bagTarget: 1 } };
  for (const open of [step, legacy]) {
    const focused = { ...guide, steps: [open] };
    const p = createProgress(focused);
    const partial = applyProfile(catalog, focused, p, { ...character, bagItems: { 10687: 4, 10692: 1, 10689: 1 } });
    expect(partial.currentStepId).toBe(open.id);
    const done = applyProfile(catalog, focused, partial, { ...character, bagItems: { 10687: 1, 10692: 1, 10689: 1, 10694: 1 } });
    expect(done.completed).toContain(open.id);
    expect(applyProfile(catalog, focused, done, { ...character, bagItems: {} }).completed).toContain(open.id);
  }
});
