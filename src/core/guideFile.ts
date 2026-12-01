import type { CharacterProfile, Guide, GuideStep } from "./types";
import savedSites from "./savedLootWaypoints.json";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isStoredProfile(value: unknown): value is CharacterProfile {
  return isRecord(value) && typeof value.name === "string"
    && Number.isInteger(value.race) && Number.isInteger(value.class) && Number.isInteger(value.level)
    && Number.isFinite(value.xp) && Array.isArray(value.questsDone) && Array.isArray(value.questLog)
    && Array.isArray(value.professions) && (value.source === "addon" || value.source === "manual");
}

const savedLootSites = new Map(savedSites.flatMap(site => site.quests.map(id => [id, site] as const)));

function repairLootWaypoints(steps: GuideStep[]): GuideStep[] {
  let repaired: GuideStep[] | undefined;
  for (const [i, step] of steps.entries()) {
    if (step.kind !== "collect" || !step.questId || (step.objectiveRefs?.length ?? 0) > 1) continue;
    const site = savedLootSites.get(step.questId);
    if (!site || typeof step.detail !== "string" || !step.detail.startsWith(`Loot from ${site.oldNpc} · Quest: `) ||
      (site.minItems && Number(step.title.match(/×(\d+)$/)?.[1] ?? 0) < site.minItems)) continue;
    const atOldPin = (point: Pick<GuideStep, "zone" | "x" | "y"> | undefined) =>
      point?.zone === site.zone && point.x === site.oldX && point.y === site.oldY;
    if (!atOldPin(step)) continue;
    const destination = { zone: site.zone, x: site.x, y: site.y, z: site.z };
    repaired ??= steps.slice();
    repaired[i] = { ...repaired[i], ...destination, detail: step.detail.replace(`Loot from ${site.oldNpc}`, `Loot from ${site.npc}`),
      ...(site.minCombatLevel && { minCombatLevel: Math.max(site.minCombatLevel, step.minCombatLevel ?? 0) }), walkPath: undefined };
    // A separate travel card can own the pin, or a flight can own just the walk after landing.
    const before = repaired[i - 1];
    if (before) {
      const movedPin = before.kind === "travel" && atOldPin(before);
      const movedDestination = atOldPin(before.journeyDestination);
      if (movedPin || movedDestination || (!before.journeyDestination && before.arrivalPath)) {
        repaired[i - 1] = { ...before, arrivalPath: undefined,
          ...(movedPin && { ...destination, walkPath: undefined }),
          ...(movedDestination && { journeyDestination: destination }) };
        if ((movedPin || movedDestination) && atOldPin(step.walkFrom)) repaired[i].walkFrom = destination;
      }
    }
    const after = repaired[i + 1];
    if (after && (!after.walkFrom || atOldPin(after.walkFrom))) {
      repaired[i + 1] = { ...after, walkPath: undefined, walkFrom: after.walkFrom && destination };
    }
  }
  return repaired ?? steps;
}

/** Version-one exports used the product name as their format tag. Identify older files by
 * the Forever guide schema and, for a library or backup, its own matching namespace. */
export function readGuideFile(value: unknown, expectedFormat?: string): Guide | null {
  if (!isRecord(value) || typeof value.format !== "string" || !/^[a-z][a-z0-9-]*$/.test(value.format)
    || (expectedFormat !== undefined && value.format !== expectedFormat)
    || value.version !== 1 || value.edition !== "forever" || typeof value.id !== "string" || !value.id
    || typeof value.name !== "string" || typeof value.createdAt !== "string"
    || !Number.isFinite(Date.parse(value.createdAt)) || !isStoredProfile(value.character)) return null;
  const prefs = value.preferences, summary = value.summary;
  if (!isRecord(prefs) || !Number.isInteger(prefs.targetLevel) || !Array.isArray(prefs.professions)
    || !Array.isArray(prefs.preferredZones) || !Array.isArray(prefs.excludedZones)
    || !isRecord(summary) || !Number.isInteger(summary.startLevel) || !Number.isInteger(summary.targetLevel)
    || !Number.isInteger(summary.questCount) || !Number.isFinite(summary.estimatedMinutes)
    || !Array.isArray(summary.zones) || !summary.zones.every(isRecord)
    || !Array.isArray(summary.professions) || !Array.isArray(summary.levelCurve) || !summary.levelCurve.every(isRecord)
    || !isRecord(summary.xpBreakdown) || !Number.isFinite(summary.xpBreakdown.quests)
    || !Array.isArray(value.steps) || !value.steps.every(step => isRecord(step)
      && typeof step.id === "string" && typeof step.kind === "string" && typeof step.title === "string"
      && Number.isInteger(step.zone) && typeof step.zoneName === "string")) return null;
  const guide = { ...value, format: "questrelay" } as Guide;
  guide.steps = repairLootWaypoints(guide.steps);
  return guide;
}
