import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { parseProfile } from "./addon";
import { BagSpace } from "./bagSpace";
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
  const space = new BagSpace(world, player);
  const carried = new Map([[13724, 17], [2548, 1]]);
  expect(space.fitsAddition(carried, 13724, 23)).toBe(true);
  expect(space.fitsAddition(carried, 13724, 24)).toBe(false);
  expect(space.fitsAddition(carried, 18663, 1)).toBe(false);
  carried.delete(2548);
  expect(space.fitsAddition(carried, 18663, 1)).toBe(true);
  carried.set(18663, 1);
  expect(space.fitsAddition(carried, 18670, 1)).toBe(false);
  expect(new BagSpace(world, { ...player, bagFreeSlots: undefined }).fits(carried)).toBe(true);
});

it("leaves unknown specialty space open and never spends a freed herb slot on an ordinary item", () => {
  const player = { ...emptyCharacter(), bagFreeSlots: 0, bagItems: { 5168: 1 } };
  const space = new BagSpace(world, player);
  expect(world.meta.generalBagStacks?.[5168]).toBeUndefined(); // Timberling Seeds can enter an herb bag.
  expect(space.fitsAddition(new Map(), 18629, 1)).toBe(false);
  expect(space.fitsAddition(new Map(), 5168, 1)).toBe(true);
  expect(world.meta.generalBagStacks).toMatchObject({ 18629: 1, 18663: 1, 18670: 1, 2686: 10, 159: 20,
    211272: 1, 213565: 1 });
});

it("checks a purchase against the current branch after split stacks are emptied or refilled", () => {
  const player = { ...emptyCharacter(), bagFreeSlots: 1, bagItems: { 13724: 17, 2548: 1 },
    bagStackSizes: { 13724: 10 }, bagSplitStacks: { 13724: 3 } };
  const space = new BagSpace(world, player);
  const carried = new Map([[13724, 17], [2548, 1], [18663, 1]]);
  expect(space.quantityLimit(carried, 13724)).toBe(30);
  expect(space.fitsAddition(carried, 13724, 13)).toBe(true);
  expect(space.fitsAddition(carried, 13724, 14)).toBe(false);
  const next = new Map(carried);
  next.set(13724, 1);
  expect(space.fitsAddition(next, 18670, 2)).toBe(true);
  next.delete(13724);
  expect(space.quantityLimit(next, 13724)).toBe(30);
  next.delete(18663);
  expect(space.quantityLimit(next, 13724)).toBe(40);
  next.set(18663, 1);
  expect(space.fitsAddition(next, 18670, 3)).toBe(true);
  expect(space.fitsAddition(next, 18670, 4)).toBe(false);
  expect(carried.get(13724)).toBe(17);
});
