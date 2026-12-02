import { hasClass, hasRace, isClassQuest, zoneName } from "./data";
import { carriedQuestId, completedQuestHistory, questsNamed } from "./questInventory";
import { questOfferRelations } from "./questOfferRelations";
import type { Dataset, Guide, Quest } from "./types";

export function catalogQuestMatches(data: Dataset, guide: Pick<Guide, "character" | "preferences">, query: string) {
  const text = query.trim();
  if (!text) return [];
  const id = /^#?(\d+)$/.exec(text);
  const byId = id ? data.questById.get(Number(id[1])) : undefined;
  let matches = id ? (byId ? [byId] : []) : questsNamed(data, text, guide.character);
  if (!id && !matches.length) matches = questsNamed(data, text, {});
  if (!matches.length) return [];
  const player = guide.character, prefs = guide.preferences;
  const done = completedQuestHistory(data, player);
  const held = new Set((player.questLog ?? []).map(entry => carriedQuestId(data, entry, player)));
  const relations = questOfferRelations(data);
  const name = (key: number) => `${data.questById.get(key)?.name ?? "Quest"} (#${key})`;
  function status(q: Quest): string {
    if (held.has(q.id)) return "Already in the quest log at the start of this guide.";
    if (done.has(q.id)) return "The starting quest history records a previous turn-in.";
    if (!hasRace(q, player.race)) return "This quest is unavailable to the selected race.";
    if (!hasClass(q, player.class)) return "This quest is unavailable to the selected class.";
    const closes = [q.unavailableAfter, ...(relations.exclusiveWith.get(q.id) ?? [])];
    const closed = closes.find(key => key != null && done.has(key));
    if (closed) return `Turning in ${name(closed)} closed this pickup before the guide started.`;
    const blocked = [q.unavailableWhileActive, ...(relations.heldConflicts.get(q.id) ?? [])]
      .find(key => key != null && held.has(key));
    if (blocked) return `${name(blocked)} was already in the quest log. Its presence blocks this pickup.`;
    if (player.ambiguousCompletedQuestIds?.some(key => key === q.id || closes.includes(key)))
      return "The starting profile contains an ambiguous quest completion. Pickup availability is uncertain.";
    if (q.maxLevel != null && player.level > q.maxLevel) return `The pickup ends at level ${q.maxLevel}. This guide starts at level ${player.level}.`;
    if (prefs.excludedZones?.includes(q.zone)) return `The guide excludes ${zoneName(data, q.zone)}.`;
    if (isClassQuest(q) && prefs.includeClassQuests === false) return "Class quests are turned off for this guide.";
    if (player.level < q.minLevel) return `Requires level ${q.minLevel}. This guide starts at level ${player.level}.`;
    const required = q.preAll.filter(key => !done.has(key));
    if (required.length) return `The starting quest history lacks ${required.map(name).join(", ")}.`;
    const alternatives = [...new Set(q.preAny)];
    const remaining = (q.preCount ?? 1) - alternatives.filter(key => done.has(key)).length;
    if (alternatives.length && remaining > 0) {
      const missing = alternatives.filter(key => !done.has(key)).map(name);
      return missing.length === 1 ? `The starting quest history has no turn-in for ${missing[0]}.` :
        `At guide start, ${remaining} more prerequisite ${remaining === 1 ? "turn-in was" : "turn-ins were"} needed from ${missing.join(", ")}.`;
    }
    return q.routeRestriction || "This guide has no step for this quest.";
  }
  return matches.map(quest => ({ quest, reason: status(quest) }));
}
