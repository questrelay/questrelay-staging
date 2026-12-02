import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { PlannerQuestIndex } from "./plannerIndex";
import { validateRoute } from "./routeValidation";
import type { Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

const kit = { 18629: 1, 18663: 1, 18670: 1, 6265: 10, 18249: 1 };

async function dreadsteed(wing: number, bags: Record<number, number>, options: {
  race?: number; ready?: boolean; pickup?: boolean; full?: boolean; moneyCopper?: number; bagFreeSlots?: number; includeClassQuests?: boolean;
} = {}) {
  const quest = data.questById.get(7631)!;
  const scope = options.full ? data : { ...data, quests: [quest], questById: new Map([[quest.id, quest]]),
    children: new Map(), dungeons: data.dungeons.map(d => ({ ...d, quests: d.quests.filter(id => id === quest.id) })),
    repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(options.race ?? 1, 9, 60), zone: 46, x: 12.69, y: 31.64,
    bagItems: bags, bagFreeSlots: options.bagFreeSlots, moneyCopper: options.moneyCopper, questsDone: options.pickup ? [7629, 7630] : [],
    questLog: options.pickup ? [] : [{ questId: quest.id, title: quest.name, readyForTurnIn: options.ready }] };
  const run = wing ? [wing] : [];
  return planRoute(scope, { character, preferences: { ...defaultPreferences(60), includeClassQuests: options.includeClassQuests ?? true,
    dungeons: run, mandatoryDungeons: run } }, { background: true });
}

it.each([[10025, 1], [10023, 2], [2557, 5]])("runs the Dreadsteed ritual with the carried kit in Dire Maul selection %i", async (wing, race) => {
  const guide = await dreadsteed(wing, kit, { race });
  const entry = guide.steps.findIndex(s => s.kind === "dungeon" && s.questRewards?.some(r => r.id === 7631));
  expect(entry).toBeGreaterThanOrEqual(0);
  expect(guide.steps[entry].detail).toMatch(/Immol'thar.*J'eevee's Jar.*Black Lodestone.*Xorothian Glyphs/i);
  expect(guide.steps.slice(entry + 1)).toContainEqual(expect.objectContaining({ kind: "turnin", questId: 7631, npcId: 14504 }));
  expect(decodeGuide(encodeGuide(guide)).steps[entry].detail).toContain("Xorothian Glyphs");
  expect(guide.steps.filter(s => s.questId === 7631).some(s => (s.xp ?? 0) > 0)).toBe(false);
});

it("keeps an unconfirmed ritual out, while accepting party-earned live completion", async () => {
  for (const id of [18629, 18663, 18670]) {
    const bags = { ...kit }; delete bags[id as keyof typeof bags];
    const guide = await dreadsteed(10025, bags);
    expect(guide.steps.some(s => s.kind === "turnin" && s.questId === 7631)).toBe(false);
  }
  for (const [wing, enabled] of [[0, true], [10022, true], [10027, true], [10025, false]] as const) {
    const guide = await dreadsteed(wing, kit, { includeClassQuests: enabled });
    expect(guide.steps.some(s => s.kind === "turnin" && s.questId === 7631)).toBe(false);
  }
  const done = await dreadsteed(10025, {}, { ready: true });
  expect(done.steps.some(s => s.kind === "turnin" && s.questId === 7631)).toBe(true);
  expect(done.steps.some(s => s.kind === "dungeon" && s.questRewards?.some(q => q.id === 7631))).toBe(false);
});

it("accepts the final quest from Mor'zul and turns it in to the summoned spirit in a full-catalog run", async () => {
  expect(data.questById.get(7631)).toMatchObject({ itemOnAccept: 18818, rewardSpell: 23161 });
  const guide = await dreadsteed(10025, kit, { full: true, pickup: true, race: 2 });
  const accept = guide.steps.findIndex(s => s.kind === "accept" && s.questId === 7631 && s.npcId === 14436);
  const ritual = guide.steps.findIndex(s => s.kind === "dungeon" && s.questRewards?.some(q => q.id === 7631));
  const handin = guide.steps.findIndex(s => s.kind === "turnin" && s.questId === 7631);
  expect(accept).toBeGreaterThanOrEqual(0);
  expect(ritual).toBeGreaterThan(accept);
  expect(handin).toBeGreaterThan(ritual);
});

it("buys only missing ritual tools after the offer opens, before boarding for the dungeon", async () => {
  for (const [bags, moneyCopper, ids] of [
    [{ 6265: 10, 18249: 1 }, 2500000, [18663, 18629, 18670]],
    [{ 18663: 1, 18629: 1, 6265: 10 }, 500000, [18670]],
  ] as [Record<number, number>, number, number[]][]) {
    const guide = await dreadsteed(10025, bags, { pickup: true, moneyCopper });
    const accept = guide.steps.findIndex(s => s.kind === "accept" && s.questId === 7631);
    const purchases = guide.steps.filter(s => s.shoppingItem && ids.includes(s.shoppingItem.id));
    expect(purchases.map(s => s.shoppingItem!.id)).toEqual(ids);
    expect(purchases.every(s => s.npcId === 14437 && s.zone === 46 && s.shoppingItem?.bagTarget === 1)).toBe(true);
    const dungeon = guide.steps.findIndex(s => s.kind === "dungeon" && s.questRewards?.some(q => q.id === 7631));
    expect(purchases.reduce((spent, s) => spent + (s.vendorCopper ?? 0), 0)).toBe(moneyCopper);
    expect(guide.steps.slice(0, dungeon + 1).some(s => (s.fareCopper ?? 0) > 0)).toBe(false);
    for (const purchase of purchases) {
      expect(guide.steps.indexOf(purchase)).toBeGreaterThan(accept);
      expect(guide.steps.indexOf(purchase)).toBeLessThan(dungeon);
      expect(purchase.detail).toMatch(/before vendor discounts/i);
    }
    expect(guide.steps.some(s => s.kind === "turnin" && s.questId === 7631)).toBe(true);
    const short = await dreadsteed(10025, bags, { moneyCopper: moneyCopper - 1 });
    expect(short.steps.some(s => s.questId === 7631 && (s.kind === "turnin" || s.shoppingItem))).toBe(false);
  }
});

it("rejects a dungeon payout when a required purchase has been removed from the route", async () => {
  const guide = await dreadsteed(10025, {}, { pickup: true, moneyCopper: 2500000 });
  const character = { ...emptyCharacter(1, 9, 60), questsDone: [7629, 7630], bagItems: {}, moneyCopper: 2500000 };
  const index = new PlannerQuestIndex(data, { character, preferences: guide.preferences });
  expect(validateRoute(data, character, index, guide.steps, new Map())).toBeUndefined();
  const missing = guide.steps.filter(s => s.shoppingItem?.id !== 18670);
  expect(validateRoute(data, character, index, missing, new Map())).toMatch(/ritual tools are missing/);
});

it("reserves a slot per missing personal ritual tool plus the item issued on pickup", async () => {
  for (const race of [1, 2]) {
    for (const pickup of [false, true]) {
      const enough = pickup ? 4 : 3;
      for (const slots of [0, enough - 1, enough]) {
        const guide = await dreadsteed(10025, {}, { race, pickup, bagFreeSlots: slots, moneyCopper: 2500000 });
        expect(guide.steps.some(s => s.questId === 7631 && s.kind === "turnin")).toBe(slots === enough);
      }
    }
    const carried = await dreadsteed(10025, kit, { race, bagFreeSlots: 0 });
    expect(carried.steps.some(s => s.questId === 7631 && s.kind === "turnin")).toBe(true);
  }
});
