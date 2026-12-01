import type { Quest, RepeatableQuest } from "./types";

function requirementGroups(quest: Quest, source?: RepeatableQuest): number[][] {
  // Catalog and quest preAny lists are separate requirements.
  return [
    ...quest.preAll.map(id => [id]), ...(source?.preAll ?? []).map(id => [id]),
    ...[quest.preAny, source?.preAny].filter((group): group is number[] => Boolean(group?.length)),
  ];
}

/** Yield complete prerequisite orders lazily. An alternative can look legal
 * on its own yet exclude a later sibling or the reward. The caller replays a
 * whole order before requesting another. */
export function* prerequisiteOrders(quest: Quest, source: RepeatableQuest | undefined, completed: ReadonlySet<number>,
  precursor: (id: number) => Quest | undefined): Generator<Quest[]> {
  const groups = requirementGroups(quest, source);
  if (groups.every(group => group.some(id => completed.has(id)))) return;
  const order: Quest[] = [];
  const added = new Set<number>();

  function* fill(required: number[][], index: number, ancestors: ReadonlySet<number>): Generator<Quest[]> {
    if (index === required.length) {
      yield order;
      return;
    }
    const choices = required[index];
    if (choices.some(id => completed.has(id) || added.has(id))) {
      yield* fill(required, index + 1, ancestors);
      return;
    }
    for (const id of choices) {
      if (ancestors.has(id)) continue;
      const parent = precursor(id);
      if (!parent) continue;
      for (const _ of fill(requirementGroups(parent), 0, new Set([...ancestors, id]))) {
        order.push(parent);
        added.add(id);
        yield* fill(required, index + 1, ancestors);
        added.delete(id);
        order.pop();
      }
    }
  }
  for (const result of fill(groups, 0, new Set([quest.id]))) yield result.slice();
}
