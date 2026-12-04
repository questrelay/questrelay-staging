import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { eligibleItemLocations, questStarterObjective } from "./combat";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("routes the Darnassus dwarf priest referral to Laurena in Stormwind", async () => {
  const q = world.questById.get(5640)!;
  const data = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(3, 5, 10), zone: 1657, x: q.start!.x!, y: q.start!.y! };
  const guide = await planRoute(data, { character, preferences: defaultPreferences(11) });
  expect(guide.steps.find(s => s.questId === q.id && s.kind === "turnin")).toMatchObject({ zone: 1519, npcId: 376 });
  expect(q.objectivesText).toMatch(/Laurena/);
});

it("prices the Shadow Hold disguise as a three-potion lot and distinguishes it from the stardust purchase", () => {
  expect(world.items[18802]).toMatchObject({ vendorPackSize: 3, vendorLotCopper: 60000, auctionRestricted: true });
  expect(world.items[18687].vendorLotCopper).toBe(1500000);
  const quest = world.questById.get(7623)!;
  expect(quest.unresolvedRequirements).toBeUndefined();
  expect(quest.objectives[0]).toMatchObject({ type: "use", exchangeInput: { id: 18802, perItem: 1,
    locations: [expect.objectContaining({ source: "vendor", sourceId: 14437, zone: 46 })] },
    locations: [expect.objectContaining({ zone: 361, x: 35.4, y: 58.9 })] });
});

it("offers the Vessel through Demitrian's dialogue only when carrying either Binding", () => {
  const q = world.questById.get(7785)!;
  expect(questStarterObjective(q, new Map())?.locations).toEqual([]);
  for (const binding of [18563, 18564]) {
    expect(questStarterObjective(q, new Map([[binding, 1]]))?.locations).toEqual([
      expect.objectContaining({ source: "dialogue", sourceId: 14347, zone: 1377 }),
    ]);
  }
  expect(world.questById.get(7787)?.start?.locations).toEqual([]);
});

// The production quests are level-60 class mount errands. Exercise their
// pickup and work paths one level earlier so the leveling policy ranks them.
async function shadowHoldRoute(id: number, overrides: Partial<CharacterProfile>) {
  const real = world.questById.get(id)!;
  const quest = { ...real, level: 59, minLevel: 59 };
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 9, 59), zone: 361, x: 35.4, y: 58.9,
    questsDone: [...quest.preAny, ...quest.preAll], bagItems: {}, ...overrides };
  return (await planRoute(data, { character, preferences: defaultPreferences(60) })).steps.filter(s => s.questId === id);
}

it("buys a disguise before entering Shadow Hold for Ulathek, even for a resumed heart delivery", async () => {
  expect((await shadowHoldRoute(7624, { moneyCopper: 59999 })).some(s => s.kind === "turnin")).toBe(false);
  const fresh = await shadowHoldRoute(7624, { moneyCopper: 60000 });
  expect(fresh.map(s => s.kind)).toEqual(expect.arrayContaining(["accept", "collect", "use", "turnin"]));
  expect(fresh.findIndex(s => s.sourceItem === 18802)).toBeLessThan(fresh.findIndex(s => s.kind === "accept"));
  for (const id of [7623, 7624]) {
    const questLog = [{ questId: id, title: world.questById.get(id)!.name, readyForTurnIn: true }];
    const bagItems = { 18719: 1 };
    expect((await shadowHoldRoute(id, { questLog, bagItems, moneyCopper: 0 })).some(s => s.kind === "turnin")).toBe(false);
    const ready = await shadowHoldRoute(id, { questLog, bagItems, moneyCopper: 60000 });
    expect(ready.find(s => s.shoppingItem?.id === 18802)).toMatchObject({ npcId: 14437, vendorCopper: 60000 });
    expect(ready.at(-1)).toMatchObject({ kind: "turnin", npcId: 9516 });
  }
});

it("opens only Ur'dan's quest purchase when the disguise and stardust are funded", async () => {
  const dust = world.questById.get(7625)!.objectives[0];
  expect(eligibleItemLocations(world, { ...dust, disguisedVendor: undefined }, 60, "solo", 60, 1, [])).toEqual([]);
  const stock = { 18802: 1 };
  expect((await shadowHoldRoute(7625, { moneyCopper: 1499999, bagItems: stock })).some(s => s.kind === "turnin")).toBe(false);
  expect((await shadowHoldRoute(7625, { moneyCopper: 1559999 })).some(s => s.kind === "turnin")).toBe(false);
  const fresh = await shadowHoldRoute(7625, { moneyCopper: 1500000, bagItems: stock });
  expect(fresh.find(s => s.shoppingItem?.id === 18687)).toMatchObject({ npcId: 14522, vendorCopper: 1500000 });
  expect(fresh.at(-1)).toMatchObject({ kind: "turnin", npcId: 14437 });
  const questLog = [{ questId: 7625, title: "Xorothian Stardust", readyForTurnIn: false }];
  const resumed = await shadowHoldRoute(7625, { questLog, moneyCopper: 1560000 });
  expect(resumed.filter(s => s.vendorCopper).map(s => s.npcId)).toEqual([14437, 14522]);
  const ready = await shadowHoldRoute(7625, { questLog: [{ ...questLog[0], readyForTurnIn: true }], bagItems: { 18687: 1 }, moneyCopper: 0 });
  expect(ready.map(s => s.kind)).toEqual(["turnin"]);
});

it("uses a single potion lot at the start and reuses the active disguise through the three quests", async () => {
  const quests = [7623, 7624, 7625].map(id => ({ ...world.questById.get(id)!, level: 59, minLevel: 59 }));
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(1, 9, 59), zone: 46, x: 12.44, y: 31.63, bagItems: {}, moneyCopper: 1560000 };
  const { steps } = await planRoute(data, { character, preferences: defaultPreferences(60) });
  expect(steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([7623, 7624, 7625]);
  expect(steps.filter(s => s.shoppingItem?.id === 18802).map(s => s.npcId)).toEqual([14437]);
  expect(steps.filter(s => s.kind === "use" && s.sourceItem === 18802)).toHaveLength(1);
});
