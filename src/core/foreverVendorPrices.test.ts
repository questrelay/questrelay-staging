import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { vendorPurchaseCopper } from "./combat";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function purchase(questId: number, race: number, npcId: number, moneyCopper: number | undefined, bags: Record<number, number>,
  professions: CharacterProfile["professions"] = [], reputations: CharacterProfile["reputations"] = []) {
  const quest = world.questById.get(questId)!;
  const level = Math.max(quest.level, 10);
  const data = { ...world, quests: [quest], questById: new Map([[questId, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const { zone, x, y } = world.npcs[npcId].locations![0];
  const character = { ...emptyCharacter(race, 1, level), zone, x, y, moneyCopper, bagItems: bags, professions, reputations,
    questLog: [{ questId, title: quest.name }], questsDone: quest.preAny };
  const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(level + 1), professions: professions.map(p => p.id) } });
  const exported = decodeGuide(encodeGuide(guide)).steps;
  for (const step of guide.steps.filter(s => s.vendorCopper != null))
    expect(exported.find(s => s.id === step.id)?.detail).toContain(step.detail!);
  return guide.steps;
}

it("charges Barkeep Dobbins's recorded 6s75c when buying rum for Dry Times", async () => {
  const rest = { 1262: 1, 1941: 1, 1942: 1 };
  const route = await purchase(116, 1, 465, 675, rest);
  expect(route.find(s => s.shoppingItem?.id === 1939)).toMatchObject({ npcId: 465, vendorCopper: 675 });
  expect(route.find(s => s.shoppingItem?.id === 1939)?.vendorPurchase).toEqual({ npcId: 465, itemId: 1939, bagTarget: 1 });
  expect(route.at(-1)).toMatchObject({ questId: 116, kind: "turnin" });
  expect((await purchase(116, 1, 465, 674, rest)).some(s => s.kind === "turnin")).toBe(false);
  expect((await purchase(116, 1, 465, 0, { ...rest, 1939: 1 })).at(-1)?.kind).toBe("turnin");
});

it("selects a priced Horde thread seller and honors an observed purse", async () => {
  const route = await purchase(375, 5, 2118, 10, { 2876: 5 });
  expect(route.find(s => s.shoppingItem?.id === 2320)).toMatchObject({ npcId: 2118, vendorCopper: 10 });
  expect(route.at(-1)).toMatchObject({ questId: 375, kind: "turnin" });
  expect((await purchase(375, 5, 2118, 9, { 2876: 5 })).some(s => s.kind === "turnin")).toBe(false);
});

it("distinguishes an unquoted local seller from a confirmed affordable one", async () => {
  const pelts = { 2876: 5 };
  const unknown = (await purchase(375, 5, 12943, undefined, pelts)).find(s => s.shoppingItem?.id === 2320);
  expect(unknown).toMatchObject({ npcId: 12943, detail: expect.stringContaining("Confirm the price") });
  expect(unknown?.vendorCopper).toBeUndefined();
  const funded = await purchase(375, 5, 12943, 10, pelts);
  expect(funded.find(s => s.shoppingItem?.id === 2320)).toMatchObject({ npcId: 2118, vendorCopper: 10 });
  expect((await purchase(375, 5, 12943, 0, pelts)).some(s => s.kind === "turnin")).toBe(false);
});

it("budgets successive purchases before recommending a second vendor for The Great Tree Provides", async () => {
  const bags = { 286017: 6 };
  const funded = await purchase(99050, 4, 66, 45, bags);
  expect(funded.flatMap(s => s.vendorCopper == null ? [] : [s.vendorCopper])).toEqual([20, 25]);
  const short = await purchase(99050, 4, 66, 44, bags);
  expect(short.flatMap(s => s.vendorCopper == null ? [] : [s.vendorCopper])).toEqual([20]);
  expect(short.some(s => s.kind === "collect" && s.title === "Collect Refreshing Spring Water")).toBe(true);
  expect(short.at(-1)).toMatchObject({ questId: 99050, kind: "turnin" });
});

it("buys four full lots when Clamlette Surprise needs sixteen more cheese", async () => {
  const cooking = [{ id: 185, name: "Cooking", skill: 225, max: 225 }];
  const bags = { 12207: 12, 7974: 10, 8932: 4 };
  const route = await purchase(6610, 1, 465, 16000, bags, cooking);
  expect(route.find(s => s.shoppingItem?.id === 8932)).toMatchObject({
    npcId: 465, vendorCopper: 16000, shoppingItem: { quantity: 20, bagTarget: 24 },
  });
  expect(route.at(-1)).toMatchObject({ questId: 6610, kind: "turnin" });
  const poor = await purchase(6610, 1, 465, 15999, bags, cooking);
  expect(poor.some(s => s.shoppingItem?.id === 8932 && s.vendorCopper != null)).toBe(false);
  expect(poor.some(s => s.kind === "collect" && s.title.includes("Alterac Swiss"))).toBe(true);
});

it("budgets whole lots from a witnessed vendor and never quotes other payment types", () => {
  expect(vendorPurchaseCopper(world.items[3371], 1, 2118)).toBe(20);
  expect(vendorPurchaseCopper(world.items[3371], 5, 2118)).toBe(20);
  expect(vendorPurchaseCopper(world.items[3371], 6, 2118)).toBe(40);
  expect(vendorPurchaseCopper(world.items[3371], 6, 999999)).toBeUndefined();
  expect(world.items[270887].vendorLotCopper).toBeUndefined();
  expect(world.items[13724].vendorLotCopper).toBeUndefined();
});

const rank = (id: number, value: number) => [{ id, name: String(id), standing: value >= 21000 ? 7 : 6,
  value, min: value >= 21000 ? 21000 : 9000, max: value >= 21000 ? 42000 : 21000 }];

it("budgets Joseph Moore's witnessed Honored Undercity thread for The Chill of Death", async () => {
  const held = { 2876: 5 };
  const steps = await purchase(375, 5, 4589, 9, held, [], rank(68, 9000));
  expect(steps.find(s => s.shoppingItem?.id === 2320)).toMatchObject({
    npcId: 4589, vendorCopper: 9, vendorStanding: 6, detail: expect.stringContaining("Honored with Undercity"),
  });
  expect(steps.at(-1)?.kind).toBe("turnin");
  expect((await purchase(375, 5, 4589, 8, held, [], rank(68, 9000))).some(s => s.vendorCopper === 9)).toBe(false);
  expect((await purchase(375, 5, 4589, 10, held, [], rank(76, 21000))).find(s => s.npcId === 4589)?.vendorCopper).toBe(10);
  expect((await purchase(375, 5, 4589, 10, held, [], rank(68, 21000))).find(s => s.npcId === 4589)?.vendorCopper).toBe(10);
});

it("charges four Honored Stormwind lots of Alterac Swiss for Clamlette Surprise", async () => {
  const held = { 12207: 12, 7974: 10, 8932: 4 };
  const cooking = [{ id: 185, name: "Cooking", skill: 225, max: 225 }];
  const steps = await purchase(6610, 1, 295, 14400, held, cooking, rank(72, 20999));
  expect(steps.find(s => s.shoppingItem?.id === 8932)).toMatchObject({
    npcId: 295, vendorCopper: 14400, vendorStanding: 6,
    shoppingItem: { quantity: 20 }, detail: expect.stringContaining("Honored with Stormwind"),
  });
  expect(steps.at(-1)?.kind).toBe("turnin");
  const rum = (await purchase(116, 1, 465, 675, { 1262: 1, 1941: 1, 1942: 1 }, [], rank(72, 9000)))
    .find(s => s.shoppingItem?.id === 1939);
  expect(rum).toMatchObject({ npcId: 465, vendorCopper: 675 });
  expect(rum?.vendorStanding).toBeUndefined();
});

it("uses the standing reached before the purchase when another quest crosses Honored", async () => {
  const receipt = world.questById.get(447)!;
  const request = world.questById.get(375)!;
  const quests = [receipt, request];
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const contact = receipt.end!.locations[0];
  const character = { ...emptyCharacter(5, 1, 11), zone: contact.zone, x: contact.x, y: contact.y, moneyCopper: 9,
    reputations: [{ id: 68, name: "Undercity", standing: 5, value: 8910, min: 3000, max: 9000 }],
    questLog: [{ questId: receipt.id, title: receipt.name, readyForTurnIn: true }, { questId: request.id, title: request.name }],
    bagItems: { 2876: 5, ...Object.fromEntries(receipt.objectives.filter(o => o.type === "item").map(o => [o.target!, o.amount])) } };
  const guide = await planRoute(data, { character, preferences: defaultPreferences(12) });
  const handIn = guide.steps.findIndex(s => s.kind === "turnin" && s.questId === receipt.id);
  const purchase = guide.steps.findIndex(s => s.shoppingItem?.id === 2320);
  expect(handIn).toBeGreaterThanOrEqual(0);
  expect(purchase).toBeGreaterThan(handIn);
  expect(guide.steps[purchase]).toMatchObject({ vendorCopper: 9, vendorStanding: 6, detail: expect.stringContaining("Honored with Undercity") });
  expect(guide.steps.at(-1)).toMatchObject({ questId: request.id, kind: "turnin" });
});
