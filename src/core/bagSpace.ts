import type { CharacterProfile, Dataset } from "./types";

/** Ordinary slots the route can use, measured once from the character snapshot.
 * Each trial supplies its own current stock. Unrelated occupied slots and
 * specialty bags never enter the available capacity. */
export class BagSpace {
  private readonly sizes: Record<number, number>;
  private readonly opening = new Map<number, { count: number; size: number; stacks: number }>();
  private readonly capacity: number;

  constructor(data: Dataset, character: CharacterProfile) {
    this.sizes = data.meta.generalBagStacks ?? {};
    if (character.bagFreeSlots == null || !character.bagItems) {
      this.capacity = Infinity;
      return;
    }
    let capacity = character.bagFreeSlots;
    for (const [key, count] of Object.entries(character.bagItems)) {
      const id = Number(key);
      const ordinary = this.sizes[id];
      if (!ordinary || !count) continue;
      const size = character.bagStackSizes?.[id] ?? ordinary;
      const minimum = Math.ceil(count / size);
      const split = character.bagSplitStacks?.[id];
      const stacks = split && split > minimum && split <= count ? split : minimum;
      this.opening.set(id, { count, size, stacks });
      capacity += stacks;
    }
    this.capacity = capacity;
  }

  private occupied(id: number, count: number): number {
    const original = this.opening.get(id);
    if (original) {
      // A consumed item might have come from any split stack. Credit a released
      // slot only when fewer items remain than there were stacks.
      if (count <= original.count) return Math.min(count, original.stacks);
      return Math.max(original.stacks, Math.ceil(count / original.size));
    }
    const size = this.sizes[id];
    return size ? Math.ceil(count / size) : 0;
  }

  fits(stock: ReadonlyMap<number, number>, extraSlots = 0): boolean {
    if (this.capacity === Infinity) return true;
    let free = this.capacity - extraSlots;
    for (const [id, count] of stock) {
      free -= this.occupied(id, count);
      if (free < 0) return false;
    }
    return free >= 0;
  }

  fitsAddition(stock: ReadonlyMap<number, number>, id: number, quantity: number): boolean {
    if (this.capacity === Infinity || !this.sizes[id]) return true;
    const count = stock.get(id) ?? 0;
    return this.fits(stock, this.occupied(id, count + quantity) - this.occupied(id, count));
  }

  /** Total units that fit after reserving slots for everything else on this branch. */
  quantityLimit(stock: ReadonlyMap<number, number>, id: number): number | undefined {
    const size = this.opening.get(id)?.size ?? this.sizes[id];
    if (!size || this.capacity === Infinity) return undefined;
    let slots = this.capacity;
    for (const [other, count] of stock) {
      if (other !== id) slots -= this.occupied(other, count);
    }
    return Math.max(stock.get(id) ?? 0, slots * size);
  }
}
