import type { Location, Quest } from "./types";

export interface ReputationQuestStop {
  quest: Quest;
  start: Location;
  end: Location;
  fixed: boolean;
}

type TravelCost = (from: Location, to: Location) => number;

/** Cost each directed connector once. A quest's giver and turn-in can be on
 * opposite sides of the world, so reversing a tour is not a valid shortcut. */
function orderRun(stops: ReputationQuestStop[], start: Location, next: Location | undefined, minutes: TravelCost): ReputationQuestStop[] {
  const count = stops.length;
  const boundary = count;
  const width = count + 1;
  const costs = new Float64Array(width * width).fill(-1);
  const cost = (from: number, to: number) => {
    const key = from * width + to;
    if (costs[key] < 0) {
      const origin = from === boundary ? start : stops[from].end;
      const destination = to === boundary ? next : stops[to].start;
      costs[key] = destination ? minutes(origin, destination) : 0;
    }
    return costs[key];
  };
  const length = (order: number[]) => order.reduce((total, id, i) =>
    total + cost(i ? order[i - 1] : boundary, id), cost(order[order.length - 1], boundary));

  const original = stops.map((_, index) => index);
  const remaining = [...original];
  const nearest: number[] = [];
  while (remaining.length) {
    const from = nearest.at(-1) ?? boundary;
    let nearestIndex = 0;
    for (let i = 1; i < remaining.length; i++) {
      if (cost(from, remaining[i]) < cost(from, remaining[nearestIndex])) nearestIndex = i;
    }
    nearest.push(remaining.splice(nearestIndex, 1)[0]);
  }

  const order = length(nearest) < length(original) ? nearest : original;
  // Move one whole quest into a different gap. Only the three broken and
  // three replacement connectors change; all internal quest work stays intact.
  for (let pass = 0; pass < 12; pass++) {
    let bestSaving = 0.01;
    let bestFrom = -1;
    let bestGap = -1;
    for (let from = 0; from < count; from++) {
      const id = order[from];
      const prev = order[from - 1] ?? boundary;
      const after = order[from + 1] ?? boundary;
      const removal = cost(prev, id) + cost(id, after) - cost(prev, after);
      for (let gap = 0; gap <= count; gap++) {
        if (gap === from || gap === from + 1) continue;
        const left = order[gap - 1] ?? boundary;
        const right = order[gap] ?? boundary;
        const saving = removal + cost(left, right) - cost(left, id) - cost(id, right);
        if (saving > bestSaving) {
          bestSaving = saving;
          bestFrom = from;
          bestGap = gap;
        }
      }
    }
    if (bestFrom < 0) break;
    const [id] = order.splice(bestFrom, 1);
    order.splice(bestGap > bestFrom ? bestGap - 1 : bestGap, 0, id);
  }
  return order.map(id => stops[id]);
}

/** Pin constrained quests in their original slots. Bound the matrix and
 * search work even for custom catalogs with thousands of eligible quests. */
export function orderReputationQuests(stops: ReputationQuestStop[], start: Location, minutes: TravelCost): ReputationQuestStop[] {
  const ordered: ReputationQuestStop[] = [];
  for (let index = 0; index < stops.length;) {
    let end = index;
    while (end < stops.length && !stops[end].fixed && end - index < 96) end++;
    if (end === index) end++;
    const group = stops.slice(index, end);
    ordered.push(...(group.length > 1 ? orderRun(group, ordered.at(-1)?.end ?? start, stops[end]?.start, minutes) : group));
    index = end;
  }
  return ordered;
}
