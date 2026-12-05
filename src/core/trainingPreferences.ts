import type { CharacterProfile, GuideStep, PlanPreferences } from "./types";

function skillValue(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 300;
}

function professionId(id: unknown): id is number {
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0;
}

export function validTrainingPreferences(prefs: { routineClassTraining?: unknown; professionTargets?: unknown }): boolean {
  if (prefs.routineClassTraining !== undefined && typeof prefs.routineClassTraining !== "boolean") return false;
  const rows = prefs.professionTargets;
  return rows === undefined || Array.isArray(rows) && rows.length <= 12 &&
    rows.every(row => row && professionId(row.id) && skillValue(row.target)) &&
    new Set(rows.map(row => row.id)).size === rows.length;
}

export function validProfessionProgress(value: unknown): value is NonNullable<GuideStep["professionProgress"]> {
  if (!value || typeof value !== "object" || !("id" in value) || !professionId(value.id)) return false;
  return ("skill" in value && skillValue(value.skill) && !("cap" in value)) ||
    ("cap" in value && skillValue(value.cap) && !("skill" in value));
}

/** Coverage of the plan. Actual skill gains are confirmed by the game. */
export function trainingCoverage(prefs: PlanPreferences, character: CharacterProfile, steps: GuideStep[]) {
  const goals = prefs.professionTargets ?? [];
  if (!goals.length) return [];
  const best = new Map((character.professions ?? []).map(row => [row.id, row.skill]));
  for (const step of steps) {
    const progress = step.professionProgress;
    if (progress) best.set(progress.id, Math.max(best.get(progress.id) ?? 0, progress.skill ?? 1));
  }
  return goals.map(({id, target}) => ({id, target, planned: Math.min(target, best.get(id) ?? 0)}));
}


export function hasManualTraining(steps: GuideStep[]): boolean {
  return steps.some(step => !step.questId && (step.kind === "profession" || step.kind === "train"));
}
