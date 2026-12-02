import type { CharacterProfile, Dataset, GuideStep, Quest } from "./types";
import { carriedQuestId, questMaterialCosts } from "./questInventory";

export type AuctionSupply = { id: number; quantity: number } | { name: string; quantity: number };

export function isAuctionPurchase(step: GuideStep): boolean {
  return step.kind === "collect" && (step.auctionPurchase === true ||
    (step.title.startsWith("Buy ") && step.title.endsWith(" at the auction house")));
}

/** Older guides sometimes recorded just the title on a shopping step. */
export function auctionShoppingList(steps: readonly GuideStep[]): AuctionSupply[] {
  const supplies = new Map<number | string, AuctionSupply>();
  for (const step of steps) {
    if (!isAuctionPurchase(step)) continue;
    const item = step.shoppingItem;
    const legacy = step.title.endsWith(" at the auction house") ?
      step.title.match(/^Buy (.+?)(?: ×([\d,]+))? at the auction house$/) : null;
    if (!step.auctionPurchase && !legacy) continue;
    const key = item?.id ?? legacy?.[1];
    if (!key) continue;
    const quantity = item?.quantity ?? Number(legacy?.[2]?.replaceAll(",", "") ?? 1);
    const existing = supplies.get(key);
    if (existing) existing.quantity += quantity;
    else supplies.set(key, typeof key === "number" ? { id: key, quantity } : { name: key, quantity });
  }
  return [...supplies.values()];
}

interface Errand {
  quest: Quest;
  costs: Map<number, number>;
  requires: number[];
  accept?: GuideStep;
  outbound: GuideStep[];
  purchases: GuideStep[];
  inbound: GuideStep[];
  turnin: GuideStep;
  next: number;
}

const samePlace = (a: GuideStep, b: GuideStep) => a.zone === b.zone && a.x === b.x && a.y === b.y;
const travel = (step?: GuideStep) => step && (step.kind === "fly" || step.kind === "transport" || step.kind === "travel");

/** Recognize only verified purchase-only deliveries. A fight, discovery, timer,
 * standing gate, or other intervening action ends a shopping trip. */
function readErrand(dataset: Dataset, character: CharacterProfile, steps: GuideStep[], index: number, fixedQuests?: ReadonlySet<number>): Errand | null {
  const accept = steps[index]?.kind === "accept" ? steps[index++] : undefined;
  const outbound: GuideStep[] = [];
  while (travel(steps[index])) outbound.push(steps[index++]);
  const purchases: GuideStep[] = [];
  while (steps[index]?.shoppingItem) purchases.push(steps[index++]);
  if (!purchases.length) return null;
  const inbound: GuideStep[] = [];
  while (travel(steps[index])) inbound.push(steps[index++]);
  const turnin = steps[index];
  if (turnin?.kind !== "turnin" || !turnin.questId || turnin.group || fixedQuests?.has(turnin.questId)) return null;
  const quest = dataset.questById.get(turnin.questId);
  if (!quest || quest.timeLimit || quest.minRepGate || quest.maxRepGate || quest.repObjectives?.length) return null;
  if (quest.unavailableWhileActive || quest.unavailableSpells || quest.requiredSpell || quest.rewardSpell) return null;
  const record = dataset.repeatables.find(r => r.id === quest.id);
  if (record?.minRepGate || record?.maxRepGate) return null;
  if (accept) {
    if (accept.questId !== quest.id) return null;
    if (accept.sourceItem) {
      if (accept.sourceItem !== quest.requiredWrit || !(character.bagItems?.[accept.sourceItem] ?? 0)) return null;
    } else if (!samePlace(accept, turnin)) return null;
  }
  if (purchases.some(p => p.kind !== "collect" || p.questId !== quest.id || p.level !== turnin.level ||
    !p.shoppingItem?.quantity || dataset.items[p.shoppingItem.id]?.vendorRequirements || p.vendorCopper != null || !samePlace(p, purchases[0]))) return null;
  const requires = [...quest.preAll, ...quest.preAny, ...quest.inGroup, ...quest.exclusive, ...quest.breadcrumb,
    ...(record?.preAll ?? []), ...(record?.preAny ?? [])];
  if (quest.activeParent) requires.push(quest.activeParent);
  if (quest.pickupWhileActive) requires.push(quest.pickupWhileActive);
  if (quest.availableAfterStarting) requires.push(quest.availableAfterStarting);
  if (quest.unavailableAfter) requires.push(quest.unavailableAfter);
  return { quest, costs: questMaterialCosts(quest, record), requires, accept, outbound, purchases, inbound, turnin, next: index + 1 };
}

function compatible(trips: Errand[], next: Errand, logSize: number, character: CharacterProfile): boolean {
  const first = trips[0];
  if (!samePlace(first.purchases[0], next.purchases[0]) || !samePlace(first.turnin, next.turnin) ||
    first.turnin.level !== next.turnin.level) return false;
  // Without an initial pickup the character may start away from the giver.
  if (next.accept && (!first.accept || next.accept.level !== first.accept.level ||
    (!next.accept.sourceItem && !samePlace(first.accept, next.accept)))) return false;
  if (logSize + trips.filter(t => t.accept).length + Number(Boolean(next.accept)) > 40) return false;
  if (character.bagFreeSlots != null) {
    const quantities = new Map<number, number>();
    for (const trip of [...trips, next]) {
      for (const step of trip.purchases) {
        const item = step.shoppingItem!;
        quantities.set(item.id, (quantities.get(item.id) ?? 0) + item.quantity!);
      }
    }
    let slots = 0;
    for (const [id, amount] of quantities) {
      // Unknown stack sizes cost one slot per item. Already occupied partial
      // stacks are deliberately excluded from the available-space estimate.
      slots += Math.ceil(amount / (character.bagStackSizes?.[id] ?? 1));
    }
    if (slots > character.bagFreeSlots) return false;
  }
  return trips.every(({ quest, requires }) => quest.id !== next.quest.id && !next.requires.includes(quest.id) &&
    !requires.includes(next.quest.id) && !quest.rewardItems.some(reward => next.costs.has(reward.id)));
}

/** Retain the first actual journey in each direction, each purchase quantity
 * and the original reward order. Removed shopping detours then cost zero time. */
export function combineAuctionTrips(dataset: Dataset, character: CharacterProfile, steps: GuideStep[], fixedQuests?: ReadonlySet<number>): GuideStep[] {
  if (!steps.some(s => s.shoppingItem)) return steps;
  const duration = new Map(steps.map((s, i) => [s.id, (s.time ?? 0) - (steps[i - 1]?.time ?? 0)]));
  const result: GuideStep[] = [];
  const log = character.questLog ?? [];
  const open = new Set(log.map(q => carriedQuestId(dataset, q, character)).filter(id => id != null));
  const unknown = log.length - open.size;
  let clock = 0;
  let changed = false;
  function emit(step: GuideStep, omitWalk = false) {
    clock += duration.get(step.id)! - (omitWalk ? step.travelMinutes ?? 0 : 0);
    result.push(omitWalk || changed ? { ...step, time: clock,
      ...(omitWalk && { travelMinutes: undefined, walkFrom: undefined, walkPath: undefined, rideApproach: undefined, travelSpell: undefined }) } : step);
    if (step.questId && step.kind === "accept") open.add(step.questId);
    if (step.questId && step.kind === "turnin") open.delete(step.questId);
  }
  for (let i = 0; i < steps.length;) {
    const first = readErrand(dataset, character, steps, i, fixedQuests);
    if (!first) { emit(steps[i++]); continue; }
    const trips = [first];
    let end = first.next;
    for (;;) {
      const next = readErrand(dataset, character, steps, end, fixedQuests);
      if (!next || !compatible(trips, next, open.size + unknown, character)) break;
      trips.push(next);
      end = next.next;
    }
    if (trips.length === 1) {
      while (i < end) emit(steps[i++]);
      continue;
    }
    changed = true;
    for (const [n, trip] of trips.entries()) {
      if (!trip.accept) continue;
      const at = first.accept;
      const accept = n && trip.accept.sourceItem && at ? { ...trip.accept, zone: at.zone, zoneName: at.zoneName,
        x: at.x, y: at.y, z: at.z } : trip.accept;
      emit(accept, n > 0);
    }
    for (const step of first.outbound) emit(step);
    const undelivered = new Map<number, number>();
    for (const [n, trip] of trips.entries()) {
      for (const step of trip.purchases) {
        const item = step.shoppingItem!;
        // Earlier deliveries would already have spent these items, including
        // materials that were in the bags before the shopping trip.
        const bagTarget = item.bagTarget + (undelivered.get(item.id) ?? 0);
        const purchase = bagTarget === item.bagTarget ? step : { ...step, shoppingItem: { ...item, bagTarget },
          detail: `${step.detail ?? step.title} · Have ${bagTarget} in your bags before leaving.` };
        emit(purchase, n > 0);
      }
      for (const [id, count] of trip.costs) undelivered.set(id, (undelivered.get(id) ?? 0) + count);
    }
    for (const step of first.inbound) emit(step);
    for (const [n, trip] of trips.entries()) emit(trip.turnin, n > 0);
    i = end;
  }
  return changed ? result : steps;
}
