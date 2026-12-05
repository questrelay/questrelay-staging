import type { CharacterProfile, Dataset, Guide, GuideStep, Quest, QuestLogEntry } from "./types";
import { carriedQuestId } from "./questInventory";

/** A missing countdown bounds the possible timer slot but cannot prove a delivery fits. */
export function importedQuestTimer(entry: QuestLogEntry, quest: Quest | undefined, captured: number, now: number) {
  // Older addon versions could copy the selected quest's countdown to every
  // log row. Only trust those old values for quests the catalog marks timed.
  const nominal = quest?.timeLimit || undefined;
  const reported = entry.timeLeftVerified === true || nominal ? entry.timeLeftSeconds : undefined;
  const seconds = Math.min(reported ?? Infinity, nominal ?? Infinity);
  if (!Number.isFinite(seconds)) return;
  const measured = reported != null && Number.isFinite(captured) && captured <= now;
  const expires = Math.min(Number.isFinite(captured) ? captured : now, now) + seconds * 1000;
  return { measured, expires, remaining: Math.max(0, expires - now) / 60_000 };
}

/** Latest real-world start that leaves time for every hand-in already on the character's clock. */
export function timedRouteStartBy(world: Dataset, profile: CharacterProfile, steps: readonly GuideStep[], now = Date.now()): number | undefined {
  const captured = Date.parse(profile.updatedAt ?? "");
  if (!Number.isFinite(captured)) return;
  const timers = new Map<number, number>();
  for (const entry of profile.questLog ?? []) {
    if (entry.failed || entry.timeLeftSeconds == null) continue;
    const id = carriedQuestId(world, entry, profile);
    const timer = id && importedQuestTimer(entry, world.questById.get(id), captured, now);
    if (id && timer) timers.set(id, timer.expires);
  }
  if (!timers.size) return;
  let latest = Infinity;
  for (const step of steps) {
    if (step.questId == null || !timers.has(step.questId)) continue;
    if (step.kind === "turnin" || (step.kind === "reputation" && world.repeatables.some(record => record.id === step.questId))) {
      latest = Math.min(latest, timers.get(step.questId)! - (step.time ?? Infinity) * 60_000);
      timers.delete(step.questId);
    }
    if (step.kind === "accept") timers.delete(step.questId);
    if (!timers.size) break;
  }
  return Number.isFinite(latest) ? latest : undefined;
}

export function routeTimerExpired(guide: Pick<Guide, "timedStartBy">, now = Date.now()): boolean {
  return guide.timedStartBy != null && now >= guide.timedStartBy;
}
