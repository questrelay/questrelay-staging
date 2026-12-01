import type { CharacterProfile, Guide, GuideStep } from "./types";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isStoredProfile(value: unknown): value is CharacterProfile {
  return isRecord(value) && typeof value.name === "string"
    && Number.isInteger(value.race) && Number.isInteger(value.class) && Number.isInteger(value.level)
    && Number.isFinite(value.xp) && Array.isArray(value.questsDone) && Array.isArray(value.questLog)
    && Array.isArray(value.professions) && (value.source === "addon" || value.source === "manual");
}

const stripMinerCamp = { zone: 33, x: 41.55, y: 43.48, z: 40 };
function atVerifonix(point: Pick<GuideStep, "zone" | "x" | "y"> | undefined): boolean {
  return point?.zone === 33 && point.x === 36.41 && point.y === 55.94;
}

function repairCrystalWaypoint(steps: GuideStep[]): GuideStep[] {
  let repaired: GuideStep[] | undefined;
  for (const [i, step] of steps.entries()) {
    if (step.kind !== "collect" || step.questId !== 600 || !atVerifonix(step)
      || step.detail !== "Loot from Verifonix · Quest: Venture Company Mining" || (step.objectiveRefs?.length ?? 0) > 1) continue;
    repaired ??= steps.slice();
    repaired[i] = { ...step, ...stripMinerCamp, detail: "Loot from Venture Co. Strip Miner · Quest: Venture Company Mining", walkPath: undefined };
    // A separate travel card can own the pin, or a flight can own just the walk after landing.
    const before = repaired[i - 1];
    if (before) {
      const movedPin = before.kind === "travel" && atVerifonix(before);
      const movedDestination = atVerifonix(before.journeyDestination);
      if (movedPin || movedDestination || (!before.journeyDestination && before.arrivalPath)) {
        repaired[i - 1] = { ...before, arrivalPath: undefined,
          ...(movedPin && { ...stripMinerCamp, walkPath: undefined }),
          ...(movedDestination && { journeyDestination: stripMinerCamp }) };
        if ((movedPin || movedDestination) && atVerifonix(step.walkFrom)) repaired[i].walkFrom = stripMinerCamp;
      }
    }
    const after = repaired[i + 1];
    if (after && (!after.walkFrom || atVerifonix(after.walkFrom))) {
      repaired[i + 1] = { ...after, walkPath: undefined, walkFrom: after.walkFrom && stripMinerCamp };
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
  guide.steps = repairCrystalWaypoint(guide.steps);
  return guide;
}
