import type {
  AppSettings,
  CharacterProfile,
  Dataset,
  FactionInfo,
  Guide,
  GuideProgress,
  GuideStep,
  PlanPreferences,
  ProfessionState,
  QuestLogEntry,
  ReputationGoal,
  ReputationState,
  Standing,
  CurrentStanding,
  StepKind,
} from "./types";
import { dungeonForArea, questXpFactor, xpForLevel } from "./data";

export const STANDINGS: { key: Standing; label: string; points: number }[] = [
  { key: "friendly", label: "Friendly", points: 3000 },
  { key: "honored", label: "Honored", points: 9000 },
  { key: "revered", label: "Revered", points: 21000 },
  { key: "exalted", label: "Exalted", points: 42000 },
];

export function standingPoints(standing: Standing): number {
  return STANDINGS.find((entry) => entry.key === standing)?.points ?? 0;
}

/** Keep the first goal in each mutually exclusive group; later conflicts are dropped. */
export function filterExclusiveGoals(
  goals: ReputationGoal[],
  factions: Map<number, FactionInfo>,
): ReputationGoal[] {
  const seen = new Set<number>();
  return goals.filter((goal) => {
    const faction = factions.get(goal.factionId);
    if (faction?.exclusiveWith?.some((id) => seen.has(id))) return false;
    seen.add(goal.factionId);
    return true;
  });
}

export function standingFor(points: number): CurrentStanding {
  if (points < -6000) return "hated";
  if (points < -3000) return "hostile";
  if (points < 0) return "unfriendly";
  let result: Standing = "neutral";
  for (const entry of STANDINGS) {
    if (points >= entry.points) result = entry.key;
  }
  return result;
}

export function standingLabel(standing: CurrentStanding): string {
  return REPUTATION_STANDINGS.find(entry => entry.key === standing)?.label ?? standing;
}

/** The client numbers standings 1 (Hated) to 8 (Exalted). */
export const REPUTATION_STANDINGS: { index: number; key: string; label: string; color: string }[] = [
  { index: 1, key: "hated", label: "Hated", color: "#c0392b" },
  { index: 2, key: "hostile", label: "Hostile", color: "#e06a5a" },
  { index: 3, key: "unfriendly", label: "Unfriendly", color: "#e0a05a" },
  { index: 4, key: "neutral", label: "Neutral", color: "#9aa4b2" },
  { index: 5, key: "friendly", label: "Friendly", color: "#5fd97a" },
  { index: 6, key: "honored", label: "Honored", color: "#4fc3f7" },
  { index: 7, key: "revered", label: "Revered", color: "#b48cff" },
  { index: 8, key: "exalted", label: "Exalted", color: "#f0cf7a" },
];

export function reputationStanding(index: number) {
  return REPUTATION_STANDINGS.find((entry) => entry.index === index) ?? REPUTATION_STANDINGS[3];
}

export function standingIndex(standing: Standing): number {
  return { neutral: 4, friendly: 5, honored: 6, revered: 7, exalted: 8 }[standing] ?? 4;
}

/** How far the bar has filled inside the current standing. */
export function reputationProgress(reputation: ReputationState): number {
  if (reputation.standing >= 8) return 1;
  const span = reputation.max - reputation.min;
  if (span <= 0) return 0;
  return Math.max(0, Math.min(1, (reputation.value - reputation.min) / span));
}

export function reputationPointsLabel(reputation: ReputationState): string {
  if (reputation.standing >= 8) return "Maximum standing";
  const span = Math.max(0, reputation.max - reputation.min);
  const earned = Math.max(0, reputation.value - reputation.min);
  return `${earned.toLocaleString()} / ${span.toLocaleString()} rep`;
}

export function defaultSettings(): AppSettings {
  return {
    wowDir: "",
    addonInstalled: false,
    addonVersion: null,
    onboardingDone: false,
    theme: "midnight",
    compactSidebar: false,
  };
}

export function defaultPreferences(targetLevel = 60): PlanPreferences {
  return {
    targetLevel,
    professions: [],
    preferredZones: [],
    excludedZones: [],
    dungeons: [],
    mandatoryDungeons: [],
    reputationGoals: [],
    includeClassQuests: true,
  };
}

export function emptyCharacter(race = 1, classId = 1, level = 1): CharacterProfile {
  return {
    name: "New character",
    race,
    class: classId,
    level,
    xp: 0,
    questsDone: [],
    questLog: [],
    professions: [],
    source: "manual",
  };
}

export function cloneGuide(guide: Guide): Guide {
  return {
    ...guide,
    id: makeId(),
    name: `${guide.name} (copy)`,
    createdAt: new Date().toISOString(),
    character: { ...guide.character, questsDone: [...guide.character.questsDone], questLog: [...guide.character.questLog] },
    preferences: {
      ...guide.preferences,
      professions: [...guide.preferences.professions],
      preferredZones: [...guide.preferences.preferredZones],
      excludedZones: [...guide.preferences.excludedZones],
      dungeons: [...(guide.preferences.dungeons ?? [])],
      mandatoryDungeons: [...(guide.preferences.mandatoryDungeons ?? [])],
      reputationGoals: [...(guide.preferences.reputationGoals ?? [])],
    },
    steps: guide.steps.map((s) => ({ ...s })),
    summary: { ...guide.summary, zones: guide.summary.zones.map((z) => ({ ...z })), xpBreakdown: { ...guide.summary.xpBreakdown }, levelCurve: guide.summary.levelCurve.map((p) => ({ ...p })), professions: [...guide.summary.professions] },
  };
}

export function createProgress(guide: Guide, profile?: CharacterProfile | null): GuideProgress {
  return {
    guideId: guide.id,
    completed: [],
    currentStepId: guide.steps[0]?.id ?? null,
    level: profile?.level ?? guide.summary.startLevel,
    xp: profile?.xp ?? 0,
    source: "manual",
    updatedAt: new Date().toISOString(),
  };
}

export function markStep(progress: GuideProgress, guide: Guide, stepId: string, done: boolean): GuideProgress {
  const set = new Set(progress.completed);
  if (done) set.add(stepId);
  else set.delete(stepId);
  const current = guide.steps.find((s) => !set.has(s.id));
  return {
    ...progress,
    completed: [...set],
    currentStepId: current?.id ?? null,
    updatedAt: new Date().toISOString(),
    source: "manual",
  };
}

export function advanceStep(progress: GuideProgress, guide: Guide, direction: 1 | -1 = 1): GuideProgress {
  const completed = new Set(progress.completed);
  const currentIndex = Math.max(0, guide.steps.findIndex((s) => s.id === progress.currentStepId));
  if (direction > 0) {
    const step = guide.steps[currentIndex];
    if (step) completed.add(step.id);
    const next = guide.steps.find((s) => !completed.has(s.id));
    return { ...progress, completed: [...completed], currentStepId: next?.id ?? null, updatedAt: new Date().toISOString(), source: "manual" };
  }
  const previous = guide.steps[Math.max(0, currentIndex - 1)];
  if (previous) completed.delete(previous.id);
  return { ...progress, completed: [...completed], currentStepId: previous?.id ?? guide.steps[0]?.id ?? null, updatedAt: new Date().toISOString(), source: "manual" };
}

export function progressFraction(guide: Guide, progress: GuideProgress): number {
  if (!guide.steps.length) return 0;
  const done = guide.steps.filter((s) => progress.completed.includes(s.id)).length;
  return done / guide.steps.length;
}

export function currentStep(guide: Guide, progress: GuideProgress): GuideStep | null {
  return guide.steps.find((s) => s.id === progress.currentStepId) ?? guide.steps.find((s) => !progress.completed.includes(s.id)) ?? null;
}

export function nextSteps(guide: Guide, progress: GuideProgress, count = 4): GuideStep[] {
  const done = new Set(progress.completed);
  const currentIndex = progress.currentStepId ? guide.steps.findIndex((s) => s.id === progress.currentStepId) : 0;
  return guide.steps.slice(Math.max(0, currentIndex + 1)).filter((s) => !done.has(s.id)).slice(0, count);
}

export function completedCount(progress: GuideProgress): number {
  return progress.completed.length;
}

/** Merge an addon profile into a guide's progress. */
const OBJECTIVE_KINDS = new Set<StepKind>(["kill", "collect", "use", "talk", "explore"]);

export function applyProfile(
  dataset: Dataset,
  guide: Guide,
  progress: GuideProgress,
  profile: CharacterProfile,
): GuideProgress {
  const completed = new Set(progress.completed);
  const doneIds = new Set<number>(profile.questsDone ?? []);

  // Quests the player is carrying. An accept step is done, and when every objective is
  // ticked the objective steps are done too, which leaves the turn-in as the next step.
  const logTitles = new Set<string>();
  const logById = new Map<number, QuestLogEntry>();
  for (const entry of profile.questLog ?? []) {
    logTitles.add(normalize(entry.title));
    const id = entry.questId ?? dataset.quests.find((quest) => normalize(quest.name) === normalize(entry.title))?.id;
    if (id) logById.set(id, entry);
  }
  const readyIds = new Set<number>();
  for (const [id, entry] of logById) {
    if (entry.objectives?.length && entry.objectives.every((objective) => objective.done)) readyIds.add(id);
  }

  for (const step of guide.steps) {
    if (step.questId && doneIds.has(step.questId)) {
      completed.add(step.id);
      continue;
    }
    if (!step.questId) continue;
    const inLog = logById.has(step.questId) || (step.questName ? logTitles.has(normalize(step.questName)) : false);
    if (!inLog) continue;
    if (step.kind === "accept") completed.add(step.id);
    else if (readyIds.has(step.questId) && OBJECTIVE_KINDS.has(step.kind)) completed.add(step.id);
  }
  const current = guide.steps.find((s) => !completed.has(s.id)) ?? null;
  return {
    ...progress,
    completed: [...completed],
    currentStepId: current?.id ?? null,
    level: Math.max(progress.level, profile.level),
    xp: profile.xp,
    source: "addon",
    updatedAt: new Date().toISOString(),
  };
}

function normalize(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export function guideLevelProgress(dataset: Dataset, guide: Guide, progress: GuideProgress): { level: number; xp: number; needed: number; fraction: number } {
  const level = progress.level ?? guide.summary.startLevel;
  const needed = xpForLevel(dataset.meta, level) || 1;
  const xp = Math.max(0, progress.xp ?? 0);
  return { level, xp, needed, fraction: Math.max(0, Math.min(1, xp / needed)) };
}

export function estimateQuestXp(dataset: Dataset, guide: Guide, level: number): number {
  return guide.steps
    .filter((s) => s.kind === "turnin" && s.questId)
    .reduce((sum, step) => {
      const quest = step.questId ? dataset.questById.get(step.questId) : undefined;
      return sum + (quest ? quest.xp * questXpFactor(level, quest.level) : 0);
    }, 0);
}

export function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0m";
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours <= 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function formatXp(xp: number): string {
  if (xp >= 1_000_000) return `${(xp / 1_000_000).toFixed(1)}M`;
  if (xp >= 1_000) return `${(xp / 1_000).toFixed(1)}k`;
  return `${Math.round(xp)}`;
}

export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function formatMoney(copper: number): string {
  const total = Math.round(copper || 0);
  const absolute = Math.abs(total);
  const gold = Math.floor(absolute / 10_000);
  const silver = Math.floor((absolute % 10_000) / 100);
  const rest = absolute % 100;
  const parts: string[] = [];
  if (gold > 0) parts.push(`${gold.toLocaleString()}g`);
  if (silver > 0) parts.push(`${silver}s`);
  if (rest > 0 || parts.length === 0) parts.push(`${rest}c`);
  return `${total < 0 ? "-" : ""}${parts.join(" ")}`;
}

export function formatDurationLong(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0 minutes";
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours <= 0) return `${mins} min`;
  return `${hours}h ${mins}m`;
}

export function professionState(name: string, id: number, skill = 0, max = 75): ProfessionState {
  return { id, name, skill, max };
}

export function sanitizeProfile(profile: Partial<CharacterProfile>, dataset: Dataset): CharacterProfile {
  const race = dataset.meta.races.some((r) => r.id === profile.race) ? profile.race! : 1;
  const cls = dataset.meta.classes.some((c) => c.id === profile.class) ? profile.class! : 1;
  const level = Math.max(1, Math.min(60, Math.round(profile.level ?? 1)));
  const zone =
    profile.zone != null && (dataset.zoneById.has(profile.zone) || dungeonForArea(dataset, profile.zone))
      ? profile.zone
      : dataset.zones.find((z) => z.name.toLowerCase() === String(profile.zoneName ?? "").toLowerCase())?.id;
  return {
    name: profile.name?.trim() || "Imported character",
    realm: profile.realm,
    race,
    class: cls,
    level,
    xp: Math.max(0, Math.round(profile.xp ?? 0)),
    xpMax: profile.xpMax,
    rested: profile.rested,
    zone,
    zoneName: profile.zoneName,
    x: profile.x,
    y: profile.y,
    hearth: profile.hearth?.trim() || undefined,
    questsDone: (profile.questsDone ?? []).map((q) => (typeof q === "number" ? q : Number(q))).filter((n) => Number.isFinite(n)),
    questLog: (profile.questLog ?? []).map((q) => ({ title: q.title, questId: q.questId, objectives: q.objectives })),
    professions: (profile.professions ?? []).map((p) => ({ id: Number(p.id), name: String(p.name), skill: Number(p.skill || 0), max: Number(p.max || 0) })),
    reputations: (profile.reputations ?? [])
      .map((r) => ({
        id: Number(r.id),
        name: String(r.name ?? ""),
        standing: Math.max(1, Math.min(8, Math.round(Number(r.standing) || 4))),
        value: Number(r.value || 0),
        min: Number(r.min || 0),
        max: Number(r.max || 0),
        atWar: Boolean(r.atWar),
      }))
      .filter((r) => r.id > 0),
    source: profile.source ?? "manual",
    updatedAt: profile.updatedAt ?? new Date().toISOString(),
  };
}
