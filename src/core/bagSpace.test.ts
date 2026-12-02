import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { parseProfile } from "./addon";
import { fitsBagAddition, fitsBagStock } from "./bagSpace";
import { loadDataset } from "./data";
import { emptyCharacter } from "./guide";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("reserves all carried ordinary purchases, including partial stacks and a released parcel", () => {
  const player = parseProfile(JSON.stringify({ ...emptyCharacter(), bagFreeSlots: 0,
    bagItems: { 13724: 17, 2548: 1 }, bagSplitStacks: { 13724: 2, 2548: -8 } }), world);
  expect(player.bagSplitStacks).toEqual({ 13724: 2 });
  const carried = new Map([[13724, 17], [2548, 1]]);
  expect(fitsBagAddition(world, player, carried, 13724, 23)).toBe(true);
  expect(fitsBagAddition(world, player, carried, 13724, 24)).toBe(false);
  expect(fitsBagAddition(world, player, carried, 18663, 1)).toBe(false);
  carried.delete(2548);
  expect(fitsBagAddition(world, player, carried, 18663, 1)).toBe(true);
  carried.set(18663, 1);
  expect(fitsBagAddition(world, player, carried, 18670, 1)).toBe(false);
  expect(fitsBagStock(world, { ...player, bagFreeSlots: undefined }, carried)).toBe(true);
});

it("leaves unknown specialty space open and never spends a freed herb slot on an ordinary item", () => {
  const player = { ...emptyCharacter(), bagFreeSlots: 0, bagItems: { 5168: 1 } };
  expect(world.meta.generalBagStacks?.[5168]).toBeUndefined(); // Timberling Seeds can enter an herb bag.
  expect(fitsBagAddition(world, player, new Map(), 18629, 1)).toBe(false);
  expect(fitsBagAddition(world, player, new Map(), 5168, 1)).toBe(true);
  expect(world.meta.generalBagStacks).toMatchObject({ 18629: 1, 18663: 1, 18670: 1, 2686: 10, 159: 20,
    211272: 1, 213565: 1 });
});
