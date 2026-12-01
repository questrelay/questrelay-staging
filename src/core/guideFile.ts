import type { CharacterProfile, Guide } from "./types";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isStoredProfile(value: unknown): value is CharacterProfile {
  return isRecord(value) && typeof value.name === "string"
    && Number.isInteger(value.race) && Number.isInteger(value.class) && Number.isInteger(value.level)
    && Number.isFinite(value.xp) && Array.isArray(value.questsDone) && Array.isArray(value.questLog)
    && Array.isArray(value.professions) && (value.source === "addon" || value.source === "manual");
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
  return { ...value, format: "questrelay" } as Guide;
}
