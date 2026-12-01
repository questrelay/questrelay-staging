import type { Quest, RepeatableQuest } from "./types";

interface Requirement { ids: number[]; count: number }

function requirementGroups(quest: Quest, inLog: ReadonlySet<number>, source?: RepeatableQuest): Requirement[] {
  if (inLog.has(quest.id)) return [];
  // Catalog and quest preAny lists are separate requirements.
  const all = [...quest.preAll, ...(source?.preAll ?? [])];
  if (quest.availableAfterStarting && !inLog.has(quest.availableAfterStarting)) all.push(quest.availableAfterStarting);
  const groups = all.map(id => ({ ids: [id], count: 1 }));
  if (quest.preAny.length || quest.preCount) groups.push({ ids: [...new Set(quest.preAny)], count: quest.preCount ?? 1 });
  if (source?.preAny?.length) groups.push({ ids: [...new Set(source.preAny)], count: 1 });
  return groups;
}

/** Yield complete prerequisite orders lazily. An alternative can look legal
 * on its own yet exclude a later sibling or the reward. The caller replays a
 * whole order before requesting another. */
export function* prerequisiteOrders(quest: Quest, source: RepeatableQuest | undefined, completed: ReadonlySet<number>,
  precursor: (id: number) => Quest | undefined, inLog: ReadonlySet<number>): Generator<Quest[]> {
  const groups = requirementGroups(quest, inLog, source);
  if (groups.every(group => group.ids.filter(id => completed.has(id)).length >= group.count)) return;
  const order: Quest[] = [];
  const added = new Set<number>();

  function* fill(required: Requirement[], index: number, ancestors: ReadonlySet<number>, from = 0): Generator<Quest[]> {
    if (index === required.length) {
      yield order;
      return;
    }
    const { ids, count } = required[index];
    const missing = count - ids.filter(id => completed.has(id) || added.has(id)).length;
    if (missing <= 0) {
      yield* fill(required, index + 1, ancestors);
      return;
    }
    if (missing > 1 && ids.filter(id => !completed.has(id) && !added.has(id) && !ancestors.has(id) && precursor(id)).length < missing) return;
    // Choose distinct outstanding prerequisites in catalog order. Reordering
    // the same ten donated books cannot unlock an additional library reward.
    for (let i = from; i < ids.length; i++) {
      const id = ids[i];
      if (completed.has(id) || added.has(id) || ancestors.has(id)) continue;
      const parent = precursor(id);
      if (!parent) continue;
      for (const _ of fill(requirementGroups(parent, inLog), 0, new Set([...ancestors, id]))) {
        order.push(parent);
        added.add(id);
        yield* fill(required, index, ancestors, i + 1);
        added.delete(id);
        order.pop();
      }
    }
  }
  for (const result of fill(groups, 0, new Set([quest.id]))) yield result.slice();
}
