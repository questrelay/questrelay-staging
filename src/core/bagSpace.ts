import type { CharacterProfile, Dataset } from "./types";

/** Remaining ordinary slots after modeled changes. The snapshot already counted
 * every other occupied slot. A specialty bag or unreadable item never supplies
 * a new ordinary slot. Existing split stacks can receive more of the same item. */
export function fitsBagStock(data: Dataset, character: CharacterProfile, stock: ReadonlyMap<number, number>): boolean {
  const initial = character.bagItems;
  if (character.bagFreeSlots == null || !initial) return true;
  let free = character.bagFreeSlots;
  for (const [key, original] of Object.entries(initial)) {
    const id = Number(key);
    const count = stock.get(id) ?? 0;
    const ordinary = data.meta.generalBagStacks?.[id];
    if (!ordinary || count === original || !original) continue;
    const size = character.bagStackSizes?.[id] ?? ordinary;
    const minimum = Math.ceil(original / size);
    const split = character.bagSplitStacks?.[id];
    const stacks = split && split > minimum && split <= original ? split : minimum;
    if (count > original) free -= Math.max(0, Math.ceil(count / size) - stacks);
    // When some items remain, their exact distribution after consumption is unknown.
    // Only credit slots that cannot possibly still contain one of those items.
    else free += Math.max(0, stacks - count);
  }
  for (const [id, count] of stock) {
    const size = data.meta.generalBagStacks?.[id];
    if (!initial[id] && size) free -= Math.ceil(count / size);
  }
  return free >= 0;
}

/** Test the full vendor lot or other addition against the current carried stock. */
export function fitsBagAddition(data: Dataset, character: CharacterProfile, stock: ReadonlyMap<number, number>,
  id: number, quantity: number): boolean {
  if (character.bagFreeSlots == null || !character.bagItems || !data.meta.generalBagStacks?.[id]) return true;
  const after = new Map(stock);
  after.set(id, (after.get(id) ?? 0) + quantity);
  return fitsBagStock(data, character, after);
}
