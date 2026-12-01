import {
  bestObjectiveLocation,
  bestLocation,
  classInfo,
  dungeonForArea,
  factionAvailable,
  hasClass,
  hasRace,
  isClassQuest,
  isProfessionQuest,
  mobXp,
  professionName,
  questEndLocation,
  questStartLocation,
  questXpFactor,
  raceInfo,
  travelEstimate,
  xpForLevel,
  zoneDistance,
  zoneName,
} from "./data";
import type {
  CharacterProfile,
  Dataset,
  Dungeon,
  EntityRef,
  FlightPoint,
  Guide,
  GuideStep,
  GuideSummary,
  Inn,
  Location,
  PlanPreferences,
  PlanProgress,
  PlanRequest,
  Quest,
  QuestObjective,
  RepeatableQuest,
  Standing,
  StepKind,
  ZoneSummary,
} from "./types";
import { filterExclusiveGoals, standingFor, standingLabel, standingPoints } from "./guide";
import { applyPlanningOverrides } from "./planningOverrides";
import { INN_PLACES, innForHearth } from "./innPlaces";
import { nearestAuctionHouse } from "./auctionHouses";
import { ENGINEERING_SUMMONS, MARKET_CRAFTS } from "./foreverData";
import { clampReputation, expiringKills, factionGain, killStandings, passesRepGate, startingReputation } from "./reputationSources";
import { PlannerQuestIndex, regionOf, type PlannedObjective } from "./plannerIndex";
import { FlightRoutes } from "./flightRoutes";
import { prerequisiteOrders } from "./reputationPrerequisites";
import { orderReputationQuests, type ReputationQuestStop } from "./reputationOrder";

const MAX_STEPS = 6000;
const ESTIMATED_DELIVERY_LIMIT = 50;

interface Point {
  zone?: number | null;
  x?: number | null;
  y?: number | null;
}

interface PlannerState {
  dataset: Dataset;
  index: PlannerQuestIndex;
  flights: FlightRoutes;
  request: PlanRequest;
  prefs: PlanPreferences;
  character: CharacterProfile;
  level: number;
  xp: number;
  minutes: number;
  position: Point;
  /** Walking already charged to the clock, to be attached to the next action. */
  pendingWalkMinutes?: number;
  done: Set<number>;
  /** Quests already in the player's log: no accept step, no travel to the giver. */
  inLog: Set<number>;
  /** Quests in the log whose objectives are all done: only the turn-in is left. */
  ready: Set<number>;
  /** Quests completed but not turned in yet; the route can turn them in later. */
  pendingTurnIns: Set<number>;
  /** Quests whose XP is already counted in a dungeon run step. */
  xpCounted: Set<number>;
  /** Dungeons already run: a selected dungeon is run once, not once per new quest. */
  dungeonRunsDone: Set<number>;
  steps: GuideStep[];
  stepId: number;
  breakdown: GuideSummary["xpBreakdown"];
  levelCurve: { level: number; minutes: number; xp: number; stepId?: string }[];
  questCount: number;
  classQuests: number;
  dungeonRuns: number;
  xpTotal: number;
  reputation: Map<number, number>;
  repFactions: Set<number>;
  repTargets: Map<number, Standing>;
  repSources: Map<number, RepeatableQuest>;
  repTurnIns: Map<number, number>;
  preservedReputation?: Map<number, number>;
  postQuestDeficits?: ReadonlyMap<number, number>;
  lockedRegion: number | null;
  visitedRegions: Set<number>;
  cancelled: boolean;
  onProgress?: (p: PlanProgress) => void;
  signal?: AbortSignal;
  lastYield: number;
  /** Randomized search: seed stream, score jitter and how often to take a non-best pick. */
  rng?: () => number;
  jitter?: number;
  explore?: number;
}

interface Candidate {
  kind: "quest" | "dungeon" | "pickup" | "turnin";
  quest?: Quest;
  dungeon?: Dungeon;
  dungeonQuests?: Quest[];
  score: number;
  xp: number;
  minutes: number;
  start: Location | null;
  end: Location | null;
  crossRegion?: boolean;
}

// Route construction appends steps. The finishing passes replace steps when
// retiming them, so two alternatives can share the immutable leveling prefix.
function forkPlannerState(state: PlannerState): PlannerState {
  return {
    ...state,
    position: { ...state.position },
    done: new Set(state.done),
    inLog: new Set(state.inLog),
    ready: new Set(state.ready),
    pendingTurnIns: new Set(state.pendingTurnIns),
    xpCounted: new Set(state.xpCounted),
    dungeonRunsDone: new Set(state.dungeonRunsDone),
    visitedRegions: new Set(state.visitedRegions),
    reputation: new Map(state.reputation),
    repTurnIns: new Map(state.repTurnIns),
    preservedReputation: state.preservedReputation && new Map(state.preservedReputation),
    steps: state.steps.slice(),
    levelCurve: state.levelCurve.slice(),
    breakdown: { ...state.breakdown },
  };
}

function questIdByTitle(dataset: Dataset, title: string): number | undefined {
  const wanted = title.trim().toLowerCase();
  if (!wanted) return undefined;
  return dataset.quests.find((quest) => quest.name.toLowerCase() === wanted)?.id;
}

export interface RouteVariation {
  seed: number;
  jitter?: number;
  explore?: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface PlanOptions {
  onProgress?: (p: PlanProgress) => void;
  signal?: AbortSignal;
  variation?: RouteVariation;
  background?: boolean;
  exactDungeonStops?: boolean;
  batchLookahead?: "late" | "full";
  reputationSeed?: number;
  preserveDeficits?: ReadonlyMap<number, number>;
  levelingDeficits?: ReadonlyMap<number, number>;
  onLevelingGrind?: (decision: number) => void;
  onLevelingComplete?: (state: PlannerState) => void;
  trace?: RouteTrace;
  repair?: RouteRepair;
}

interface Checkpoint {
  at: number;
  state: PlannerState;
}

interface RouteTrace {
  actions: string[];
  branches: number[];
  checkpoints: Checkpoint[];
  stride: number;
  reputationSeed?: number;
  exactDungeonStops?: boolean;
}

interface RouteRepair {
  parent: RouteTrace;
  checkpoint: Checkpoint;
  at: number;
  rank: number;
}

function executeCandidate(state: PlannerState, best: Candidate, exactDungeonStops: boolean): void {
  if (best.kind === "dungeon" && best.dungeon) {
    // An earlier arrival can change a later hearth cooldown. Search scores
    // exact tours against the incumbent when inns are available.
    runDungeon(state, best.dungeon, best.dungeonQuests ?? [], exactDungeonStops);
    // Stay where the run and its turn-ins left us, not where we entered.
    const region = regionOf(state.position.zone);
    if (region != null) state.lockedRegion = region;
  } else if (best.kind === "pickup" && best.quest && best.dungeon) {
    const region = regionOf(best.start?.zone);
    if (region != null) state.lockedRegion = region;
    addPickup(state, best.quest, best.dungeon);
  } else if (best.kind === "turnin" && best.quest) {
    const region = regionOf(best.start?.zone);
    if (region != null) state.lockedRegion = region;
    addTurnIn(state, best.quest);
  } else if (best.quest) {
    const region = regionOf(best.quest.zone);
    if (state.lockedRegion && region != null && region !== state.lockedRegion) {
      state.visitedRegions.add(state.lockedRegion);
    }
    if (region != null) state.lockedRegion = region;
    addQuestBatch(state, best.quest);
    // A batch may end at a turn-in outside the seed's region.
    const after = regionOf(state.position.zone);
    if (after != null) state.lockedRegion = after;
  }
}

function actionKey(candidate: Candidate): string {
  return `${candidate.kind}/${candidate.quest?.id ?? 0}/${candidate.dungeon?.id ?? 0}`;
}

function checkpointRoute(trace: RouteTrace, at: number, state: PlannerState): void {
  if (at % trace.stride) return;
  if (trace.checkpoints.length >= 32) {
    trace.stride *= 2;
    trace.checkpoints = trace.checkpoints.filter(point => point.at % trace.stride === 0);
    if (at % trace.stride) return;
  }
  trace.checkpoints.push({ at, state: forkPlannerState(state) });
}

/** If a finishing replay inserted an earlier farm, only the prefix preceding
 * that insertion is a valid starting state for repairing the winning guide. */
function retainSharedPrefix(trace: RouteTrace | undefined, firstChangedDecision: number): void {
  if (!trace) return;
  trace.actions.length = Math.min(trace.actions.length, firstChangedDecision + 1);
  trace.branches = trace.branches.filter(at => at <= firstChangedDecision);
  trace.checkpoints = trace.checkpoints.filter(point => point.at <= firstChangedDecision);
}

/** An optimizer's variations all use the same character, data corrections and indexes. */
export function createRoutePlanner(dataset: Dataset, request: PlanRequest) {
  const character = characterAtOutdoorStart(dataset, request.character);
  // Fill known gaps for item-started quests and faction-specific turn-ins before
  // anything reads the quest table.
  dataset = applyPlanningOverrides(dataset, character);
  const index = new PlannerQuestIndex(dataset, request);
  const flights = new FlightRoutes(dataset);
  const run = (options: PlanOptions) => generateRoute(dataset, index, flights, request, character, options);
  const expiringGoals = expiringKillGoals(dataset, request);
  const gatedGoals = new Set<number>();
  if (request.preferences.reputationGoals?.length && dataset.mobReputation.length) {
    for (const quest of dataset.quests) {
      if (!quest.minRepGate && !quest.repObjectives?.length) continue;
      for (const gain of quest.reputationRewards) if (gain.amount > 0) gatedGoals.add(gain.faction);
    }
    for (const delivery of dataset.repeatables) {
      const quest = dataset.questById.get(delivery.id);
      if (!delivery.minRepGate && !quest?.minRepGate && !quest?.repObjectives?.length) continue;
      for (const gain of delivery.rewards) if (gain.amount > 0) gatedGoals.add(gain.faction);
    }
  }
  return async (options: PlanOptions = {}): Promise<Guide> => {
    if (!request.preferences.reputationGoals?.some(goal => expiringGoals.has(goal.factionId) || gatedGoals.has(goal.factionId))) return run(options);
    let levelingEnd: PlannerState | undefined;
    let finish: PlanProgress | undefined;
    let done: PlanProgress | undefined;
    const onProgress = options.onProgress;
    const late = await run({ ...options, onLevelingComplete: state => { levelingEnd = forkPlannerState(state); },
      onProgress: onProgress && (progress => {
      if (progress.phase === "finish") finish = progress;
      else if (progress.phase === "done") done = progress;
      else onProgress(progress);
    }) });
    const lateScore = scoreRoute(late);
    const deficits = new Map<number, number>();
    for (const goal of late.summary.reputations) {
      if (!goal.reached && (expiringGoals.has(goal.factionId) || gatedGoals.has(goal.factionId))) {
        deficits.set(goal.factionId, goal.targetPoints - goal.earned);
      }
    }
    let guide = late;
    if (levelingEnd && lateScore.reached && deficits.size) {
      // First try preserving points entirely after leveling. Earlier farms
      // can change XP and make a different set of leveling quests available.
      levelingEnd.onProgress = undefined;
      const afterLevel = finishGuide(levelingEnd, { ...options, preserveDeficits: deficits });
      if (improvesStandings(afterLevel, guide)) guide = afterLevel;
    }
    const levelingDeficits = new Map(guide.summary.reputations
      .filter(goal => !goal.reached && expiringGoals.has(goal.factionId))
      .map(goal => [goal.factionId, goal.targetPoints - goal.earned]));
    if (lateScore.reached && request.character.level < late.summary.targetLevel && levelingDeficits.size) {
      let firstChange = Infinity;
      const repair = options.repair;
      const early = await run({
        ...options, onProgress: undefined, trace: undefined, preserveDeficits: deficits, levelingDeficits,
        // An expiring source may occur even before a repaired suffix.
        repair: repair && { ...repair, checkpoint: repair.parent.checkpoints[0] },
        onLevelingGrind: decision => { firstChange = Math.min(firstChange, decision); },
      });
      if (improvesStandings(early, guide)) {
        guide = early;
        if (Number.isFinite(firstChange)) retainSharedPrefix(options.trace, firstChange);
      }
    }
    for (const progress of [finish, done]) {
      if (progress) onProgress?.({ ...progress, level: guide.summary.reachedLevel, minutes: guide.summary.estimatedMinutes,
        steps: guide.steps.length, partialSteps: guide.steps });
    }
    return guide;
  };
}

function improvesStandings(candidate: Guide, incumbent: Guide): boolean {
  const next = scoreRoute(candidate);
  const current = scoreRoute(incumbent);
  const goals = incumbent.summary.reputations;
  return next.reached && next.missingMandatory <= current.missingMandatory &&
    goals.every(g => next.reputationDeficits[g.factionId] <= current.reputationDeficits[g.factionId]) &&
    goals.some(g => next.reputationDeficits[g.factionId] < current.reputationDeficits[g.factionId]);
}

/** A second replay is useful only for selected rewards that can expire or
 * round down to zero as an outdoor mob turns gray. */
function expiringKillGoals(dataset: Dataset, request: PlanRequest): Set<number> {
  const selected = new Set((request.preferences.reputationGoals ?? []).map(goal => goal.factionId));
  const possible = new Set<number>();
  if (!selected.size) return possible;
  const side = raceInfo(dataset, request.character.race)?.faction;
  const level = request.character.level;
  const target = Math.min(60, Math.max(level + 1, request.preferences.targetLevel));
  const grayAt = (at: number) => at - 1 - Math.floor(at / 5);
  for (const mob of dataset.mobReputation) {
    if (!mob.outdoor || mob.minLevel == null || mob.minLevel > target ||
        !mob.locations.some(loc => loc.zone && !request.preferences.excludedZones.includes(loc.zone))) continue;
    const turnsGray = mob.minLevel > grayAt(level) && mob.minLevel <= grayAt(target);
    for (const award of mob.awards) {
      if (award.amount <= 0 || (award.side && award.side !== side && award.side !== side?.[0])) continue;
      if (selected.has(award.faction) && (award.maxRank < 7 || turnsGray)) possible.add(award.faction);
      for (const effect of award.spillover ?? []) {
        if (effect.rate > 0 && selected.has(effect.faction) && (effect.maxRank < 7 || award.maxRank < 7 || turnsGray)) possible.add(effect.faction);
      }
      if (award.teamParent && turnsGray && selected.has(award.teamParent)) possible.add(award.teamParent);
    }
  }
  return possible;
}

export function planRoute(dataset: Dataset, request: PlanRequest, options: PlanOptions = {}): Promise<Guide> {
  return createRoutePlanner(dataset, request)(options);
}

async function generateRoute(dataset: Dataset, index: PlannerQuestIndex, flights: FlightRoutes, request: PlanRequest, character: CharacterProfile, options: PlanOptions): Promise<Guide> {
  // A goal the character's race can never make progress on would only produce a dead
  // end in the reputation phase, so drop it before planning.
  const reputationGoals = filterExclusiveGoals(
    (request.preferences.reputationGoals ?? []).filter((goal) => {
      const faction = dataset.factionById.get(goal.factionId);
      return !faction || factionAvailable(faction, request.character.race);
    }),
    dataset.factionById,
  );
  // Quests the player is already carrying. The route should not send them back to the
  // giver, and a quest whose objectives are all ticked only needs the turn-in.
  const inLog = new Set<number>();
  const ready = new Set<number>();
  for (const entry of request.character.questLog ?? []) {
    const id = entry.questId ?? questIdByTitle(dataset, entry.title);
    if (!id) continue;
    inLog.add(id);
    if (entry.objectives?.length && entry.objectives.every((objective) => objective.done)) {
      ready.add(id);
    }
  }
  let state: PlannerState = {
    dataset,
    index,
    flights,
    request,
    prefs: {
      ...request.preferences,
      dungeons: request.preferences.dungeons ?? [],
      mandatoryDungeons: request.preferences.mandatoryDungeons ?? [],
      reputationGoals,
    },
    character: { ...character },
    level: clampLevel(request.character.level),
    xp: Math.max(0, request.character.xp || 0),
    minutes: 0,
    position: {
      zone: character.zone ?? startZone(dataset, character),
      x: character.x ?? 50,
      y: character.y ?? 50,
    },
    done: new Set(request.character.questsDone ?? []),
    inLog,
    ready,
    pendingTurnIns: new Set(),
    xpCounted: new Set(),
    dungeonRunsDone: new Set(),
    steps: [],
    stepId: 0,
    breakdown: { quests: 0, mobs: 0, dungeons: 0, exploration: 0 },
    levelCurve: [],
    questCount: 0,
    classQuests: 0,
    dungeonRuns: 0,
    xpTotal: 0,
    reputation: startingReputation(dataset, request.character),
    repSources: new Map(dataset.repeatables.map(r => [r.id, r])),
    repTurnIns: new Map(),
    repFactions: new Set(reputationGoals.map((goal) => goal.factionId)),
    repTargets: new Map(reputationGoals.map((goal) => [goal.factionId, goal.target])),
    lockedRegion: regionOf(character.zone ?? startZone(dataset, character)),
    visitedRegions: new Set(),
    cancelled: false,
    onProgress: options.onProgress,
    signal: options.signal,
    lastYield: 0,
    rng: options.variation ? mulberry32(options.variation.seed) : undefined,
    jitter: options.variation?.jitter ?? 0.3,
    explore: options.variation?.explore ?? 0.08,
  };

  const target = Math.min(60, Math.max(state.level + 1, request.preferences.targetLevel));
  state.prefs.targetLevel = target;
  state.levelCurve.push({ level: state.level, minutes: 0, xp: state.xp });

  state.onProgress?.({
    phase: "filter",
    progress: 0.04,
    message: `Preparing ${dataset.meta.counts.quests.toLocaleString()} quests for ${raceInfo(dataset, state.character.race)?.name ?? "your"} ${classInfo(dataset, state.character.class)?.name ?? "character"}…`,
    questsScanned: 0,
    candidates: 0,
    steps: 0,
    level: state.level,
    minutes: 0,
  });

  const { trace, repair } = options;
  let iterations = 0;
  if (repair) {
    state = forkPlannerState(repair.checkpoint.state);
    // The incumbent may have used a different RNG, callback or cancellation signal.
    state.rng = undefined;
    state.onProgress = options.onProgress;
    state.signal = options.signal;
    iterations = repair.checkpoint.at;
  }
  // Reconsider route choices after a farm, but only charge the expiring
  // headroom of a particular pending reward once before the next action.
  const examinedBeforeAction = new Set<string>();
  while (state.level < target && state.steps.length < MAX_STEPS) {
    throwIfAborted(state);
    const at = iterations;
    if (trace) checkpointRoute(trace, at, state);
    iterations += 1;
    const locked = state.lockedRegion ? state.dataset.zoneById.get(state.lockedRegion) : undefined;
    if (locked && state.level > locked.levelMax + 4) {
      state.visitedRegions.add(state.lockedRegion!);
      state.lockedRegion = null;
    }
    const allCandidates = buildCandidates(state);
    // Work through one region before jumping across the world. This is what
    // makes the route readable: a sequence of stays instead of a zig-zag.
    const inLockedRegion = state.lockedRegion
      ? allCandidates.filter((c) => {
          if (c.kind === "quest" && c.quest) return regionOf(c.quest.zone) === state.lockedRegion;
          if (c.kind === "pickup" || c.kind === "turnin") return regionOf(c.start?.zone) === state.lockedRegion;
          return false;
        })
      : [];
    const dungeonCandidates = allCandidates.filter((c) => c.kind === "dungeon");
    const candidates = inLockedRegion.length ? [...inLockedRegion, ...dungeonCandidates] : allCandidates;
    if (!inLockedRegion.length && state.lockedRegion) {
      state.visitedRegions.add(state.lockedRegion);
      state.lockedRegion = null;
    }
    candidates.sort((a, b) => b.score - a.score);
    let best = candidates[0];
    if (best?.score !== Infinity && state.rng && state.explore && candidates.length > 1 && state.rng() < state.explore) {
      // Take one of the near-best picks now and then, so a variation can explore a
      // different order instead of replaying the same greedy route.
      const window = Math.min(8, candidates.length);
      best = candidates[Math.floor(state.rng() * window)];
    }
    if (!best) break;
    if (options.batchLookahead) best = chooseQuestBatchCandidate(state, candidates, best, target, options.batchLookahead);
    const canChange = candidates.length > 1 && candidates[0].score !== Infinity;
    if (repair && at <= repair.at) {
      const original = repair.parent.actions[at];
      if (at < repair.at) {
        const replay = candidates.find(candidate => actionKey(candidate) === original);
        if (replay && (candidates[0].score !== Infinity || replay.score === Infinity)) best = replay;
      } else if (canChange) {
        const alternatives = candidates.slice(0, 6).filter(candidate => actionKey(candidate) !== original);
        if (alternatives.length) best = alternatives[repair.rank % alternatives.length];
      }
    }
    if (trace) {
      trace.actions.push(actionKey(best));
      if (canChange) trace.branches.push(at);
    }
    const exactStops = options.exactDungeonStops ?? !dataset.inns.length;
    if (options.levelingDeficits && !examinedBeforeAction.has(actionKey(best))) {
      const after = forkPlannerState(state);
      executeCandidate(after, best, exactStops);
      if (preserveExpiringReputation(state, after.reputation, options.levelingDeficits, after.level)) {
        // A farm may change level, location, standings or quest eligibility.
        // Rebuild the legal choices before committing the planned action.
        options.onLevelingGrind?.(at);
        examinedBeforeAction.add(actionKey(best));
        iterations--;
        continue;
      }
      state = after;
    } else {
      executeCandidate(state, best, exactStops);
    }
    examinedBeforeAction.clear();

    const progressEvery = options.background ? 400 : 6;
    if (iterations % progressEvery === 0) {
      const levelProgress = Math.max(0, Math.min(1, (state.level - request.character.level + state.xp / Math.max(1, xpForLevel(dataset.meta, state.level))) / Math.max(1, target - request.character.level)));
      state.onProgress?.({
        phase: "route",
        progress: 0.08 + levelProgress * 0.86,
        message: `Following the route · level ${state.level} · ${state.steps.length} steps`,
        questsScanned: dataset.meta.counts.quests,
        candidates: candidates.length,
        steps: state.steps.length,
        level: state.level,
        minutes: state.minutes,
        partialSteps: state.steps.slice(-40),
      });
      // A worker has no UI to keep responsive, so it should keep the core busy.
      if (!options.background) await yieldToBrowser();
    }
  }

  flushPendingTurnIns(state, options.levelingDeficits);
  return finishGuide(state, options);
}

function finishGuide(state: PlannerState, options: PlanOptions): Guide {
  const { request, dataset } = state;
  const target = state.prefs.targetLevel;
  options.onLevelingComplete?.(state);
  const originalOrder = state.level >= target && state.repTargets.size ? forkPlannerState(state) : null;
  const exactDungeonStops = options.exactDungeonStops ?? !dataset.inns.length;
  const reordered = addReputationPhase(state, true, options.reputationSeed, options.preserveDeficits, exactDungeonStops);
  polishRoute(state);
  applyHearthstone(state);
  let summary = summarize(state);
  if (originalOrder && reordered) {
    addReputationPhase(originalOrder, false, options.reputationSeed, options.preserveDeficits, exactDungeonStops);
    polishRoute(originalOrder);
    applyHearthstone(originalOrder);
    const incumbent = summarize(originalOrder);
    const required = state.prefs.mandatoryDungeons;
    if (!betterRoute(routeScore(summary, state.steps, required), routeScore(incumbent, originalOrder.steps, required))) {
      state = originalOrder;
      summary = incumbent;
    }
  }
  throwIfAborted(state);
  state.onProgress?.({
    phase: "finish",
    progress: 0.96,
    message: "Writing the guide and its summary…",
    questsScanned: dataset.meta.counts.quests,
    candidates: 0,
    steps: state.steps.length,
    level: state.level,
    minutes: state.minutes,
    partialSteps: state.steps,
  });

  const guide: Guide = {
    format: "wayfarer",
    version: 1,
    id: makeId(),
    name: request.name?.trim() || defaultName(dataset, request.character, target),
    createdAt: new Date().toISOString(),
    edition: "forever",
    character: cloneCharacter(request.character),
    preferences: { ...state.prefs, targetLevel: target },
    steps: state.steps,
    summary,
  };

  state.onProgress?.({
    phase: "done",
    progress: 1,
    message: "Your guide is ready.",
    questsScanned: dataset.meta.counts.quests,
    candidates: 0,
    steps: state.steps.length,
    level: state.level,
    minutes: state.minutes,
    partialSteps: state.steps,
  });
  return guide;
}

export interface RouteScore {
  reached: boolean;
  minutes: number;
  level: number;
  quests: number;
  steps: number;
  totalXp: number;
  /** Mandatory dungeons the route did not run. */
  missingMandatory: number;
  /** Remaining points for each selected standing, capped at zero once reached. */
  reputationDeficits: Record<number, number>;
}

export function scoreRoute(guide: Guide, mandatoryDungeons = guide.preferences.mandatoryDungeons ?? []): RouteScore {
  return routeScore(guide.summary, guide.steps, mandatoryDungeons);
}

function routeScore(summary: GuideSummary, steps: GuideStep[], mandatoryDungeons: number[] = []): RouteScore {
  const run = new Set(
    steps.filter((step) => step.kind === "dungeon" && step.dungeonId != null).map((step) => step.dungeonId!),
  );
  return {
    reached: summary.reachedLevel >= summary.targetLevel,
    minutes: summary.estimatedMinutes,
    level: summary.reachedLevel,
    totalXp: summary.totalXp,
    quests: summary.questCount,
    steps: summary.stepCount,
    missingMandatory: mandatoryDungeons.filter((id) => !run.has(id)).length,
    reputationDeficits: Object.fromEntries((summary.reputations ?? []).map(r => [r.factionId, Math.max(0, r.targetPoints - r.earned)])),
  };
}

/** Positive means an improvement. A trade between two faction goals has no
 * ordering: a worker must let the main thread compare it to the user's best. */
export function compareRouteScores(candidate: RouteScore, best: RouteScore): number | null {
  if (candidate.reached !== best.reached) return candidate.reached ? 1 : -1;
  if (candidate.missingMandatory !== best.missingMandatory) return best.missingMandatory - candidate.missingMandatory;
  if (!candidate.reached && candidate.level !== best.level) return candidate.level - best.level;
  let progress = 0;
  const factions = Object.keys(best.reputationDeficits);
  if (factions.length !== Object.keys(candidate.reputationDeficits).length) return null;
  for (const key of factions) {
    const id = Number(key);
    if (!Object.hasOwn(candidate.reputationDeficits, id)) return null;
    const diff = Math.sign(best.reputationDeficits[id] - candidate.reputationDeficits[id]);
    if (!diff) continue;
    if (progress && diff !== progress) return null;
    progress = diff;
  }
  if (progress) return progress;
  if (!candidate.reached && candidate.totalXp !== best.totalXp) return candidate.totalXp - best.totalXp;
  if (Math.abs(candidate.minutes - best.minutes) > 1e-8) return best.minutes - candidate.minutes;
  return candidate.quests - best.quests;
}

export function betterRoute(candidate: RouteScore, best: RouteScore): boolean {
  return (compareRouteScores(candidate, best) ?? 0) > 0;
}

/** One search lane keeps its incumbent and one unfinished candidate. Checkpoints
 * stay local to the lane and never enter the guide or its worker messages. */
export class RouteSearch {
  private trial = 0;
  private readonly randomSplit: () => number;
  private current?: RouteTrace;
  private best?: { score: RouteScore; trace: RouteTrace };

  constructor(private seed: number, private readonly lane = 0) {
    this.randomSplit = mulberry32(seed ^ 0x51e75a1);
  }

  private record(options: PlanOptions): PlanOptions {
    const repair = options.repair;
    const at = repair?.checkpoint.at ?? 0;
    this.current = {
      actions: repair?.parent.actions.slice(0, at) ?? [],
      branches: repair?.parent.branches.filter(index => index < at) ?? [],
      checkpoints: repair?.parent.checkpoints.filter(point => point.at < at) ?? [],
      stride: repair?.parent.stride ?? 8,
      reputationSeed: options.reputationSeed,
      exactDungeonStops: options.exactDungeonStops,
    };
    return { ...options, trace: this.current };
  }

  initial(): PlanOptions {
    return this.record({});
  }

  next(): PlanOptions {
    const trial = this.trial++;
    // Only the first lane builds the deterministic alternatives. On a single
    // core it still tries both, immediately after reporting the greedy route.
    if (this.lane === 0 && trial === 0) return this.record({ batchLookahead: "late", reputationSeed: 0 });
    if (this.lane === 0 && trial === 1) return this.record({ batchLookahead: "full", reputationSeed: 1, exactDungeonStops: true });

    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    const seed = this.seed || 1;
    const cycle = this.lane === 0 ? trial - 2 : trial;
    const parent = this.best?.trace;
    if (parent && !parent.actions.length) return this.record({ reputationSeed: seed });
    // An early farm can leave only one shared decision. Use more independent
    // restarts when there are too few distinct positions to repair.
    const slot = cycle % 4;
    const repairSlots = (parent?.branches.length ?? 0) < 4 ? 1 : 3;
    if (parent?.branches.length && slot > 0 && slot <= repairSlots) {
      const at = parent.branches[Math.floor(this.randomSplit() * parent.branches.length)];
      const checkpoint = parent.checkpoints.filter(point => point.at <= at).at(-1)!;
      const rank = Math.floor(this.randomSplit() * 5);
      return this.record({
        repair: { parent, checkpoint, at, rank },
        reputationSeed: cycle % 4 === 3 ? seed : parent.reputationSeed,
        exactDungeonStops: parent.exactDungeonStops,
      });
    }
    return this.record({
      variation: { seed, jitter: 0.35, explore: 0.1 },
      reputationSeed: cycle % 8 === 0 ? undefined : seed,
      exactDungeonStops: cycle % 8 === 0 ? undefined : true,
    });
  }

  observe(score: RouteScore): number | null {
    const comparison = this.best ? compareRouteScores(score, this.best.score) : 1;
    if (this.current && comparison !== null && comparison > 0) this.best = { score, trace: this.current };
    this.current = undefined;
    return comparison;
  }
}

export interface OptimizeOptions {
  signal?: AbortSignal;
  onProgress?: (p: PlanProgress) => void;
  /** Called whenever a better route is found (and once with the first one). */
  onRoute?: (guide: Guide, score: RouteScore, runs: number) => void;
  /** Number of completed routes, including the first greedy route. */
  onRuns?: (runs: number) => void;
  /** Pause and resume the variation search without discarding the best route. */
  onControl?: (control: { pause: () => void; resume: () => void }) => void;
  /** Stop after this long; the best route found so far is returned. */
  timeBudgetMs?: number;
  maxRuns?: number;
  startSeed?: number;
}

/**
 * Report the greedy guide first, then try batch lookahead, independent restarts
 * and repairs of the best guide until the caller stops the search.
 */
export async function optimizeRoute(
  dataset: Dataset,
  request: PlanRequest,
  options: OptimizeOptions = {},
): Promise<{ guide: Guide; score: RouteScore; runs: number }> {
  const started = Date.now();
  const budget = options.timeBudgetMs ?? 90_000;
  const maxRuns = options.maxRuns ?? 10_000;

  const generate = createRoutePlanner(dataset, request);
  const search = new RouteSearch(options.startSeed ?? 1);
  const base = await generate({ ...search.initial(), onProgress: options.onProgress, signal: options.signal });
  const mandatoryDungeons = request.preferences.mandatoryDungeons ?? [];
  let best = base;
  let bestScore = scoreRoute(base, mandatoryDungeons);
  search.observe(bestScore);
  let runs = 1;
  options.onRoute?.(base, bestScore, runs);
  options.onRuns?.(runs);

  let paused = false;
  let pausedAt = 0;
  let pausedFor = 0;
  const pause = () => {
    if (paused) return;
    paused = true;
    pausedAt = Date.now();
  };
  const resume = () => {
    if (!paused) return;
    pausedFor += Date.now() - pausedAt;
    paused = false;
  };
  options.onControl?.({ pause, resume });
  const activeElapsed = () => Date.now() - started - pausedFor - (paused ? Date.now() - pausedAt : 0);

  while (runs < maxRuns) {
    while (paused && !options.signal?.aborted) await new Promise((resolve) => setTimeout(resolve, 100));
    if (options.signal?.aborted || activeElapsed() >= budget) break;
    let guide: Guide;
    try {
      guide = await generate({
        signal: options.signal,
        ...search.next(),
      });
    } catch (error) {
      if ((error as Error)?.name === "AbortError") break;
      throw error;
    }
    runs += 1;
    const score = scoreRoute(guide, mandatoryDungeons);
    if ((search.observe(score) ?? 0) > 0) {
      best = guide;
      bestScore = score;
      options.onRoute?.(guide, bestScore, runs);
    }
    options.onRuns?.(runs);
    await yieldToBrowser();
  }

  return { guide: best, score: bestScore, runs };
}

function clampLevel(level: number): number {
  return Math.max(1, Math.min(60, Math.round(level || 1)));
}

function startZone(dataset: Dataset, character: CharacterProfile): number {
  return dataset.meta.startZones[String(character.race)] ?? dataset.zones[0]?.id ?? 0;
}

/** Route from the outdoor entrance while retaining the reported instance in the saved guide. */
function characterAtOutdoorStart(dataset: Dataset, character: CharacterProfile): CharacterProfile {
  if (character.zone != null && dataset.zoneById.has(character.zone)) return character;
  const byArea = character.zone != null ? dungeonForArea(dataset, character.zone) : undefined;
  const name = character.zoneName?.trim().toLowerCase();
  const dungeons = byArea ? [byArea] : name ? dataset.dungeons.filter(dungeon =>
    dungeon.name.toLowerCase() === name || dungeon.aliases?.some(alias => alias.toLowerCase() === name),
  ) : [];
  const entrance = dungeons[0]?.entrance;
  if (entrance?.zone == null || !dataset.zoneById.has(entrance.zone)) return character;
  if (dungeons.some(dungeon => dungeon.entrance.zone !== entrance.zone)) return character;
  // Several wings can report the same name. Use their common zone when the exit is ambiguous.
  const exact = dungeons.every(dungeon => dungeon.entrance.x === entrance.x && dungeon.entrance.y === entrance.y);
  return {
    ...character,
    zone: entrance.zone,
    zoneName: zoneName(dataset, entrance.zone),
    x: exact ? entrance.x ?? undefined : undefined,
    y: exact ? entrance.y ?? undefined : undefined,
  };
}

function throwIfAborted(state: PlannerState): void {
  if (state.signal?.aborted) {
    const error = new Error("Guide generation cancelled");
    error.name = "AbortError";
    throw error;
  }
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function addStep(state: PlannerState, step: Omit<GuideStep, "id" | "zoneName" | "level" | "time"> & { level?: number; time?: number }): GuideStep {
  const full: GuideStep = {
    id: `s${++state.stepId}`,
    zoneName: zoneName(state.dataset, step.zone),
    level: step.level ?? state.level,
    time: step.time ?? state.minutes,
    ...step,
  };
  if (state.pendingWalkMinutes) {
    full.travelMinutes = state.pendingWalkMinutes;
    state.pendingWalkMinutes = 0;
  }
  state.steps.push(full);
  return full;
}

function addXp(state: PlannerState, amount: number, source: "quests" | "mobs" | "dungeons" | "exploration"): void {
  if (amount <= 0) return;
  state.xp += amount;
  state.xpTotal += amount;
  state.breakdown[source] += amount;
  let guard = 0;
  while (state.level < state.prefs.targetLevel && guard++ < 61) {
    const need = xpForLevel(state.dataset.meta, state.level);
    if (need <= 0 || state.xp < need) break;
    state.xp -= need;
    state.level += 1;
    state.levelCurve.push({ level: state.level, minutes: state.minutes, xp: state.xp, stepId: state.steps.at(-1)?.id });
  }
  if (state.level >= state.prefs.targetLevel) state.xp = Math.max(0, state.xp);
}

function localStations(dataset: Dataset, zone: number | null | undefined): FlightPoint[] {
  if (!zone) return [];
  // Cities such as Thunder Bluff are their own map, while their flight master lives in
  // the surrounding region (Mulgore). Fall back to the region so a city start still
  // boards a taxi instead of walking across the continent.
  const region = regionOf(zone) ?? zone;
  return dataset.flightByZone.get(zone) ?? dataset.flightByZone.get(region) ?? [];
}

function closestLocalStation(dataset: Dataset, point: Point, stations: FlightPoint[]): FlightPoint | undefined {
  if (stations.length < 2 || point.x == null || point.y == null || stations[0].zone !== point.zone) return stations[0];
  const coords = { x: point.x, y: point.y };
  return stations.reduce((a, b) => zoneDistance(dataset, a.zone, coords, a) <= zoneDistance(dataset, b.zone, coords, b) ? a : b);
}


function shortFlightName(name: string): string {
  return name.split(",")[0].trim();
}

const HEARTH_COOLDOWN = 60;
const HEARTH_BIND_MINUTES = 1;
const HEARTH_USE_MINUTES = 0.5;

function isTravelKind(kind: GuideStep["kind"]): boolean {
  return kind === "travel" || kind === "fly" || kind === "transport" || kind === "hearth";
}

interface LocalQuestBlock {
  first: number;
  last: number;
  quest: Quest;
}

function localWalk(dataset: Dataset, from: Location, to: Location): number {
  const distance = zoneDistance(dataset, to.zone, from, to);
  return distance < 45 ? 0 : travelEstimate(dataset, from, to).minutes;
}

/** Reorder only complete, independent same-level quests. Keep the first and last
 * stops fixed so surrounding trips, dungeon visits and level gates stay valid. */
function polishRoute(state: PlannerState): void {
  const steps = state.steps;
  if (steps.length < 8) return;
  const duration = steps.map((step, i) => step.time! - (steps[i - 1]?.time ?? 0));
  const order = steps.map((_, i) => i);
  const changedWalks = new Map<number, number>();
  let segment: LocalQuestBlock[] = [];
  const optimize = () => {
    const blocks = segment;
    segment = [];
    if (blocks.length < 4) return;
    const ids = new Set(blocks.map((b) => b.quest.id));
    if (blocks.some(({ quest }) =>
      [...quest.preAll, ...quest.preAny, ...quest.inGroup, ...quest.exclusive, ...quest.breadcrumb]
        .some((id) => id !== quest.id && ids.has(id)))) return;

    const first = blocks[0];
    const last = blocks[blocks.length - 1];
    const remaining = blocks.slice(1, -1);
    const proposed = [first];
    let from = steps[first.last];
    while (remaining.length) {
      let best = 0;
      let bestMinutes = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const minutes = localWalk(state.dataset, from, steps[remaining[i].first]);
        if (minutes < bestMinutes) { best = i; bestMinutes = minutes; }
      }
      const [next] = remaining.splice(best, 1);
      proposed.push(next);
      from = steps[next.last];
    }
    proposed.push(last);
    const walks = proposed.slice(1).map((block, i) =>
      localWalk(state.dataset, steps[proposed[i].last], steps[block.first]));
    const original = blocks.slice(1).reduce((sum, b) => sum + (steps[b.first].travelMinutes ?? 0), 0);
    if (original - walks.reduce((sum, minutes) => sum + minutes, 0) < 0.5) return;

    let output = first.first;
    for (const [i, block] of proposed.entries()) {
      if (i > 0) changedWalks.set(block.first, walks[i - 1]);
      for (let index = block.first; index <= block.last; index++) order[output++] = index;
    }
  };

  for (let first = 0; first < steps.length;) {
    const step = steps[first];
    let last = first;
    while (step.questId != null && steps[last + 1]?.questId === step.questId) last++;
    const quest = step.questId != null ? state.dataset.questById.get(step.questId) : undefined;
    const complete = quest && step.kind === "accept" && steps[last].kind === "turnin"
      && !quest.timeLimit && !quest.minRepGate && !quest.maxRepGate && !quest.repObjectives?.length
      && !state.repSources.has(quest.id) && !quest.reputationRewards.some((reward) => reward.amount < 0)
      && !state.index.hasQuestKillAwards(quest)
      && !state.index.dungeonFor(quest)
      && steps.slice(first, last + 1).every((s) => !s.group && s.zone === step.zone && s.level === step.level);
    if (!complete) {
      optimize();
    } else {
      const previous = segment.at(-1);
      if (previous && (steps[previous.first].zone !== step.zone || steps[previous.first].level !== step.level)) optimize();
      segment.push({ first, last, quest });
    }
    first = last + 1;
  }
  optimize();
  if (!changedWalks.size) return;
  let clock = 0;
  state.steps = order.map((index) => {
    const step = steps[index];
    const walk = changedWalks.get(index);
    clock += duration[index] + (walk === undefined ? 0 : walk - (step.travelMinutes ?? 0));
    return { ...step, time: clock, travelMinutes: walk ?? step.travelMinutes };
  });
  state.minutes = clock;
}

interface InnVisit {
  inn: Inn;
  /** Insert the binding detour here, before the next instruction. */
  index: number;
  walk: number;
  level?: number;
}

/** Replace complete journeys, including the walks to and from transit. Bind on an
 * earlier visit only when that cast pays for the entire round trip to the inn. */
function applyHearthstone(state: PlannerState): void {
  if (!state.dataset.inns.length || !state.steps.length) return;
  let best: ReturnType<typeof scheduleHearthstones>;
  // A small saving now may consume the cooldown for a much longer trip.
  // Compare whole schedules against the same unmodified route and clock.
  for (const minimumSaving of [0, 1, 2, 4, 8, 12]) {
    const schedule = scheduleHearthstones(state, minimumSaving);
    if (!schedule) break;
    if (schedule.minutes < (best?.minutes ?? state.minutes)) best = schedule;
  }
  if (best) Object.assign(state, best);
}

function scheduleHearthstones(state: PlannerState, minimumSaving: number): Pick<PlannerState, "steps" | "minutes" | "stepId"> | undefined {
  const steps = state.steps;
  let stepId = state.stepId;
  const scheduled: { step: GuideStep; minutes: number; walkAfter: number }[] = [];
  const bindings = new Map<number, InnVisit>();
  const visits = new Map<number, InnVisit>();
  const timers = new Set<number>();
  for (const entry of state.character.questLog ?? []) {
    const id = entry.questId ?? questIdByTitle(state.dataset, entry.title);
    if (id && state.dataset.questById.get(id)?.timeLimit) timers.add(id);
  }
  let bound = innForHearth(state.dataset, state.character.hearth);
  let readyAt = 0;
  let clock = 0;
  let casts = 0;

  const recordVisit = (point: Location, level?: number) => {
    if (timers.size) return;
    for (const inn of state.dataset.innByZone.get(point.zone) ?? []) {
      const walk = zoneDistance(state.dataset, point.zone, point, inn) / 420;
      const previous = visits.get(inn.id);
      if (!previous || walk <= previous.walk) {
        visits.set(inn.id, { inn, walk, index: scheduled.length, level });
      }
    }
  };

  const hearthStep = (inn: Inn, set: boolean, level?: number): GuideStep => {
    const place = INN_PLACES[inn.id] ?? zoneName(state.dataset, inn.zone);
    const region = zoneName(state.dataset, regionOf(inn.zone) ?? inn.zone);
    const where = place === region ? place : `${place} in ${region}`;
    return {
      id: `s${++stepId}`,
      kind: "hearth",
      title: set ? `Set hearthstone: ${place}` : `Hearth to ${where}`,
      detail: set ? `Bind at the inn in ${region}, then return to the route` : `Inn: ${inn.name} · 60 min cooldown`,
      zone: inn.zone,
      zoneName: zoneName(state.dataset, inn.zone),
      x: inn.x,
      y: inn.y,
      level,
    };
  };

  const append = (step: GuideStep, minutes: number, walkAfter = 0) => {
    scheduled.push({ step, minutes, walkAfter });
    clock += minutes + walkAfter;
  };

  const replaceTrip = (destination: Location, minutes: number, level?: number): boolean => {
    if (minutes <= HEARTH_USE_MINUTES) return false;
    let bestCost = minutes;
    let best: { inn: Inn; walk: number; visit?: InnVisit } | undefined;
    const consider = (inn: Inn, visit?: InnVisit) => {
      const detour = visit ? HEARTH_BIND_MINUTES + 2 * visit.walk : 0;
      if (inn.zone !== destination.zone || clock + detour < readyAt) return;
      const walk = zoneDistance(state.dataset, inn.zone, inn, destination) / 420;
      const cost = detour + HEARTH_USE_MINUTES + walk;
      if (cost + 1e-8 < bestCost && minutes - cost >= minimumSaving) {
        bestCost = cost;
        best = { inn, walk, visit };
      }
    };
    if (bound) consider(bound);
    for (const inn of state.dataset.innByZone.get(destination.zone) ?? []) {
      const visit = visits.get(inn.id);
      if (visit && inn.id !== bound?.id) consider(inn, visit);
    }
    if (!best) return false;
    if (best.visit) {
      bindings.set(best.visit.index, best.visit);
      clock += HEARTH_BIND_MINUTES + best.visit.walk * 2;
      bound = best.inn;
    }
    readyAt = clock + HEARTH_USE_MINUTES + HEARTH_COOLDOWN;
    append(hearthStep(best.inn, false, level), HEARTH_USE_MINUTES, best.walk);
    casts++;
    // Earlier binds could invalidate the cast just emitted.
    visits.clear();
    return true;
  };

  recordVisit({
    zone: state.character.zone ?? startZone(state.dataset, state.character),
    x: state.character.x ?? 50, y: state.character.y ?? 50,
  }, state.character.level);

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const before = steps[i - 1]?.time ?? 0;
    if (isTravelKind(step.kind)) {
      let last = i;
      while (!steps[last].journeyDestination && last + 1 < steps.length && isTravelKind(steps[last + 1].kind)) last++;
      const destination = steps[last].journeyDestination ?? steps[last].arrival ?? steps[last];
      if (!replaceTrip(destination, steps[last].time! - before, step.level)) {
        for (let j = i; j <= last; j++) append(steps[j], steps[j].time! - (steps[j - 1]?.time ?? 0));
      }
      i = last;
      continue;
    }
    const walk = step.travelMinutes ?? 0;
    const elapsed = step.time! - before;
    if (walk && replaceTrip(step, walk, step.level)) {
      append({ ...step, travelMinutes: undefined }, elapsed - walk);
    } else {
      append(step, elapsed);
    }
    const quest = step.questId != null ? state.dataset.questById.get(step.questId) : undefined;
    if (quest?.timeLimit && step.kind === "accept") timers.add(quest.id);
    if (quest && step.kind === "turnin") timers.delete(quest.id);
    const knownObjective = quest?.objectives.find((o) => o.i === step.objectiveIndex)?.locations.length;
    if (!step.detail?.startsWith("Inside ") && (step.kind === "accept" || step.kind === "turnin" || knownObjective)) {
      recordVisit(step, step.level);
    }
  }

  if (!casts) return;
  const out: GuideStep[] = [];
  clock = 0;
  for (const [i, entry] of scheduled.entries()) {
    const visit = bindings.get(i);
    if (visit) {
      clock += visit.walk + HEARTH_BIND_MINUTES;
      out.push({ ...hearthStep(visit.inn, true, visit.level), time: clock });
      clock += visit.walk;
    }
    clock += entry.minutes;
    out.push({ ...entry.step, time: clock });
    clock += entry.walkAfter;
  }
  return { steps: out, minutes: clock, stepId };
}

function stationWalk(dataset: Dataset, point: Point, station: FlightPoint): number {
  if (point.zone === station.zone && point.x != null && point.y != null) {
    return Math.max(0.3, zoneDistance(dataset, station.zone, { x: point.x, y: point.y }, station) / 420);
  }
  const from = dataset.zoneById.get(point.zone ?? 0)?.map?.bounds;
  const to = dataset.zoneById.get(station.zone)?.map?.bounds;
  if (from && to && from.map === to.map && point.x != null && point.y != null &&
      from.maxX > from.minX && from.maxY > from.minY && to.maxX > to.minX && to.maxY > to.minY) {
    const north = from.maxX - point.y / 100 * (from.maxX - from.minX);
    const west = from.maxY - point.x / 100 * (from.maxY - from.minY);
    const stationNorth = to.maxX - station.y / 100 * (to.maxX - to.minX);
    const stationWest = to.maxY - station.x / 100 * (to.maxY - to.minY);
    return Math.max(0.3, Math.hypot(stationNorth - north, stationWest - west) / 420);
  }
  return regionOf(point.zone) === regionOf(station.zone) ? 1 : travelEstimate(dataset, point, station).minutes;
}

function bestStationPair(state: PlannerState, position: Point, destination: Location, entries: FlightPoint[], arrivals: FlightPoint[]) {
  if (!entries.length || !arrivals.length) return null;
  if (entries.length === 1 && arrivals.length === 1) return state.flights.path(entries[0].id, arrivals[0].id);
  const exits = arrivals.map(station => ({ station, walk: stationWalk(state.dataset, destination, station) }));
  let best: ReturnType<FlightRoutes["path"]> = null;
  let bestMinutes = Infinity;
  for (const entry of entries) {
    const approach = stationWalk(state.dataset, position, entry);
    for (const exit of exits) {
      const walking = approach + exit.walk;
      if (walking >= bestMinutes) continue;
      const legs = state.flights.path(entry.id, exit.station.id);
      if (!legs) continue;
      // The one-minute boarding charge is identical for every station pair.
      const minutes = walking + legs.reduce((sum, leg) => sum + leg.minutes, 0);
      if (minutes < bestMinutes) { bestMinutes = minutes; best = legs; }
    }
  }
  return best;
}

function stationJourney(state: PlannerState, destination: Location) {
  const { dataset, position } = state;
  const entries = localStations(dataset, position.zone);
  const arrivals = localStations(dataset, destination.zone);
  const board = closestLocalStation(dataset, position, entries);
  const leave = closestLocalStation(dataset, destination, arrivals);
  const local = board && leave ? state.flights.path(board.id, leave.id) : null;
  if (local) {
    if (entries.length === 1 && arrivals.length === 1) return local;
    return bestStationPair(state, position, destination, entries, arrivals);
  }
  // Keep existing walking connections when local stations are disconnected.
  // Across water, the full landmass search also considers the local pairs.
  const originContinent = dataset.zoneById.get(position.zone ?? 0)?.continent;
  const targetContinent = dataset.zoneById.get(destination.zone)?.continent;
  if (originContinent == null || targetContinent == null || originContinent === targetContinent) return null;

  // Across continents, walk to a reachable port when the local stations cannot connect.
  // Teldrassil and Darnassus need a boat to reach the Kalimdor mainland.
  const onLandmass = (continent: number, zone: number | null | undefined) =>
    dataset.flightPoints.filter(station => dataset.zoneById.get(station.zone)?.continent === continent
      && (regionOf(station.zone) === 141) === (regionOf(zone) === 141));
  return bestStationPair(state, position, destination, onLandmass(originContinent, position.zone), onLandmass(targetContinent, destination.zone));
}

function moveTo(state: PlannerState, location: Location, title?: string): void {
  if (!state.dataset.zoneById.has(location.zone)) {
    location = { ...location, zone: state.position.zone ?? 0 };
  }
  const estimate = travelEstimate(state.dataset, state.position, location);
  const currentZone = state.position.zone ?? 0;
  const sameRegion = regionOf(currentZone) != null && regionOf(currentZone) === regionOf(location.zone);
  const samePlace =
    currentZone === location.zone &&
    state.position.x != null &&
    state.position.y != null &&
    zoneDistance(state.dataset, location.zone, { x: state.position.x, y: state.position.y }, location) < 45;

  // Crossing zones? Take a flight, boat or zeppelin when the network connects them.
  if (!samePlace && currentZone !== location.zone) {
    const legs = stationJourney(state, location);
    if (legs) {
      const board = legs[0].from;
      const leave = legs[legs.length - 1].to;
      const approach = board.zone !== currentZone
        ? `Walk to ${shortFlightName(board.name)} in ${zoneName(state.dataset, board.zone)} (${board.x.toFixed(1)}, ${board.y.toFixed(1)}) · ` : "";
      const walkOn = leave.zone !== location.zone
        ? ` · Walk from ${shortFlightName(leave.name)} to ${zoneName(state.dataset, location.zone)} (${location.x.toFixed(1)}, ${location.y.toFixed(1)})` : "";
      state.minutes += stationWalk(state.dataset, state.position, board) + 1;
      for (let index = 0; index < legs.length; ) {
        const leg = legs[index];
        if (leg.kind === "taxi") {
          let last = index;
          while (last + 1 < legs.length && legs[last + 1].kind === "taxi") last += 1;
          const start = legs[index].from;
          const end = legs[last].to;
          const via = legs.slice(index, last).map((item) => shortFlightName(item.to.name));
          const riding = legs.slice(index, last + 1).reduce((sum, item) => sum + item.minutes, 0);
          state.minutes += riding;
          if (last === legs.length - 1) state.minutes += stationWalk(state.dataset, location, leave);
          addStep(state, {
            kind: "fly",
            title: `Fly to ${shortFlightName(end.name)}`,
            detail: `${index === 0 ? approach : ""}From ${shortFlightName(start.name)}${via.length ? ` via ${via.join(", ")}` : ""} · about ${Math.round(riding)} min${last === legs.length - 1 ? walkOn : ""}`,
            zone: start.zone,
            x: start.x,
            y: start.y,
            flightTo: end.id,
            arrival: { zone: end.zone, x: end.x, y: end.y },
            journeyDestination: last === legs.length - 1 ? location : undefined,
          });
          index = last + 1;
        } else {
          state.minutes += leg.minutes;
          if (index === legs.length - 1) state.minutes += stationWalk(state.dataset, location, leave);
          addStep(state, {
            kind: "transport",
            title: `Take the ${leg.kind} to ${shortFlightName(leg.to.name)}`,
            detail: `${index === 0 ? approach : ""}From ${shortFlightName(leg.from.name)} · about ${leg.minutes} min${index === legs.length - 1 ? walkOn : ""}`,
            zone: leg.from.zone,
            x: leg.from.x,
            y: leg.from.y,
            arrival: { zone: leg.to.zone, x: leg.to.x, y: leg.to.y },
            journeyDestination: index === legs.length - 1 ? location : undefined,
          });
          index += 1;
        }
      }
      state.position = { zone: location.zone, x: location.x, y: location.y };
      return;
    }
  }

  state.position = { zone: location.zone, x: location.x, y: location.y };
  if (samePlace) return;
  const minutes = Math.max(0.2, estimate.minutes);
  state.minutes += minutes;
  const destination = zoneName(state.dataset, location.zone);
  // Only real region changes get a travel card. Inside a region (a city and its
  // surrounding zone, for example) the next step's coordinates are enough.
  if (!estimate.zoneChanged || sameRegion) {
    state.pendingWalkMinutes = (state.pendingWalkMinutes ?? 0) + minutes;
    return;
  }
  addStep(state, {
    kind: "travel",
    title: estimate.zoneChanged ? `Travel to ${destination}` : title ?? `Travel to ${destination}`,
    detail: estimate.zoneChanged
      ? `From ${zoneName(state.dataset, currentZone)} · about ${Math.max(1, Math.round(estimate.minutes))} min`
      : `${Math.max(1, Math.round(estimate.minutes))} min on foot`,
    zone: location.zone,
    x: location.x,
    y: location.y,
    journeyDestination: location,
  });
}

function locationForZone(dataset: Dataset, zoneId: number | null | undefined): Location | null {
  if (!zoneId) return null;
  const zone = dataset.zoneById.get(zoneId);
  if (!zone) return null;
  return { zone: zone.id, x: zone.centerX, y: zone.centerY };
}

/** A step must point at a zone we can draw; fall back to the quest's zone. */
function safeZone(dataset: Dataset, zoneId: number | null | undefined, fallback: number): number {
  return zoneId != null && dataset.zoneById.has(zoneId) ? zoneId : fallback;
}

const AUCTION_PURCHASE_MINUTES = 0.5;

interface ObjectiveDestination {
  location: Location | null;
  purchase?: { kind: "auction" | "vendor"; name: string; maxCount?: number };
  workMinutes?: number;
  xp?: number;
}

function objectiveDestination(state: PlannerState, objective: QuestObjective, from: Point, questLevel: number): ObjectiveDestination {
  const location = bestObjectiveLocation(objective, from);
  if (objective.type !== "item" || objective.target == null) return { location };
  const item = state.dataset.items[objective.target];
  const marketCraft = MARKET_CRAFTS.has(objective.target);
  if (!marketCraft && (location || !item?.crafted)) return { location };

  const excluded = state.prefs.excludedZones;
  const auction = nearestAuctionHouse(state.dataset, state.character, from, excluded);
  let best: ObjectiveDestination = { location: null };
  let bestMinutes = Infinity;
  function consider(point: Location, workMinutes: number, mobKills: number, purchase?: ObjectiveDestination["purchase"]) {
    if (excluded.includes(point.zone) || !state.dataset.zoneById.has(point.zone)) return;
    const minutes = travelEstimate(state.dataset, from, point).minutes + workMinutes;
    if (minutes < bestMinutes) {
      // Long farms outlevel their mobs. Keep the existing conservative XP
      // bound while charging the full expected time for a rare drop.
      const xp = Math.round(Math.min(40, mobKills) * mobXp(state.level, questLevel));
      best = { location: point, workMinutes, xp, purchase };
      bestMinutes = minutes;
    }
  }
  if (auction) consider(auction.location, AUCTION_PURCHASE_MINUTES, 0, { kind: "auction", name: auction.house.name });
  if (!marketCraft) return best;

  const side = raceInfo(state.dataset, state.character.race)?.faction[0];
  const seconds = 8 + Math.max(0, questLevel - state.level);
  function considerSource(point: Location, source?: string, sourceId?: number, chance?: number, maxCount?: number) {
    if (source === "vendor") {
      if (maxCount != null && objective.amount > maxCount) return;
      const npc = sourceId == null ? undefined : state.dataset.npcs[sourceId];
      if (npc && side && npc.friendly?.includes(side)) {
        consider(point, AUCTION_PURCHASE_MINUTES, 0, { kind: "vendor", name: npc.name, maxCount });
      }
    } else if ((source === "npc" || source === "object") && chance != null && chance > 0 && chance <= 1) {
      if (source === "npc" && sourceId != null && ENGINEERING_SUMMONS.has(sourceId)) return;
      // A 0.02% source takes 5,000 attempts per item on average. Preserve
      // that cost when comparing it with a purchase, even right at the camp.
      const attempts = (objective.amount || 1) / chance;
      consider(point, attempts * seconds / 60, source === "npc" ? attempts : 0);
    }
  }
  for (const point of objective.locations) {
    const vendor = point.source === "vendor" && item?.sources.find(s => s.type === "vendor" && s.id === point.sourceId);
    considerSource(point, point.source, point.sourceId, point.chance, vendor ? vendor.maxCount : undefined);
  }
  // The quest's shortlist of waypoints can omit merchants and alternative spawns.
  for (const source of item?.sources ?? []) {
    for (const point of source.locations ?? []) considerSource(point, source.type, source.id, source.chance, source.maxCount);
  }
  return best;
}

function objectiveWorkMinutes(level: number, quest: Quest, objective: QuestObjective): number {
  if (objective.type === "creature" || objective.type === "killcredit" || objective.type === "spell") {
    const pull = 8 + Math.max(0, quest.level - level) * 1.2;
    return ((objective.amount || 1) * pull) / 60;
  }
  if (objective.type === "item") {
    const chances = objective.locations.map((l) => l.chance ?? 0).filter((c) => c > 0);
    const chance = chances.length ? Math.max(0.08, Math.max(...chances)) : 0.35;
    const kills = Math.min(40, Math.max(1, (objective.amount || 1) / chance));
    return (kills * (8 + Math.max(0, quest.level - level))) / 60;
  }
  if (objective.type === "object") return 1.1;
  if (objective.type === "talk") return 0.35;
  return 0.8;
}

function objectiveMobXp(state: PlannerState, quest: Quest, objective: QuestObjective): number {
  if (objective.type !== "creature" && objective.type !== "killcredit" && objective.type !== "spell" && objective.type !== "item") return 0;
  let kills = objective.amount || 1;
  if (objective.type === "item") {
    const chances = objective.locations.map((l) => l.chance ?? 0).filter((c) => c > 0);
    const chance = chances.length ? Math.max(0.08, Math.max(...chances)) : 0.35;
    kills = Math.min(40, Math.max(1, kills / chance));
  }
  const perKill = mobXp(state.level, quest.level);
  return Math.round(perKill * kills);
}

/** Pay only explicitly required kills. Award reputation before each kill's XP
 * so a level-up or a standing cap can change what the next kill pays. */
function addQuestKillXp(state: PlannerState, target: number | null, confirmed: number, count: number, xp: number): void {
  const mob = target != null && confirmed > 0 ? state.index.killAwards.get(target) : null;
  if (!mob) {
    addXp(state, xp, "mobs");
    return;
  }
  const side = raceInfo(state.dataset, state.character.race)?.faction;
  const perKill = xp / count;
  for (let i = 0; i < confirmed; i++) {
    for (const [id, points] of killStandings(mob, state.reputation, state.level, side)) state.reputation.set(id, points);
    addXp(state, perKill, "mobs");
  }
  addXp(state, xp - confirmed * perKill, "mobs");
}

function reputationGainFor(state: PlannerState, quest: Quest): number {
  let gain = 0;
  for (const reward of quest.reputationRewards ?? []) {
    if (!state.repFactions.has(reward.faction)) continue;
    const target = state.repTargets.get(reward.faction);
    if (target && (state.reputation.get(reward.faction) ?? 0) >= standingPoints(target)) continue;
    if (reward.amount > 0) gain += reward.amount;
  }
  return gain;
}

function addReputationRewards(state: PlannerState, rewards: Quest["reputationRewards"]): void {
  for (const reward of rewards ?? []) {
    state.reputation.set(reward.faction, clampReputation((state.reputation.get(reward.faction) ?? 0) + reward.amount));
  }
}

function addReputation(state: PlannerState, quest: Quest): void {
  const source = state.repSources.get(quest.id);
  addReputationRewards(state, source?.rewards ?? quest.reputationRewards);
  if (source) state.repTurnIns.set(quest.id, (state.repTurnIns.get(quest.id) ?? 0) + 1);
}

function deliveryLocation(state: PlannerState, ref: EntityRef | null): Location | null {
  if (!ref) return null;
  const locations = ref.locations.filter(loc => loc.zone && !state.prefs.excludedZones.includes(loc.zone));
  if (ref.locations.length && !locations.length) return null;
  const end = bestLocation({ ...ref, locations }, state.position);
  return end?.zone && !state.prefs.excludedZones.includes(end.zone) ? end : null;
}

function deliveryLimit(source: RepeatableQuest): number {
  if (source.schedule === "once" || source.schedule === "daily") return 1;
  // Unknown reset limits get a bounded forecast, never an unlimited grind.
  return source.maxTurnInsPerReset ?? ESTIMATED_DELIVERY_LIMIT;
}

function reputationQuestAllowed(state: PlannerState, quest: Quest): boolean {
  if (!passesRepGate(state.reputation, quest.minRepGate) || !passesRepGate(state.reputation, quest.maxRepGate, true)) return false;
  if (quest.repObjectives?.some(gate => !passesRepGate(state.reputation, gate))) return false;
  const record = state.repSources.get(quest.id);
  if (!record) return true;
  if (record.schedule === "once" && state.done.has(quest.id)) return false;
  if ((state.repTurnIns.get(record.id) ?? 0) >= deliveryLimit(record)) return false;
  if (record.minLevel > state.level || quest.minLevel > state.level || (quest.maxLevel != null && state.level > quest.maxLevel)) return false;
  if (!hasRace(quest, state.character.race) || !hasClass(quest, state.character.class)) return false;
  if (!passesRepGate(state.reputation, record.minRepGate) || !passesRepGate(state.reputation, record.maxRepGate, true)) return false;
  if (quest.preAll.some(id => !state.done.has(id)) || record.preAll?.some(id => !state.done.has(id))) return false;
  if ([quest.preAny, record.preAny].some(ids => ids?.length && !ids.some(id => state.done.has(id)))) return false;
  if (conflictsWithLog(state, quest)) return false;
  if (state.prefs.excludedZones.includes(quest.zone) || (isClassQuest(quest) && !state.prefs.includeClassQuests)) return false;
  if (isProfessionQuest(quest) && !state.prefs.professions.includes(quest.requiredSkill!)) return false;
  const dungeon = state.index.dungeonFor(quest);
  if (dungeon && !state.prefs.dungeons.includes(dungeon.id) && !state.prefs.mandatoryDungeons.includes(dungeon.id)) return false;
  if (!deliveryLocation(state, record.end)) return false;
  if (state.ready.has(quest.id)) return true;
  if (record.readyOnly || (!state.inLog.has(quest.id) && !deliveryLocation(state, record.start))) return false;
  // The profile does not include bags. A ready log entry is the only evidence of held inputs.
  return record.requiredItems.every(item => state.dataset.items[item.id]?.sources.some(source =>
    (source.type === "vendor" || (["npc", "object"].includes(source.type) && source.chance > 0)) &&
    source.locations?.some(loc => loc.zone && !state.prefs.excludedZones.includes(loc.zone)),
  ));
}

function availableReputationQuest(state: PlannerState, quest: Quest): boolean {
  if (state.done.has(quest.id) || quest.minLevel > state.level || (quest.maxLevel != null && state.level > quest.maxLevel)) return false;
  if (quest.preAll.some(id => !state.done.has(id)) || (quest.preAny.length && !quest.preAny.some(id => state.done.has(id)))) return false;
  return !conflictsWithLog(state, quest) && reputationQuestAllowed(state, quest);
}

function isOutdoorReputationQuest(state: PlannerState, quest: Quest): boolean {
  const dungeon = state.index.dungeonFor(quest);
  if (!dungeon) return true;
  if (!state.index.dungeons.some(enabled => enabled.id === dungeon.id || enabled.quests.includes(quest.id))) return false;
  if (!state.ready.has(quest.id) && (quest.objectives.length || quest.sourceItem)) return false;
  const end = questEndLocation(quest, state.position);
  if (!end || isInsideDungeon(dungeon, end, quest.end)) return false;
  return state.inLog.has(quest.id) || !isInsideDungeon(dungeon, questStartLocation(quest, state.position), quest.start);
}

function playReputationQuest(state: PlannerState, quest: Quest): ReputationQuestStop | null {
  if (!availableReputationQuest(state, quest)) return null;
  const inLog = state.inLog.has(quest.id);
  const current = { zone: state.position.zone ?? quest.zone, x: state.position.x ?? 50, y: state.position.y ?? 50 };
  const start = questStartLocation(quest, current) ?? (inLog ? current : null);
  const end = start && questEndLocation(quest, start);
  if (!start || !end) return null;
  const timed = quest.timeLimit != null && quest.timeLimit > 0;
  let preserved = false;
  if (state.postQuestDeficits && !timed) {
    const hasKillAwards = state.index.hasQuestKillAwards(quest);
    const forecast = hasKillAwards ? forkPlannerState(state) : { ...state, reputation: new Map(state.reputation) };
    if (hasKillAwards) addQuest(forecast, quest);
    else addReputationRewards(forecast, quest.reputationRewards);
    const trial = forkPlannerState(state);
    if (preserveExpiringReputation(trial, forecast.reputation, state.postQuestDeficits) && availableReputationQuest(trial, quest)) {
      Object.assign(state, trial);
      preserved = true;
    }
  }
  const trial = timed ? forkPlannerState(state) : state;
  const firstStep = trial.steps.length;
  addQuest(trial, quest);
  if (!trial.done.has(quest.id)) return null;
  if (timed) {
    // For an imported timed quest the timer was already running at route start.
    const accepted = inLog ? 0 : trial.steps.slice(firstStep).find(step => step.kind === "accept")?.time;
    if (accepted == null || trial.minutes - accepted > quest.timeLimit! / 60) return null;
    Object.assign(state, trial);
  }
  return {
    quest, start: inLog ? current : start, end,
    fixed: preserved || inLog || timed || Boolean(quest.minRepGate || quest.maxRepGate || quest.repObjectives?.length ||
      quest.preAll.length || quest.preAny.length || quest.inGroup.length || quest.breadcrumb.length || state.index.exclusiveWith.has(quest.id)),
  };
}

function playLocatedReputationQuest(state: PlannerState, quest: Quest): boolean {
  const known = (point: Point | null) => point?.zone != null && state.dataset.zoneById.has(point.zone)
    && !state.prefs.excludedZones.includes(point.zone);
  const carried = state.inLog.has(quest.id);
  const start = questStartLocation(quest, state.position) ?? (carried ? state.position : null);
  if ((!carried && !known(start)) || !known(questEndLocation(quest, start))) return false;
  if (!state.ready.has(quest.id)) {
    let cursor = carried ? state.position : start!;
    for (const objective of state.index.objectivesFor(quest)) {
      if (objective.type === "reputation") continue;
      const { location } = objectiveDestination(state, objective, cursor, quest.level);
      if (!location || !known(location)) return false;
      cursor = location;
    }
  }
  return Boolean(playReputationQuest(state, quest));
}

function withReputationPrerequisites(state: PlannerState, quest: Quest, finish: (trial: PlannerState) => boolean): PlannerState | null {
  if (quest.minLevel > state.level || (quest.maxLevel != null && quest.maxLevel < state.level) || conflictsWithLog(state, quest)) return null;
  const orders = prerequisiteOrders(quest, state.repSources.get(quest.id), state.done, id => {
    if (!state.index.eligibleQuestIds.has(id) || state.repSources.has(id)) return undefined;
    const parent = state.dataset.questById.get(id);
    return parent && isOutdoorReputationQuest(state, parent) && parent.minLevel <= state.level
      && (parent.maxLevel == null || parent.maxLevel >= state.level) && !conflictsWithLog(state, parent) ? parent : undefined;
  });
  for (const order of orders) {
    throwIfAborted(state);
    const trial = forkPlannerState(state);
    if (!order.every(parent => playLocatedReputationQuest(trial, parent)) || !finish(trial)) continue;
    const steps = trial.steps.slice(state.steps.length);
    if (steps.some(step => !isTravelKind(step.kind) && state.prefs.excludedZones.includes(step.zone))) continue;
    return trial;
  }
  return null;
}

function addReputationQuests(state: PlannerState, factionId: number, targetPoints: number, repeatableIds: Set<number>, optimizeQuestOrder: boolean): boolean {
  const quests = state.index.forReputation(factionId)
    .filter(quest => !repeatableIds.has(quest.id) && isOutdoorReputationQuest(state, quest));
  let reordered = false;
  while ((state.reputation.get(factionId) ?? 0) < targetPoints) {
    throwIfAborted(state);
    const wave = quests.filter(quest => availableReputationQuest(state, quest));
    const baseline = optimizeQuestOrder && wave.length > 1 ? forkPlannerState(state) : state;
    const selected: ReputationQuestStop[] = [];
    for (const quest of wave) {
      if ((baseline.reputation.get(factionId) ?? 0) >= targetPoints) break;
      const stop = playReputationQuest(baseline, quest);
      if (stop) selected.push(stop);
    }
    // Missing endpoints, expired timers and newly blocked alternatives cannot
    // unlock another wave; only an actual turn-in counts as progress.
    if (!selected.length) {
      const before = state.reputation.get(factionId) ?? 0;
      let completed = false;
      for (const quest of quests) {
        if (state.done.has(quest.id)) continue;
        const trial = withReputationPrerequisites(state, quest, route =>
          playLocatedReputationQuest(route, quest) && (route.reputation.get(factionId) ?? 0) > before);
        if (!trial) continue;
        Object.assign(state, trial);
        completed = true;
        break;
      }
      if (completed) continue;
      break;
    }
    if (baseline === state) continue;

    const origin = { zone: state.position.zone ?? 0, x: state.position.x ?? 50, y: state.position.y ?? 50 };
    const scratch = { ...state, steps: [] as GuideStep[] };
    const order = orderReputationQuests(selected, origin, (from, to) => {
      scratch.position = from;
      scratch.minutes = 0;
      scratch.steps.length = 0;
      moveTo(scratch, to);
      return scratch.minutes;
    });
    let winner = baseline;
    if (order.some((stop, i) => stop !== selected[i])) {
      const candidate = forkPlannerState(state);
      // Replay real objectives, alternate spawns, prerequisites and goal cutoffs.
      const completedAll = order.every(({ quest }) =>
        (candidate.reputation.get(factionId) ?? 0) < targetPoints && playReputationQuest(candidate, quest) !== null);
      const sameRewards = completedAll && candidate.xpTotal === baseline.xpTotal &&
        [...baseline.reputation].every(([id, points]) => candidate.reputation.get(id) === points);
      if (sameRewards && candidate.minutes < baseline.minutes) {
        winner = candidate;
        reordered = true;
      }
    }
    Object.assign(state, winner);
  }
  return reordered;
}

function addReputationDelivery(state: PlannerState, faction: number, name: string, target: number, expiringOnly = false, onlyId?: number): boolean {
  const candidates = state.dataset.repeatables
    .map(record => ({ record, gain: factionGain(record.rewards, faction) }))
    .filter(candidate => candidate.gain > 0)
    .sort((a, b) => b.gain - a.gain);
  for (const { record } of candidates) {
    if (onlyId !== undefined && record.id !== onlyId) continue;
    const quest = state.dataset.questById.get(record.id);
    if (!quest) continue;
    if (expiringOnly && ![record.maxRepGate, quest.maxRepGate].some(gate =>
      gate && (gate[0] !== faction || (gate[1] != null && gate[1] < target)))) continue;
    if (!reputationQuestAllowed(state, quest)) {
      const before = state.reputation.get(faction) ?? 0;
      const trial = withReputationPrerequisites(state, quest, route => reputationQuestAllowed(route, quest)
        && addReputationDelivery(route, faction, name, target, expiringOnly, record.id)
        && (route.reputation.get(faction) ?? 0) > before);
      if (!trial) continue;
      Object.assign(state, trial);
      return true;
    }
    const turnIn = (route: PlannerState) => {
      let count = 0;
      do {
        addReputation(route, quest);
        route.done.add(record.id);
        route.ready.delete(record.id);
        route.inLog.delete(record.id);
        count++;
      } while ((route.reputation.get(faction) ?? 0) < target && reputationQuestAllowed(route, quest));
      return count;
    };
    if (state.postQuestDeficits && !quest.timeLimit) {
      const forecast = forkPlannerState(state);
      const count = turnIn(forecast);
      const trial = forkPlannerState(state);
      if (preserveExpiringReputation(trial, forecast.reputation, state.postQuestDeficits) && reputationQuestAllowed(trial, quest)
        && turnIn(forkPlannerState(trial)) === count) Object.assign(state, trial);
    }
    const end = deliveryLocation(state, record.end)!;
    const before = state.reputation.get(faction) ?? 0;
    const times = turnIn(state);

    moveTo(state, end, `Travel to ${zoneName(state.dataset, end.zone)}`);
    const materials = record.requiredItems.map(item => `${item.amount * times}× ${item.name}`);
    const earned = (state.reputation.get(faction) ?? 0) - before;
    const notes = [`${name} +${earned.toLocaleString()} rep`, ...materials];
    if (record.schedule === "daily") notes.push("one daily delivery");
    if (record.schedule === "repeatable") {
      notes.push("Estimated repeats. The live reward ceiling is unverified.");
      if (record.maxTurnInsPerReset == null && state.repTurnIns.get(record.id) === deliveryLimit(record)) {
        notes.push(`This guide models up to ${ESTIMATED_DELIVERY_LIMIT} deliveries from this source.`);
      }
    }
    state.minutes += times * 1.2 + 0.5;
    addStep(state, {
      kind: "reputation", title: `Turn in ${record.name}${times > 1 ? ` ×${times}` : ""}`,
      detail: notes.join(" · "), zone: end.zone, x: end.x, y: end.y,
      ...npcFields(record.end),
    });
    return true;
  }
  return false;
}

function addReputationGrind(state: PlannerState, faction: number, name: string, target: number, protectedGoals: Set<number>,
  upcoming?: { reputation: Map<number, number>; level: number; needed: number }, unlockQuest?: string): boolean {
  const before = state.reputation.get(faction) ?? 0;
  const side = raceInfo(state.dataset, state.character.race)?.faction;
  const collateral = (after: Map<number, number>): number => {
    let loss = 0;
    for (const [id, points] of after) {
      const goal = state.repTargets.get(id);
      if (!goal || id === faction) continue;
      const ceiling = standingPoints(goal);
      const lost = Math.min(ceiling, state.reputation.get(id) ?? 0) - Math.min(ceiling, points);
      if (lost <= 0) continue;
      if (protectedGoals.has(id)) return Infinity;
      loss += lost;
    }
    return loss;
  };
  let best: { mob: Dataset["mobReputation"][number]; location: Location; gain: number; loss: number; limit: number; later: number;
    spillover: number; specialRank: boolean; access: number } | undefined;
  let preview: PlannerState | undefined;
  for (const mob of state.index.forKillReputation(faction)) {
    if (mob.minLevel == null || mob.minLevel > state.level) continue;
    const after = killStandings(mob, state.reputation, state.level, side);
    const gain = (after.get(faction) ?? before) - before;
    if (gain <= 0) continue;
    const window = upcoming && expiringKills(mob, faction, state.reputation, upcoming.reputation, state.level, upcoming.level, side);
    if (upcoming && !window) continue;
    const limit = upcoming && window ? Math.min(window.now, window.later + Math.ceil(upcoming.needed / gain)) : Infinity;
    const loss = collateral(after) / gain;
    if (!Number.isFinite(loss) || (best && (loss > best.loss || (loss === best.loss && gain < best.gain)))) continue;
    let spillover = 0;
    for (const [id, points] of after) {
      const goal = state.repTargets.get(id);
      if (goal && id !== faction) spillover += Math.max(0, Math.min(standingPoints(goal), points) - (state.reputation.get(id) ?? 0));
    }
    const rank = state.dataset.npcs[mob.creatureId]?.rank;
    const repeated = target - before > gain && limit > 1;
    const specialRank = repeated && rank != null && rank >= 1 && rank <= 4;
    let access = Infinity;
    if (best && loss === best.loss && gain === best.gain) {
      if (spillover < best.spillover || (spillover === best.spillover && specialRank && !best.specialRank)) continue;
      if (spillover === best.spillover && specialRank === best.specialRank) access = best.access;
    }
    // Price access once for this batch, including its actual taxi or boat route.
    // Keep catalog order when all costs and rewards are equal.
    let location: Location | undefined;
    for (const spawn of mob.locations) {
      if (!spawn.zone || state.prefs.excludedZones.includes(spawn.zone)) continue;
      preview ??= { ...state, steps: [] };
      preview.position = state.position;
      preview.minutes = 0;
      preview.steps.length = 0;
      preview.pendingWalkMinutes = 0;
      moveTo(preview, spawn);
      if (preview.minutes < access) {
        access = preview.minutes;
        location = spawn;
      }
    }
    if (location) best = { mob, location, gain, loss, limit, later: window?.later ?? 0, spillover, specialRank, access };
  }
  if (!best) return false;
  const { mob, location } = best;
  const starting = new Map(state.reputation);
  let kills = 0;
  let earned = before;
  const xpPerKill = state.level < state.prefs.targetLevel ? mobXp(state.level, mob.minLevel!) : 0;
  const levelUp = xpForLevel(state.dataset.meta, state.level) - state.xp;
  while (earned < target && kills < best.limit) {
    const after = killStandings(mob, state.reputation, state.level, side);
    const next = after.get(faction) ?? earned;
    if (next <= earned || collateral(after) / (next - earned) > best.loss) break;
    for (const [id, points] of after) state.reputation.set(id, points);
    earned = next;
    kills++;
    if (xpPerKill > 0 && kills * xpPerKill >= levelUp) break;
    if (kills % 1024 === 0) throwIfAborted(state);
  }
  moveTo(state, location, `Travel to ${zoneName(state.dataset, location.zone)}`);
  state.minutes += kills * 8 / 60 + 0.5;
  const losses: string[] = [];
  for (const [id, points] of state.reputation) {
    const lost = (starting.get(id) ?? 0) - points;
    if (lost > 0) losses.push(`${state.dataset.factionById.get(id)?.name ?? `Faction ${id}`} −${lost.toLocaleString()} rep`);
  }
  const effects = [`${name} +${(earned - before).toLocaleString()} rep`, ...losses].join(" · ");
  if (upcoming) {
    // Moving a still-payable kill earlier does not itself reduce the projected
    // shortfall. Only the kills beyond the later allowance consume that budget.
    const fractionBanked = Math.max(0, kills - best.later) / kills;
    state.preservedReputation ??= new Map();
    for (const id of state.repFactions) {
      const gain = (state.reputation.get(id) ?? 0) - (starting.get(id) ?? 0);
      if (gain > 0) state.preservedReputation.set(id, fractionBanked * gain + (state.preservedReputation.get(id) ?? 0));
    }
  }
  const reason = unlockQuest ? ` Reach ${target.toLocaleString()} with ${name} to unlock ${unlockQuest}.`
    : upcoming ? " Farm before the next reward or level change reduces this source. End-of-route sources leave this goal short." : "";
  const xp = kills * xpPerKill;
  addStep(state, {
    kind: "reputation", title: `Grind ${kills.toLocaleString()} ${mob.name}`,
    detail: `${effects}.${reason} Kill rewards, rank caps and spillover use Classic VMaNGOS estimates. Forever server behavior may differ.`,
    zone: location.zone, x: location.x, y: location.y, npcId: mob.creatureId, npcName: mob.name,
    xp: xp || undefined,
  });
  addXp(state, xp, "mobs");
  return true;
}

/** The deficit comes from a completed quests-first route, including all
 * modeled late farms. Spend only the still-missing points threatened now. */
function preserveExpiringReputation(state: PlannerState, afterRewards: Map<number, number>,
  terminalDeficits: ReadonlyMap<number, number>, nextLevel = state.level): boolean {
  if (nextLevel === state.level && ![...afterRewards].some(([id, points]) => points > (state.reputation.get(id) ?? 0))) return false;
  if ([...state.inLog].some(id => state.dataset.questById.get(id)?.timeLimit)) return false;
  const initial = new Map(state.reputation);
  let projected = afterRewards;
  let preserved = false;
  for (const [id, deficit] of terminalDeficits) {
    const goal = state.repTargets.get(id);
    if (!goal) continue;
    const current = state.reputation.get(id) ?? 0;
    const remaining = deficit - (state.preservedReputation?.get(id) ?? 0);
    const target = standingPoints(goal);
    if (remaining <= 0 || target <= current) continue;
    const name = state.dataset.factionById.get(id)?.name ?? `Faction ${id}`;
    if (!addReputationGrind(state, id, name, target, state.repFactions, { reputation: projected, level: Math.max(state.level, nextLevel), needed: remaining })) continue;
    preserved = true;
    // Spillover may already have filled the next window. Apply the pending
    // action's standing changes to the position reached after this batch.
    projected = new Map(state.reputation);
    for (const [changed, after] of afterRewards) {
      const delta = after - (initial.get(changed) ?? 0);
      if (delta) projected.set(changed, clampReputation((state.reputation.get(changed) ?? 0) + delta));
    }
  }
  return preserved;
}

/** Only try a gate after freely available quests and deliveries are exhausted.
 * Commit the detour together with its actual reward, including prerequisite,
 * material, timing, standing and exclusive-quest checks on the trial route. */
function unlockReputationReward(state: PlannerState, deficits: ReadonlyMap<number, number>): boolean {
  if ([...state.inLog].some(id => state.dataset.questById.get(id)?.timeLimit)) return false;
  for (const [faction, deficit] of deficits) {
    const goal = state.repTargets.get(faction);
    if (!goal || deficit <= 0 || (state.reputation.get(faction) ?? 0) >= standingPoints(goal)) continue;
    const candidates = new Set(state.index.forReputation(faction));
    for (const record of state.dataset.repeatables) {
      const quest = state.dataset.questById.get(record.id);
      if (quest && factionGain(record.rewards, faction) > 0) candidates.add(quest);
    }
    for (const quest of candidates) {
      const record = state.repSources.get(quest.id);
      if (!record && state.index.dungeonFor(quest)) continue;
      const required = new Map<number, number>();
      for (const gate of [quest.minRepGate, record?.minRepGate, ...(quest.repObjectives ?? [])]) {
        if (gate?.[1] != null && !passesRepGate(state.reputation, gate)) {
          required.set(gate[0], Math.max(required.get(gate[0]) ?? -Infinity, gate[1]));
        }
      }
      if (!required.size) continue;
      const trial = forkPlannerState(state);
      for (const [id, points] of required) trial.reputation.set(id, points);
      if (!(record ? reputationQuestAllowed(trial, quest) : availableReputationQuest(trial, quest))) continue;
      trial.reputation = new Map(state.reputation);
      trial.postQuestDeficits = undefined;
      const protectedGoals = new Set([...state.repFactions, ...required.keys()]);
      for (const [id, threshold] of required) {
        const name = state.dataset.factionById.get(id)?.name ?? `Faction ${id}`;
        while ((trial.reputation.get(id) ?? 0) < threshold &&
          addReputationGrind(trial, id, name, threshold, protectedGoals, undefined, quest.name)) { /* continue through rank caps */ }
      }
      const name = state.dataset.factionById.get(faction)?.name ?? `Faction ${faction}`;
      const completed = record ? addReputationDelivery(trial, faction, name, standingPoints(goal), false, quest.id)
        : playReputationQuest(trial, quest);
      if (!completed || (trial.reputation.get(faction) ?? 0) <= (state.reputation.get(faction) ?? 0)) continue;
      Object.assign(state, trial, { postQuestDeficits: deficits });
      return true;
    }
  }
  return false;
}

/** Pause a normal end-of-route farm at a standing that can open a selected
 * reward, so the quest pass gets a chance to spend it before farming on. */
function nextStandingUnlock(state: PlannerState, faction: number, target: number): number {
  const current = state.reputation.get(faction) ?? 0;
  let next = target;
  for (const [beneficiary, goal] of state.repTargets) {
    if ((state.reputation.get(beneficiary) ?? 0) >= standingPoints(goal)) continue;
    for (const quest of state.index.forReputation(beneficiary)) {
      if (state.done.has(quest.id)) continue;
      for (const gate of [quest.minRepGate, ...(quest.repObjectives ?? [])]) {
        if (gate?.[0] === faction && gate[1] != null && current < gate[1] && gate[1] < next) next = gate[1];
      }
    }
    for (const source of state.dataset.repeatables) {
      if (factionGain(source.rewards, beneficiary) <= 0 || (state.repTurnIns.get(source.id) ?? 0) >= deliveryLimit(source)) continue;
      const quest = state.dataset.questById.get(source.id);
      for (const gate of [source.minRepGate, quest?.minRepGate, ...(quest?.repObjectives ?? [])]) {
        if (gate?.[0] === faction && gate[1] != null && current < gate[1] && gate[1] < next) next = gate[1];
      }
    }
  }
  return next;
}

function addReputationPhase(state: PlannerState, optimizeQuestOrder: boolean, seed: number | undefined,
  preserveDeficits: ReadonlyMap<number, number> | undefined, exactDungeonStops: boolean): boolean {
  if (!state.prefs.reputationGoals?.length) return false;
  const targetLevel = state.prefs.targetLevel;
  if (state.level < targetLevel) {
    if (state.prefs.reputationGoals.some(g => (state.reputation.get(g.factionId) ?? 0) < standingPoints(g.target))) {
      addStep(state, { kind: "reputation", title: "Reputation farming deferred",
        detail: `The route reached level ${state.level}. End-of-route reputation farming starts at level ${targetLevel}.`,
        zone: state.position.zone ?? 0, x: state.position.x ?? 50, y: state.position.y ?? 50 });
    }
    return false;
  }
  let reordered = false;
  const repeatableIds = new Set(state.dataset.repeatables.map((r) => r.id));
  const goals = [...state.prefs.reputationGoals];
  if (seed !== undefined && seed !== 0) {
    const random = mulberry32(seed);
    for (let i = goals.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [goals[i], goals[j]] = [goals[j], goals[i]];
    }
  }
  const introduced = new Set<number>();
  state.postQuestDeficits = preserveDeficits;
  let grinding = false;
  for (;;) {
    let madeProgress = false;
    const protectedGoals = new Set<number>();
    for (const goal of goals) {
      const earned = state.reputation.get(goal.factionId) ?? 0;
      const targetPoints = standingPoints(goal.target);
      if (earned >= targetPoints) {
        protectedGoals.add(goal.factionId);
        continue;
      }
      const factionName = state.dataset.factionById.get(goal.factionId)?.name ?? `Faction ${goal.factionId}`;
      const first = state.steps.length;
      const point = state.position;
      const time = state.minutes;
      while ((state.reputation.get(goal.factionId) ?? 0) < targetPoints) {
        if (grinding) {
          const threshold = nextStandingUnlock(state, goal.factionId, targetPoints);
          if (addReputationGrind(state, goal.factionId, factionName, threshold, protectedGoals) &&
              (state.reputation.get(goal.factionId) ?? 0) < threshold) continue;
          break;
        }
        if (seed !== undefined && addReputationDelivery(state, goal.factionId, factionName, targetPoints, true)) continue;
        reordered = addReputationQuests(state, goal.factionId, targetPoints, repeatableIds, optimizeQuestOrder) || reordered;
        if ((state.reputation.get(goal.factionId) ?? 0) >= targetPoints) break;
        if (addReputationDelivery(state, goal.factionId, factionName, targetPoints)) continue;
        if (addReputationDungeon(state, goal.factionId, exactDungeonStops)) continue;
        break;
      }
      protectedGoals.add(goal.factionId);
      if (first === state.steps.length) continue;
      madeProgress = true;
      if (introduced.has(goal.factionId)) continue;
      introduced.add(goal.factionId);
      state.steps.splice(first, 0, {
        id: `s${++state.stepId}`, time, level: state.level, kind: "reputation",
        title: `Level ${targetLevel} reputation: ${factionName} → ${standingLabel(goal.target)}`,
        detail: `${earned.toLocaleString()} / ${targetPoints.toLocaleString()} reputation.` +
          (state.dataset.meta.reputationBases?.[goal.factionId] && !state.character.reputations?.some(r => r.id === goal.factionId)
            ? " Starting standing estimated from character race and class." : ""),
        zone: point.zone ?? 0, zoneName: zoneName(state.dataset, point.zone), x: point.x ?? 50, y: point.y ?? 50,
      });
    }
    // A later faction can unlock an earlier source. During farming, each
    // batch improves its target while preserving higher-priority progress.
    if (!grinding && !madeProgress && preserveDeficits) madeProgress = unlockReputationReward(state, preserveDeficits);
    if (grinding && !madeProgress) break;
    // Farming can change eligibility for quests and deliveries in other factions.
    // Exhaust those newly opened rewards before scheduling another farming pass.
    grinding = !madeProgress;
  }

  // A later signed reward can change an earlier goal's final standing.
  for (const goal of goals) {
    const earned = state.reputation.get(goal.factionId) ?? 0;
    const targetPoints = standingPoints(goal.target);
    const factionName = state.dataset.factionById.get(goal.factionId)?.name ?? `Faction ${goal.factionId}`;
    if (earned < targetPoints) {
      const limited = state.dataset.repeatables.filter(source => source.schedule === "repeatable" &&
        source.maxTurnInsPerReset == null && state.repTurnIns.get(source.id) === ESTIMATED_DELIVERY_LIMIT &&
        factionGain(source.rewards, goal.factionId) > 0);
      const shortfall = `${standingLabel(goal.target)} needs ${(targetPoints - earned).toLocaleString()} more ${factionName} reputation.`;
      addStep(state, {
        kind: "reputation",
        title: limited.length ? `${factionName} repeatable estimate reached` : `No reliable ${factionName} source left`,
        detail: [shortfall, ...limited.map(source =>
          `The guide includes ${ESTIMATED_DELIVERY_LIMIT} turn-ins of ${source.name}. The live reward ceiling is unknown.`)].join(" "),
        zone: state.position.zone ?? 0,
        x: state.position.x ?? 50,
        y: state.position.y ?? 50,
      });
    }
  }
  return reordered;
}

function questValue(state: PlannerState, quest: Quest): { xp: number; minutes: number; start: Location | null; end: Location | null; crossRegion: boolean } {
  const alreadyAccepted = state.inLog.has(quest.id);
  const knownStart = questStartLocation(quest, state.position);
  const current: Location = {
    zone: state.position.zone ?? quest.zone,
    x: state.position.x ?? 50,
    y: state.position.y ?? 50,
  };
  // Never invent a zone-center location for a quest with missing world data.
  // Item-started and rare-drop quests often have no start/end in the dataset, and
  // a made-up marker is worse than leaving the quest out of the route.
  const start = knownStart ?? (alreadyAccepted ? current : null);
  const end = start ? questEndLocation(quest, start) : null;
  if (!start || !end) {
    return { xp: 0, minutes: 0, start: null, end: null, crossRegion: false };
  }
  const regions = new Set<number>();
  const baseRegion = regionOf(start?.zone ?? quest.zone);
  if (baseRegion != null) regions.add(baseRegion);
  let minutes = 0;
  let cursor: Point = state.position;
  if (!alreadyAccepted) {
    const toStart = travelEstimate(state.dataset, cursor, start);
    minutes += toStart.minutes;
    cursor = start;
  }
  let xp = quest.xp * questXpFactor(state.level, quest.level);
  for (const objective of state.index.objectivesFor(quest)) {
    if (objective.type === "reputation") continue;
    const { location, workMinutes, xp: objectiveXp } = objectiveDestination(state, objective, cursor, quest.level);
    if (!location && objective.type === "item" && objective.target != null && MARKET_CRAFTS.has(objective.target)) {
      return { xp: 0, minutes: 0, start: null, end: null, crossRegion: false };
    }
    if (location) {
      const region = regionOf(location.zone);
      if (region != null) regions.add(region);
      minutes += travelEstimate(state.dataset, cursor, location).minutes;
      cursor = location;
    }
    minutes += workMinutes ?? objectiveWorkMinutes(state.level, quest, objective);
    xp += objectiveXp ?? objectiveMobXp(state, quest, objective);
  }
  if (end) {
    const region = regionOf(end.zone);
    if (region != null) regions.add(region);
    minutes += travelEstimate(state.dataset, cursor, end).minutes;
  }
  return { xp, minutes: minutes + 0.5, start, end, crossRegion: regions.size > 1 };
}

/** Best XP hiding behind this quest in its follow-ups, two links deep. */
function chainValue(dataset: Dataset, done: Set<number>, questId: number): number {
  let best = 0;
  for (const childId of dataset.children.get(questId) ?? []) {
    if (done.has(childId)) continue;
    const child = dataset.questById.get(childId);
    if (!child) continue;
    if (child.xp > best) best = child.xp;
    for (const grandId of dataset.children.get(childId) ?? []) {
      if (done.has(grandId)) continue;
      const grand = dataset.questById.get(grandId);
      if (grand && grand.xp * 0.6 > best) best = grand.xp * 0.6;
    }
  }
  return best;
}

function conflictsWithLog(state: PlannerState, quest: Quest): boolean {
  for (const other of state.index.exclusiveWith.get(quest.id) ?? []) {
    if (state.done.has(other) || state.inLog.has(other)) return true;
  }
  return false;
}

function isQuestAvailable(state: PlannerState, quest: Quest): boolean {
  const done = state.done;
  const level = state.level;
  const questZone = state.dataset.zoneById.get(quest.zone);
  if (!questZone) return false;
  if (done.has(quest.id)) return false;
  if (!reputationQuestAllowed(state, quest)) return false;
  if (quest.xp <= 0 && quest.objectives.length === 0 && !isClassQuest(quest)) return false;
  if (!hasRace(quest, state.character.race) || !hasClass(quest, state.character.class)) return false;
  if (quest.level > level + 5) return false;
  if (quest.level < level - 11) {
    // A grey quest is still worth it when it opens something useful, or when it
    // advances a selected reputation goal that has not been reached yet.
    const children = state.dataset.children.get(quest.id) ?? [];
    if (!children.length && reputationGainFor(state, quest) <= 0) return false;
  }
  if (quest.minLevel > level) return false;
  if (quest.maxLevel != null && level > quest.maxLevel) return false;
  if (quest.preAll.some((id) => !done.has(id))) return false;
  if (quest.preAny.length && !quest.preAny.some((id) => done.has(id))) return false;
  if (conflictsWithLog(state, quest)) return false;
  if (state.prefs.excludedZones.includes(quest.zone)) return false;
  if (isClassQuest(quest) && !state.prefs.includeClassQuests) return false;
  if (isProfessionQuest(quest) && !state.prefs.professions.includes(quest.requiredSkill ?? -1)) return false;
  return true;
}

/** A missing dungeon quest is worth a detour only if it gives gear or selected reputation. */
function dungeonQuestRequired(state: PlannerState, quest: Quest): boolean {
  if ((quest.rewardItems?.length ?? 0) > 0) return true;
  return quest.reputationRewards.some(
    (reward) => reward.amount > 0 && state.prefs.reputationGoals.some((goal) => goal.factionId === reward.faction),
  );
}

function buildCandidates(state: PlannerState): Candidate[] {
  const candidates: Candidate[] = [];
  const done = state.done;
  const level = state.level;
  const target = state.prefs.targetLevel;

  const currentZone = state.position.zone;
  const currentContinent = currentZone ? state.dataset.zoneById.get(currentZone)?.continent : undefined;
  const currentRegion = regionOf(currentZone);

  const selectedDungeons = state.index.dungeons;
  const breadcrumbFor = state.index.breadcrumbs;

  for (const quest of state.index.atLevel(level)) {
    // Completed quests in the log are handled by the turn-in pass below. Treating
    // them as normal quests would either duplicate the step or run grey-quest
    // filters against work the player has already done.
    if (state.ready.has(quest.id)) continue;
    if (!isQuestAvailable(state, quest)) continue;
    const questZone = state.dataset.zoneById.get(quest.zone)!;

    const dungeon = state.index.dungeonFor(quest);
    if (dungeon) {
      if (!state.prefs.dungeons.includes(dungeon.id)) continue;
      // A quest with no objectives is a breadcrumb or lead-in, not work inside the
      // instance: plan it like a normal quest so its giver and turn-in are in the route.
      if (quest.objectives.length > 0) continue;
      // A selected dungeon's breadcrumb is handled by the pickup/turn-in
      // candidates, so it can be carried until the route passes its NPCs.
      if (breadcrumbFor.has(quest.id)) continue;
      const start = questStartLocation(quest, state.position);
      const end = questEndLocation(quest, state.position);
      if (isInsideDungeon(dungeon, start, quest.start) || isInsideDungeon(dungeon, end, quest.end)) continue;
    }

    const value = questValue(state, quest);
    if (!value.start) continue;
    const chain = chainValue(state.dataset, state.done, quest.id);
    let score = value.xp / Math.max(0.6, value.minutes);
    score *= 1 + Math.min(0.45, chain / 6000);
    const reputationGain = reputationGainFor(state, quest);
    if (reputationGain > 0) {
      // A grey quest can have no XP but still be the best way to advance a
      // selected reputation goal, so give the reputation a small score floor.
      score = Math.max(score, (reputationGain * 3) / Math.max(0.6, value.minutes));
      score *= 1 + Math.min(0.9, reputationGain / 200);
    }
    if (isClassQuest(quest)) score = Math.max(score, 70) * 1.45;
    if (isProfessionQuest(quest)) score *= 0.55;
    if (state.prefs.preferredZones.includes(quest.zone)) score *= 1.22;
    else if (state.prefs.preferredZones.length > 0) score *= 0.94;
    if (dungeon) score *= 1.08;
    // Stay in the region the character is already in. Without this, a global
    // greedy score produces a zig-zag across both continents.
    const questRegion = regionOf(quest.zone);
    if (currentRegion && questRegion === currentRegion) score *= 1.7;
    else if (questRegion != null && state.visitedRegions.has(questRegion)) score *= 0.12;
    else {
      const questContinent = questZone.continent;
      score *= currentContinent != null && questContinent === currentContinent ? 0.78 : 0.42;
    }
    if (value.minutes > 12) score *= 0.82;
    if (value.minutes > 22) score *= 0.7;
    // Prefer quests the character can handle now; a quest several levels above is
    // more dangerous and should wait until the route has caught up.
    if (quest.level > level + 2) score *= 0.75;
    else if (quest.level > level) score *= 0.9;
    else score *= 1.05;
    if (state.rng && state.jitter) score *= 1 + (state.rng() - 0.5) * state.jitter;
    if (level >= target) break;
    candidates.push({ kind: "quest", quest, score, xp: value.xp, minutes: value.minutes, start: value.start, end: value.end, crossRegion: value.crossRegion });
  }

  // Pick up dungeon quests and their breadcrumbs when the route is already in
  // the giver's region. They can sit in the log until the dungeon is due.
  const pickups = new Map<number, { quest: Quest; dungeon: Dungeon; futureXp: number }>();
  const considerPickup = (quest: Quest, dungeon: Dungeon, futureXp: number) => {
    if (state.dungeonRunsDone.has(dungeon.id)) return;
    if (done.has(quest.id) || state.inLog.has(quest.id) || state.pendingTurnIns.has(quest.id)) return;
    if (!hasRace(quest, state.character.race) || !hasClass(quest, state.character.class)) return;
    if (!reputationQuestAllowed(state, quest)) return;
    if (state.prefs.excludedZones.includes(quest.zone) || (isClassQuest(quest) && !state.prefs.includeClassQuests)) return;
    if (quest.minLevel > level) return;
    if (quest.preAll.some((id) => !done.has(id))) return;
    if (quest.preAny.length && !quest.preAny.some((id) => done.has(id))) return;
    if (conflictsWithLog(state, quest)) return;
    if (isProfessionQuest(quest) && !state.prefs.professions.includes(quest.requiredSkill ?? -1)) return;
    const start = questStartLocation(quest, state.position);
    if (!start) return;
    if (isInsideDungeon(dungeon, start, quest.start)) return;
    if (regionOf(start.zone) !== currentRegion) return;
    const existing = pickups.get(quest.id);
    if (!existing || futureXp > existing.futureXp) pickups.set(quest.id, { quest, dungeon, futureXp });
  };
  for (const dungeon of selectedDungeons) {
    for (const id of dungeon.quests) {
      const quest = state.dataset.questById.get(id);
      if (!quest || quest.objectives.length === 0) continue;
      considerPickup(quest, dungeon, quest.xp * questXpFactor(level, quest.level));
    }
  }
  for (const [breadcrumbId, children] of breadcrumbFor) {
    const quest = state.dataset.questById.get(breadcrumbId);
    if (!quest) continue;
    // A breadcrumb is only useful while at least one child quest is still missing.
    const useful = children.some(
      (child) => !done.has(child.id) && !state.inLog.has(child.id) && !state.pendingTurnIns.has(child.id),
    );
    if (!useful) continue;
    const dungeon = state.index.dungeonFor(quest) ?? state.index.dungeonFor(children[0]);
    if (!dungeon) continue;
    const futureXp = Math.max(...children.map((child) => child.xp * questXpFactor(level, child.level)), quest.xp);
    considerPickup(quest, dungeon, futureXp);
  }
  for (const { quest, dungeon, futureXp } of pickups.values()) {
    const start = questStartLocation(quest, state.position);
    if (!start) continue;
    const minutes = travelEstimate(state.dataset, state.position, start).minutes + 0.2;
    const score = (futureXp * 0.25) / Math.max(1, minutes);
    candidates.push({ kind: "pickup", quest, dungeon, score, xp: 0, minutes, start, end: start });
  }

  // Turn in completed quests and breadcrumbs when the route is in the turn-in
  // NPC's region, instead of forcing the trip right after the run. A ready quest
  // is already done: a dungeon tag must not hide an outside turn-in, and a grey
  // quest still deserves the trip when the route is already at the NPC.
  const turnInIds = new Set<number>(state.pendingTurnIns);
  for (const id of state.ready) turnInIds.add(id);
  for (const questId of turnInIds) {
    if (done.has(questId)) continue;
    const quest = state.dataset.questById.get(questId);
    if (!quest || !reputationQuestAllowed(state, quest)) continue;
    const end = questEndLocation(quest, state.position);
    if (!end) continue;
    const dungeon = state.index.dungeonFor(quest);
    // A turn-in inside an instance can only happen during that dungeon's run.
    // The dungeon card handles it when selected; otherwise the player cannot get in.
    if (dungeon && isInsideDungeon(dungeon, end, quest.end)) continue;
    if (regionOf(end.zone) !== currentRegion) continue;
    const minutes = travelEstimate(state.dataset, state.position, end).minutes + 0.25;
    const questXp = quest.xp * questXpFactor(level, quest.level);
    const base = state.ready.has(questId) ? READY_TURNIN_BASE : PENDING_TURNIN_BASE;
    let score = ((questXp + base) * 0.5) / Math.max(0.25, minutes);
    if (minutes <= 0.75) score += TURNIN_AT_FEET_BONUS;
    const reputationGain = reputationGainFor(state, quest);
    if (reputationGain > 0) score *= 1 + Math.min(0.9, reputationGain / 200);
    candidates.push({ kind: "turnin", quest, dungeon, score, xp: questXp, minutes, start: end, end });
  }

  // Dungeon runs are evaluated as one card rather than as dozens of quests inside.
  for (const dungeon of state.dataset.dungeons) {
    const mandatory = (state.prefs.mandatoryDungeons ?? []).includes(dungeon.id);
    if (!mandatory && !state.prefs.dungeons.includes(dungeon.id)) continue;
    if (state.dungeonRunsDone.has(dungeon.id)) continue;
    if (level < dungeon.levelMin - 1) continue;
    if (level > dungeon.levelMax + 6) continue;
    const acceptable = dungeon.quests.map(id => state.dataset.questById.get(id))
      .filter((q): q is Quest => !!q && canPlanDungeonQuest(state, q));
    // Run the dungeon once, after the route has picked up every acceptable
    // quest. At the dungeon's level cap, the fallback decides what to skip.
    // A required dungeon runs as soon as it is eligible and takes every
    // acceptable quest. A likely one waits for its pickups until the level cap.
    const deadline = mandatory || level >= dungeon.levelMax;
    const missing = acceptable.filter(
      (q) =>
        !state.inLog.has(q.id) &&
        !state.ready.has(q.id) &&
        !state.pendingTurnIns.has(q.id) &&
        // A no-objective loot quest has no separate pickup to wait for.
        !(q.sourceItem && q.objectives.length === 0),
    );
    if (!mandatory && !deadline && missing.length) continue;
    const selected = mandatory
      ? acceptable
      : acceptable.filter((q) => {
          if (state.ready.has(q.id)) return true;
          // A carried quest still waits until it is close to the character's level.
          if (state.inLog.has(q.id)) return q.level <= level + 1;
          // A no-objective loot quest is completed by the run itself: there is no
          // separate giver step to pick up first, so it can go in immediately.
          if (q.sourceItem && q.objectives.length === 0) return true;
          // At the deadline, only a required missing quest is worth a detour.
          return deadline && dungeonQuestRequired(state, q);
        });
    const available = eligibleDungeonDeliveries(state, dungeon, selected);
    if (!available.length) continue;
    const entrance = dungeon.entrance.zone && dungeon.entrance.x != null && dungeon.entrance.y != null
      ? { zone: dungeon.entrance.zone, x: dungeon.entrance.x, y: dungeon.entrance.y }
      : null;
    if (!entrance) continue;
    const runQuests = available.filter((q) => !state.ready.has(q.id));
    const turnInOnly = available.filter((q) => state.ready.has(q.id));
    const estimate = estimateDungeonRoute(state, dungeon, available);
    const questXp =
      runQuests.reduce((sum, q) => sum + q.xp * questXpFactor(level, q.level), 0) * 1.12 +
      turnInOnly.reduce((sum, q) => sum + q.xp * questXpFactor(level, q.level), 0);
    const xp = Math.round(questXp);
    const minutes = estimate.minutes;
    // A selected dungeon is a deliberate player choice: make sure it is not
    // silently dropped just because nearby quests score slightly better.
    // A required dungeon goes ahead of every normal quest.
    let score = (xp / Math.max(5, minutes)) * 3.0;
    if (mandatory) score = Number.POSITIVE_INFINITY;
    const reputationGain = available.reduce((sum, quest) => sum + reputationGainFor(state, quest), 0);
    if (reputationGain > 0) score *= 1 + Math.min(0.9, reputationGain / 200);
    if (currentZone && entrance.zone === currentZone) score *= 1.35;
    else if (currentContinent != null && state.dataset.zoneById.get(entrance.zone)?.continent === currentContinent) score *= 0.85;
    else score *= 0.5;
    candidates.push({
      kind: "dungeon",
      dungeon,
      dungeonQuests: available,
      score,
      xp,
      minutes,
      start: estimate.start ?? entrance,
      end: estimate.end ?? entrance,
    });
  }

  return candidates;
}

const BATCH_RADIUS = 120;
const MAX_BATCH_QUESTS = 5;
/** A completed quest is mostly a free turn-in; a small base keeps it on the route. */
const READY_TURNIN_BASE = 300;
const PENDING_TURNIN_BASE = 120;
/** A turn-in at the player's feet is free; do it before walking away. */
const TURNIN_AT_FEET_BONUS = 10_000;

interface BatchObjective {
  quest: Quest;
  objective: PlannedObjective;
  location: Location;
}

interface BatchStop {
  location: Location;
  objectives: BatchObjective[];
}

function isKillObjective(objective: QuestObjective): boolean {
  return objective.type === "creature" || objective.type === "killcredit" || objective.type === "spell";
}

/** Share "Wastewander " once in a merged step instead of repeating it. */
function sharedPrefix(names: string[]): string {
  if (names.length < 2) return "";
  let prefix = names[0];
  for (const name of names.slice(1)) {
    while (prefix && !name.startsWith(prefix)) prefix = prefix.slice(0, -1);
  }
  return prefix.length >= 4 ? prefix : "";
}

function batchLabel(items: { name: string; amount: number }[], verb: string): string {
  if (!items.length) return "";
  const prefix = sharedPrefix(items.map((item) => item.name));
  const names = items.map((item) => item.name.slice(prefix.length));
  const sameAmount = items.every((item) => item.amount === items[0].amount);
  const body = sameAmount
    ? `${prefix}${names.join(" and ")} ×${items[0].amount}`
    : items.map((item, index) => `${index === 0 ? prefix : ""}${names[index]} ×${item.amount}`).join(" and ");
  return `${verb} ${body}`;
}

/** Whether two quests have objectives in the same camp, or share a kill/drop source. */
function questsOverlap(dataset: Dataset, a: Quest, b: Quest): boolean {
  for (const oa of a.objectives) {
    if (oa.type === "reputation") continue;
    for (const ob of b.objectives) {
      if (ob.type === "reputation") continue;
      if (isKillObjective(oa) && isKillObjective(ob) && oa.target != null && oa.target === ob.target) return true;
      if (isKillObjective(oa) && ob.type === "item" && ob.locations.some((loc) => loc.sourceId === oa.target)) return true;
      if (isKillObjective(ob) && oa.type === "item" && oa.locations.some((loc) => loc.sourceId === ob.target)) return true;
      for (const la of oa.locations) {
        for (const lb of ob.locations) {
          if (la.zone && lb.zone && la.zone === lb.zone && zoneDistance(dataset, la.zone, la, lb) <= BATCH_RADIUS) return true;
        }
      }
    }
  }
  return false;
}

function canBatchQuest(state: PlannerState, quest: Quest): boolean {
  // Shared camps pick a common raw drop location. Keep trade crafts on the
  // single-quest path so moving between pickups cannot override procurement.
  const objectives = state.index.objectivesFor(quest);
  return objectives.length > 0 && quest.timeLimit == null &&
    !quest.minRepGate && !quest.maxRepGate && !quest.repObjectives?.length && !state.repSources.has(quest.id) &&
    objectives.every(o => o.type === "reputation" || (o.locations.length > 0 &&
      (o.type !== "item" || o.target == null || !MARKET_CRAFTS.has(o.target))));
}

/** The other available quests that can be done in the same trip as the seed. */
function findQuestBatch(state: PlannerState, seed: Quest): Quest[] {
  if (state.ready.has(seed.id) || !canBatchQuest(state, seed)) return [seed];
  if (!state.inLog.has(seed.id) && !questStartLocation(seed, state.position)) return [seed];
  const region = regionOf(seed.zone);
  if (region == null) return [seed];
  const candidates = state.index.inRegion(region).filter((quest) => {
    if (quest.id === seed.id) return false;
    if (state.index.dungeonFor(quest)) return false;
    if (state.done.has(quest.id) || state.pendingTurnIns.has(quest.id) || state.ready.has(quest.id)) return false;
    if (!canBatchQuest(state, quest)) return false;
    if (!questEndLocation(quest, state.position)) return false;
    if (state.inLog.has(quest.id)) return !conflictsWithLog(state, quest) &&
      !state.prefs.excludedZones.includes(quest.zone) && (state.prefs.includeClassQuests || !isClassQuest(quest)) &&
      (!isProfessionQuest(quest) || state.prefs.professions.includes(quest.requiredSkill!));
    if (!questStartLocation(quest, state.position)) return false;
    return isQuestAvailable(state, quest);
  });
  const batch: Quest[] = [seed];
  let changed = true;
  while (changed && batch.length < MAX_BATCH_QUESTS) {
    changed = false;
    for (const candidate of candidates) {
      if (batch.length >= MAX_BATCH_QUESTS) break;
      if (batch.some((quest) => quest.id === candidate.id)) continue;
      if (batch.some(quest => state.index.exclusiveWith.get(candidate.id)?.has(quest.id))) continue;
      if (batch.some((quest) => questsOverlap(state.dataset, quest, candidate))) {
        batch.push(candidate);
        changed = true;
      }
    }
  }
  return batch;
}

/** A drop source that matches a kill target in the batch uses that target's camp. */
function batchObjectiveLocation(state: PlannerState, objective: QuestObjective, batch: Quest[]): Location | null {
  if (objective.type === "item") {
    const killTargets = new Set<number>();
    for (const quest of batch) {
      for (const item of quest.objectives) {
        if (isKillObjective(item) && item.target != null) killTargets.add(item.target);
      }
    }
    const source = objective.locations.find((location) => location.sourceId != null && killTargets.has(location.sourceId));
    if (source) return source;

    // Two item objectives are often batched because their nearest spawns are close,
    // even when those spawns drop only one of the items. Prefer a shared source so
    // the single map marker lands somewhere that can progress both.
    const sharedSources = new Set<number>();
    for (const quest of batch) {
      for (const item of quest.objectives) {
        if (item === objective) continue;
        for (const location of item.locations) {
          if (location.sourceId != null) sharedSources.add(location.sourceId);
        }
      }
    }
    const shared = objective.locations.filter(
      (location) => location.sourceId != null && sharedSources.has(location.sourceId),
    );
    if (shared.length) {
      return bestObjectiveLocation({ ...objective, locations: shared }, state.position);
    }
  }
  return bestObjectiveLocation(objective, state.position);
}

/** Compare the work the planner would actually do for each seed, including
 * shared objectives, pickups, travel and turn-ins. Only useful XP up to the
 * target counts. Retain the seed's existing quest and preference weights. */
function chooseQuestBatchCandidate(
  state: PlannerState, candidates: Candidate[], proposed: Candidate, target: number, mode: "late" | "full",
): Candidate {
  if (proposed.kind !== "quest" || (mode === "late" && state.level < target - 3)) return proposed;
  const shortlist = candidates.filter(candidate => candidate.kind === "quest").slice(0, mode === "late" ? 4 : 6);
  if (shortlist.length < 2) return proposed;
  let remainingXp = -state.xp;
  for (let level = state.level; level < target; level++) remainingXp += xpForLevel(state.dataset.meta, level);
  if (remainingXp <= 0) return proposed;
  let best = proposed;
  let bestRate = 0;
  for (const candidate of shortlist) {
    if (!candidate.quest) continue;
    const trial = forkPlannerState(state);
    addQuestBatch(trial, candidate.quest);
    const earned = Math.min(remainingXp, trial.xpTotal - state.xpTotal);
    const elapsed = Math.max(0.05, trial.minutes - state.minutes);
    const weight = candidate.score * Math.max(0.6, candidate.minutes) / Math.max(1, candidate.xp);
    const rate = earned * weight / elapsed;
    if (rate > bestRate) {
      best = candidate;
      bestRate = rate;
    }
  }
  return best;
}

function addQuestBatch(state: PlannerState, seed: Quest): void {
  const batch = findQuestBatch(state, seed);
  if (batch.length <= 1) {
    addQuest(state, seed);
    return;
  }
  const group = `batch:${seed.id}:${state.stepId}`;

  // Accept every quest the player is not already carrying, closest giver first.
  const acceptStops = batch
    .filter((quest) => !state.inLog.has(quest.id))
    .map((quest) => ({ quest, start: questStartLocation(quest, state.position) }))
    .filter((item): item is { quest: Quest; start: Location } => item.start != null);
  while (acceptStops.length) {
    let bestIndex = 0;
    let bestMinutes = Infinity;
    for (let index = 0; index < acceptStops.length; index += 1) {
      const minutes = travelEstimate(state.dataset, state.position, acceptStops[index].start).minutes;
      if (minutes < bestMinutes) {
        bestMinutes = minutes;
        bestIndex = index;
      }
    }
    const [item] = acceptStops.splice(bestIndex, 1);
    moveTo(state, item.start, `Travel to ${zoneName(state.dataset, item.start.zone)}`);
    state.minutes += 0.2;
    addStep(state, {
      kind: "accept",
      title: item.quest.sourceItem ? `Loot: ${item.quest.name}` : `Accept: ${item.quest.name}`,
      detail: item.quest.sourceItem
        ? item.quest.start?.type === "npc"
          ? `Kill ${item.quest.start.name}, loot the quest starter, then use it to accept the quest`
          : `Loot the quest starter from ${item.quest.start?.name ?? "the source"}, then use it to accept the quest`
        : item.quest.start?.name
          ? `From ${item.quest.start.name}`
          : "Pick up the quest",
      zone: safeZone(state.dataset, item.start.zone, item.quest.zone),
      x: item.start.x ?? 50,
      y: item.start.y ?? 50,
      questId: item.quest.id,
      questName: item.quest.name,
      sourceItem: item.quest.sourceItem ?? undefined,
      ...npcFields(item.quest.start),
      group,
    });
    state.inLog.add(item.quest.id);
  }

  const objectives: BatchObjective[] = [];
  for (const quest of batch) {
    for (const objective of state.index.objectivesFor(quest)) {
      if (objective.type === "reputation") continue;
      const location = batchObjectiveLocation(state, objective, batch);
      if (location) objectives.push({ quest, objective, location });
    }
  }
  const stops: BatchStop[] = [];
  for (const item of objectives) {
    let stop = stops.find(
      (candidate) =>
        candidate.location.zone === item.location.zone &&
        zoneDistance(state.dataset, item.location.zone, candidate.location, item.location) <= BATCH_RADIUS,
    );
    if (!stop) {
      stop = { location: item.location, objectives: [] };
      stops.push(stop);
    }
    stop.objectives.push(item);
  }

  const remainingStops = [...stops];
  const confirmedByTarget = new Map<number, number>();
  while (remainingStops.length) {
    let bestIndex = 0;
    let bestMinutes = Infinity;
    for (let index = 0; index < remainingStops.length; index += 1) {
      const minutes = travelEstimate(state.dataset, state.position, remainingStops[index].location).minutes;
      if (minutes < bestMinutes) {
        bestMinutes = minutes;
        bestIndex = index;
      }
    }
    const [stop] = remainingStops.splice(bestIndex, 1);

    const killGroups = new Map<number, { quest: Quest; objective: QuestObjective; amount: number; confirmed: number; xp: number }>();
    for (const item of stop.objectives) {
      if (!isKillObjective(item.objective) || item.objective.target == null) continue;
      const explicit = item.objective.type === "creature" && !item.objective.unverifiedKills;
      const remaining = (item.objective.amount || 1) - (explicit ? confirmedByTarget.get(item.objective.target) ?? 0 : 0);
      if (remaining <= 0) continue;
      const amount = remaining;
      const confirmed = explicit ? amount : 0;
      const existing = killGroups.get(item.objective.target);
      if (!existing || amount > existing.amount) {
        killGroups.set(item.objective.target, { quest: item.quest, objective: item.objective, amount,
          confirmed: Math.max(confirmed, existing?.confirmed ?? 0), xp: 0 });
      } else {
        existing.confirmed = Math.max(existing.confirmed, confirmed);
      }
    }
    const killTargets = new Set(killGroups.keys());
    const mergedItems = new Map<
      string,
      { name: string; amount: number; quests: Set<string>; sourceId: number; chance: number; extraKills: number }
    >();
    const separateItems = new Map<string, { item: BatchObjective; amount: number; quests: Set<string> }>();
    const others = new Map<string, BatchObjective>();
    for (const item of stop.objectives) {
      if (isKillObjective(item.objective)) continue;
      const key = `${item.objective.type}:${item.objective.target ?? item.objective.name ?? ""}`;
      if (item.objective.type === "item") {
        const source = item.objective.locations.find((location) => location.sourceId != null && killTargets.has(location.sourceId));
        if (source) {
          const existing = mergedItems.get(key);
          const amount = item.objective.amount || 1;
          if (existing) {
            existing.amount += amount;
            existing.quests.add(item.quest.name);
            existing.chance = Math.max(existing.chance, source.chance ?? 0.35);
          } else {
            mergedItems.set(key, {
              name: item.objective.name ?? "item",
              amount,
              quests: new Set([item.quest.name]),
              sourceId: source.sourceId!,
              chance: Math.max(0.08, source.chance ?? 0.35),
              extraKills: 0,
            });
          }
          continue;
        }
        const existing = separateItems.get(key);
        if (existing) {
          existing.amount += item.objective.amount || 1;
          existing.quests.add(item.quest.name);
        } else {
          separateItems.set(key, { item, amount: item.objective.amount || 1, quests: new Set([item.quest.name]) });
        }
      } else if (!others.has(key)) {
        others.set(key, item);
      }
    }
    for (const merged of mergedItems.values()) {
      const kill = killGroups.get(merged.sourceId);
      merged.extraKills = kill ? Math.max(0, Math.ceil(merged.amount / merged.chance) - kill.amount) : 0;
    }

    const killTitle = batchLabel(
      [...killGroups.values()].map((kill) => ({ name: kill.objective.name ?? "mob", amount: kill.amount })),
      "Kill",
    );
    const itemTitle = batchLabel(
      [...separateItems.values()].map((item) => ({ name: item.item.objective.name ?? "item", amount: item.amount })),
      "Collect",
    );
    const otherParts = [...others.values()].map((item) => {
      const verb = item.objective.type === "talk" ? "Speak with" : item.objective.type === "use" || item.objective.type === "object" ? "Use" : "Explore";
      return `${verb} ${item.objective.name ?? "target"}`;
    });
    const mergedTitle = batchLabel(
      [...mergedItems.values()].map((merged) => ({ name: merged.name, amount: merged.amount })),
      "collect",
    );
    const title = [killTitle, itemTitle, ...otherParts, mergedTitle].filter(Boolean).join(" · ");
    if (!title) continue;

    let work = 0;
    for (const kill of killGroups.values()) {
      work += objectiveWorkMinutes(state.level, kill.quest, { ...kill.objective, amount: kill.amount });
    }
    for (const merged of mergedItems.values()) {
      const kill = killGroups.get(merged.sourceId);
      const pull = 8 + Math.max(0, (kill?.quest.level ?? state.level) - state.level) * 1.2;
      work += (merged.extraKills * pull) / 60;
    }
    for (const item of separateItems.values()) {
      work += objectiveWorkMinutes(state.level, item.item.quest, { ...item.item.objective, amount: item.amount });
    }
    for (const item of others.values()) work += objectiveWorkMinutes(state.level, item.quest, item.objective);

    let xp = 0;
    for (const kill of killGroups.values()) {
      kill.xp = objectiveMobXp(state, kill.quest, { ...kill.objective, amount: kill.amount });
      xp += kill.xp;
    }
    for (const merged of mergedItems.values()) {
      const kill = killGroups.get(merged.sourceId);
      xp += Math.round(mobXp(state.level, kill?.quest.level ?? state.level) * merged.extraKills);
    }
    for (const item of separateItems.values()) {
      xp += objectiveMobXp(state, item.item.quest, { ...item.item.objective, amount: item.amount });
    }
    for (const item of others.values()) xp += objectiveMobXp(state, item.quest, item.objective);

    const primary =
      killGroups.values().next().value ??
      separateItems.values().next().value?.item ??
      others.values().next().value ??
      stop.objectives[0];
    const questNames = [...new Set(stop.objectives.map((item) => item.quest.name))];
    const detailParts = [`For ${questNames.join(" and ")}`];
    if (mergedItems.size) detailParts.push(`${mergedTitle} while here`);
    if (otherParts.length) detailParts.push(otherParts.join(", "));

    const kind: StepKind = killGroups.size
      ? "kill"
      : separateItems.size
        ? "collect"
        : others.values().next().value?.objective.type === "talk"
          ? "talk"
          : others.values().next().value?.objective.type === "use" || others.values().next().value?.objective.type === "object"
            ? "use"
            : "explore";
    moveTo(state, stop.location, `Travel to ${zoneName(state.dataset, stop.location.zone)}`);
    state.minutes += work;
    addStep(state, {
      kind,
      title,
      detail: detailParts.join(" · "),
      zone: safeZone(state.dataset, stop.location.zone, primary.quest.zone),
      x: stop.location.x ?? 50,
      y: stop.location.y ?? 50,
      questId: primary.quest.id,
      questName: primary.quest.name,
      objectiveIndex: primary.objective.i,
      objectiveRefs: stop.objectives.map(({ quest, objective }) => ({ questId: quest.id, index: objective.i, name: objective.name ?? undefined })),
      group,
      xp: xp || undefined,
    });
    for (const [target, kill] of killGroups) {
      if (kill.confirmed) confirmedByTarget.set(target, (confirmedByTarget.get(target) ?? 0) + kill.confirmed);
      addQuestKillXp(state, target, kill.confirmed, kill.amount, kill.xp);
      xp -= kill.xp;
    }
    addXp(state, xp, "mobs");
  }

  // Turn in every quest in the batch, closest NPC first.
  const turnIns = batch
    .map((quest) => ({
      quest,
      end: questEndLocation(quest, state.position),
    }))
    .filter((item): item is { quest: Quest; end: Location } => item.end != null);
  while (turnIns.length) {
    let bestIndex = 0;
    let bestMinutes = Infinity;
    for (let index = 0; index < turnIns.length; index += 1) {
      const minutes = travelEstimate(state.dataset, state.position, turnIns[index].end).minutes;
      if (minutes < bestMinutes) {
        bestMinutes = minutes;
        bestIndex = index;
      }
    }
    const [item] = turnIns.splice(bestIndex, 1);
    moveTo(state, item.end, `Travel to ${zoneName(state.dataset, item.end.zone)}`);
    state.minutes += 0.25;
    const questXp = Math.round(item.quest.xp * questXpFactor(state.level, item.quest.level));
    addStep(state, {
      kind: "turnin",
      title: `Turn in: ${item.quest.name}`,
      detail: item.quest.end?.name ? `To ${item.quest.end.name}` : `Reward: ${questXp.toLocaleString()} XP`,
      zone: safeZone(state.dataset, item.end.zone, item.quest.zone),
      x: item.end.x ?? 50,
      y: item.end.y ?? 50,
      questId: item.quest.id,
      questName: item.quest.name,
      ...npcFields(item.quest.end),
      xp: questXp || undefined,
      group,
    });
    addXp(state, questXp, "quests");
    addReputation(state, item.quest);
    state.done.add(item.quest.id);
    state.inLog.delete(item.quest.id);
    state.questCount += 1;
    if (isClassQuest(item.quest)) state.classQuests += 1;
  }
}

/** Nameplate marker fields for an NPC giver or turn-in. */
function npcFields(ref: EntityRef | null | undefined): Pick<GuideStep, "npcId" | "npcName"> {
  if (ref?.type !== "npc" || !ref.name) return {};
  return { npcId: ref.id, npcName: ref.name };
}

/** Nameplate marker fields for a creature or talk objective. */
function objectiveNpcFields(objective: QuestObjective): Pick<GuideStep, "npcId" | "npcName"> {
  if (objective.target == null || !objective.name) return {};
  if (objective.type === "creature" || objective.type === "killcredit" || objective.type === "talk") {
    return { npcId: objective.target, npcName: objective.name };
  }
  return {};
}

function addQuest(state: PlannerState, quest: Quest): void {
  const alreadyAccepted = state.inLog.has(quest.id);
  const readyToTurnIn = state.ready.has(quest.id);
  if (!readyToTurnIn && state.index.objectivesFor(quest).some(o => o.type === "item" && o.target != null &&
    MARKET_CRAFTS.has(o.target) && !objectiveDestination(state, o, state.position, quest.level).location)) return;
  const knownStart = questStartLocation(quest, state.position);
  const current: Location = {
    zone: state.position.zone ?? quest.zone,
    x: state.position.x ?? 50,
    y: state.position.y ?? 50,
  };
  const start = knownStart ?? (alreadyAccepted ? current : null);
  const end = start ? questEndLocation(quest, start) : null;
  if (!start || !end) return;
  if (!alreadyAccepted) moveTo(state, start, `Travel to ${zoneName(state.dataset, start.zone)}`);
  const startZone = safeZone(state.dataset, start?.zone, quest.zone);
  const endZone = safeZone(state.dataset, end?.zone, quest.zone);

  if (!alreadyAccepted) {
    const itemStart = Boolean(quest.sourceItem);
    state.minutes += 0.2;
    addStep(state, {
      kind: "accept",
      title: itemStart ? `Loot: ${quest.name}` : `Accept: ${quest.name}`,
      detail: itemStart
        ? quest.start?.type === "npc"
          ? `Kill ${quest.start.name}, loot the quest starter, then use it to accept the quest`
          : `Loot the quest starter from ${quest.start?.name ?? "the source"}, then use it to accept the quest`
        : quest.start?.name
          ? `From ${quest.start.name}`
          : "Pick up the quest",
      zone: startZone,
      x: start?.x ?? 50,
      y: start?.y ?? 50,
      questId: quest.id,
      questName: quest.name,
      sourceItem: quest.sourceItem ?? undefined,
      ...npcFields(quest.start),
      optional: isProfessionQuest(quest),
    });
  }
  state.questCount += 1;
  if (isClassQuest(quest)) state.classQuests += 1;

  if (!readyToTurnIn) {
    for (const objective of state.index.objectivesFor(quest)) {
      if (objective.type === "reputation") continue;
      const { location, purchase, workMinutes, xp: objectiveXp } = objectiveDestination(state, objective, state.position, quest.level);
      if (location) moveTo(state, location, `Travel to ${zoneName(state.dataset, location.zone)}`);
      state.minutes += workMinutes ?? objectiveWorkMinutes(state.level, quest, objective);
      const xp = objectiveXp ?? objectiveMobXp(state, quest, objective);
      const kind: StepKind =
        objective.type === "creature" || objective.type === "killcredit" || objective.type === "spell"
          ? "kill"
          : objective.type === "item"
            ? "collect"
            : objective.type === "object"
              ? "use"
              : objective.type === "talk"
                ? "talk"
                : "explore";
      const name = objective.name ?? quest.name;
      const quantity = objective.amount > 1 ? ` ×${objective.amount}` : "";
      const profession = objective.target == null ? undefined : MARKET_CRAFTS.get(objective.target);
      const shop = purchase?.kind === "auction" ? `${purchase.name} auction house` : purchase?.name;
      const stock = purchase?.maxCount == null ? "" : ` · Limited stock (up to ${purchase.maxCount}). If sold out, check the auction house.`;
      const craftAlternative = profession ? `Can also be crafted with ${profession}` : "Can also be crafted";
      const title =
        purchase
          ? `Buy ${name}${quantity} ${purchase.kind === "auction" ? "at the auction house" : `from ${purchase.name}`}`
          : kind === "kill"
            ? `Kill ${name}${quantity}`
            : kind === "collect"
              ? `Collect ${name}${quantity}`
              : kind === "use"
                ? `Use ${name}`
                : kind === "talk"
                  ? `Speak with ${name}`
                  : `Explore ${name}`;
      addStep(state, {
        kind,
        title,
        detail: shop
          ? `${shop}${stock} · ${craftAlternative} · Quest: ${quest.name}`
          : `Quest: ${quest.name}`,
        zone: safeZone(state.dataset, location?.zone, quest.zone),
        x: location?.x ?? 50,
        y: location?.y ?? 50,
        questId: quest.id,
        questName: quest.name,
        ...objectiveNpcFields(objective),
        objectiveIndex: objective.i,
        objectiveRefs: [{ questId: quest.id, index: objective.i, name: objective.name ?? undefined }],
        xp: xp || undefined,
        optional: isProfessionQuest(quest),
      });
      const count = objective.amount || 1;
      const confirmed = objective.type === "creature" && !objective.unverifiedKills ? count : 0;
      addQuestKillXp(state, objective.target, confirmed, count, xp);
      if (!objective.locations.length && location == null) {
        // Keep the guide moving even when the database has no spawn point.
        const fallback = locationForZone(state.dataset, quest.zone);
        if (fallback) state.position = fallback;
      }
    }
  }

  if (end) moveTo(state, end, `Travel to ${zoneName(state.dataset, end.zone)}`);
  state.minutes += 0.25;
  const questXp = Math.round(quest.xp * questXpFactor(state.level, quest.level));
  addStep(state, {
    kind: "turnin",
    title: `Turn in: ${quest.name}`,
    detail: quest.end?.name ? `To ${quest.end.name}` : `Reward: ${questXp.toLocaleString()} XP`,
    zone: endZone,
    x: end?.x ?? 50,
    y: end?.y ?? 50,
    questId: quest.id,
    questName: quest.name,
    ...npcFields(quest.end),
    xp: questXp || undefined,
    optional: isProfessionQuest(quest),
  });
  addXp(state, questXp, "quests");
  addReputation(state, quest);
  state.done.add(quest.id);
  state.inLog.delete(quest.id);
  state.ready.delete(quest.id);
}

interface DungeonStop {
  quest: Quest;
  location: Location;
  inside: boolean;
}

/** A giver or turn-in inside the instance cannot be walked to on the open-world map. */
function canPlanDungeonQuest(state: PlannerState, quest: Quest, forReputation = false): boolean {
  if (state.done.has(quest.id) || !reputationQuestAllowed(state, quest)) return false;
  if (state.prefs.excludedZones.includes(quest.zone) || (isClassQuest(quest) && !state.prefs.includeClassQuests)) return false;
  if (!hasRace(quest, state.character.race) || !hasClass(quest, state.character.class)) return false;
  // No-objective breadcrumbs outside the dungeon have their own quest actions.
  // A loot-start quest still requires the instance to obtain its starter.
  if (!quest.objectives.length && !quest.sourceItem) return false;
  if (forReputation) {
    const end = questEndLocation(quest, state.position);
    const start = state.inLog.has(quest.id) ? null : questStartLocation(quest, state.position);
    if (!end || state.prefs.excludedZones.includes(end.zone) || (start && state.prefs.excludedZones.includes(start.zone))) return false;
  }
  if (state.ready.has(quest.id)) return true;
  if (!state.inLog.has(quest.id) && !questStartLocation(quest, state.position)) return false;
  return quest.minLevel <= state.level && (quest.maxLevel == null || state.level <= quest.maxLevel) &&
    (forReputation || quest.level >= state.level - 9) &&
    quest.preAll.every(id => state.done.has(id)) && (!quest.preAny.length || quest.preAny.some(id => state.done.has(id))) &&
    !conflictsWithLog(state, quest) && (!isProfessionQuest(quest) || state.prefs.professions.includes(quest.requiredSkill ?? -1));
}

function replayDungeonRewards(state: PlannerState, dungeon: Dungeon, candidates: Quest[], exactStops: boolean): PlannerState | null {
  let remaining = candidates;
  while (remaining.length) {
    let prepared = state;
    const staged: Quest[] = [];
    for (const quest of remaining) {
      const trial = withReputationPrerequisites(prepared, quest, route => canPlanDungeonQuest(route, quest, true));
      if (trial) {
        prepared = trial;
        staged.push(quest);
      }
    }
    const available = eligibleDungeonDeliveries(prepared, dungeon, remaining.filter(q => canPlanDungeonQuest(prepared, q, true)));
    if (!available.length) return null;
    const trial = forkPlannerState(prepared);
    runDungeon(trial, dungeon, available, exactStops);
    // If the chosen quest expired, try its unchosen exclusive alternative before
    // dropping any prerequisites. Each retry removes at least one candidate.
    const rejected = available.filter(q => !completedDungeonQuest(trial, q));
    if (!rejected.length) rejected.push(...staged.filter(q => !trial.done.has(q.id)));
    if (rejected.length) {
      remaining = remaining.filter(q => !rejected.includes(q));
      continue;
    }
    if (state.postQuestDeficits) {
      const early = forkPlannerState(prepared);
      if (preserveExpiringReputation(early, trial.reputation, state.postQuestDeficits)) {
        const replay = eligibleDungeonDeliveries(early, dungeon, available.filter(q => canPlanDungeonQuest(early, q, true)));
        if (replay.length === available.length) {
          runDungeon(early, dungeon, replay, exactStops);
          if (available.every(q => completedDungeonQuest(early, q)) &&
            [...state.repTargets].every(([id, goal]) => Math.min(standingPoints(goal), early.reputation.get(id) ?? 0) >=
              Math.min(standingPoints(goal), trial.reputation.get(id) ?? 0))) return early;
        }
      }
    }
    return trial;
  }
  return null;
}

function completedDungeonQuest(state: PlannerState, quest: Quest): boolean {
  if (!state.done.has(quest.id)) return false;
  if (!quest.timeLimit) return true;
  const accepted = state.steps.find(s => s.kind === "accept" && s.questId === quest.id)?.time ?? 0;
  const returned = state.steps.find(s => s.kind === "turnin" && s.questId === quest.id)?.time;
  return returned != null && returned - accepted <= quest.timeLimit / 60;
}

function addReputationDungeon(state: PlannerState, faction: number, exactStops: boolean): boolean {
  let winner: PlannerState | undefined;
  let bestRate = 0;
  for (const dungeon of state.index.dungeons) {
    const entrance = dungeon.entrance;
    if (state.dungeonRunsDone.has(dungeon.id) || state.level < dungeon.levelMin - 1 ||
      !entrance.zone || entrance.x == null || entrance.y == null || state.prefs.excludedZones.includes(entrance.zone)) continue;
    // A post-level run exists for selected standings. Include other useful
    // rewards from the same visit, including item-start quests inside.
    const quests = dungeon.quests.map(id => state.dataset.questById.get(id)).filter((q): q is Quest => {
      if (!q || state.done.has(q.id) || (!q.objectives.length && !q.sourceItem)) return false;
      const rewards = state.repSources.get(q.id)?.rewards ?? q.reputationRewards;
      return rewards.some(r => r.amount > 0 && state.repTargets.has(r.faction) &&
        (state.reputation.get(r.faction) ?? 0) < standingPoints(state.repTargets.get(r.faction)!)) &&
        !rewards.some(r => r.amount < 0 && state.repTargets.has(r.faction) &&
          (state.reputation.get(r.faction) ?? 0) + r.amount < standingPoints(state.repTargets.get(r.faction)!));
    });
    if (!quests.some(q => factionGain(state.repSources.get(q.id)?.rewards ?? q.reputationRewards, faction) > 0)) continue;
    const trial = replayDungeonRewards(state, dungeon, quests, exactStops);
    if (!trial) continue;
    if ((trial.reputation.get(faction) ?? 0) <= (state.reputation.get(faction) ?? 0)) continue;
    let gain = 0;
    for (const [id, goal] of state.repTargets) {
      const target = standingPoints(goal);
      const progress = Math.min(target, trial.reputation.get(id) ?? 0) - Math.min(target, state.reputation.get(id) ?? 0);
      if (progress < 0) { gain = 0; break; }
      gain += progress;
    }
    const rate = gain / Math.max(1, trial.minutes - state.minutes);
    if (rate > bestRate) { bestRate = rate; winner = trial; }
  }
  if (!winner) return false;
  Object.assign(state, winner);
  return true;
}

function isInsideDungeon(dungeon: Dungeon, location: Location | null, ref: EntityRef | null): boolean {
  if (ref?.area != null && dungeon.areas.includes(ref.area)) return true;
  return location?.area != null && dungeon.areas.includes(location.area);
}

function dungeonAcceptStops(state: PlannerState, dungeon: Dungeon, quests: Quest[]): DungeonStop[] {
  const stops: DungeonStop[] = [];
  for (const quest of quests) {
    if (state.inLog.has(quest.id) || state.ready.has(quest.id)) continue;
    const start = questStartLocation(quest, state.position);
    if (!start) continue;
    stops.push({ quest, location: start, inside: isInsideDungeon(dungeon, start, quest.start) });
  }
  return stops;
}

function dungeonTurnInStops(state: PlannerState, dungeon: Dungeon, quests: Quest[]): DungeonStop[] {
  const stops: DungeonStop[] = [];
  for (const quest of quests) {
    const end = questEndLocation(quest, state.position);
    if (!end) continue;
    stops.push({ quest, location: end, inside: isInsideDungeon(dungeon, end, quest.end) });
  }
  return stops;
}

function hasDungeonDeliveryConditions(state: PlannerState, quests: Quest[]): boolean {
  return quests.some(q => q.minRepGate || q.maxRepGate || q.repObjectives?.length || state.repSources.has(q.id) ||
    state.index.exclusiveWith.has(q.id));
}

/** Quote XP and accept quests only for deliveries legal in the order the run will turn them in. */
function eligibleDungeonDeliveries(state: PlannerState, dungeon: Dungeon, quests: Quest[]): Quest[] {
  if (!hasDungeonDeliveryConditions(state, quests)) return quests;
  const preview: PlannerState = {
    ...state, reputation: new Map(state.reputation), repTurnIns: new Map(state.repTurnIns), done: new Set(state.done),
  };
  const stops = dungeonTurnInStops(state, dungeon, quests);
  const inside = stops.filter(s => s.inside);
  const from = inside.length || quests.some(q => !state.ready.has(q.id)) ? dungeon.entrance : state.position;
  const outside = nearestStops(state, stops.filter(s => !s.inside), from);
  const eligible: Quest[] = [];
  for (const { quest } of [...inside, ...outside]) {
    if (!reputationQuestAllowed(preview, quest)) continue;
    const exclusive = state.index.exclusiveWith.get(quest.id);
    if (exclusive && [...exclusive].some(id => preview.done.has(id) || state.inLog.has(id))) continue;
    eligible.push(quest);
    addReputation(preview, quest);
    preview.done.add(quest.id);
  }
  return eligible;
}

/** Visit the closest giver or turn-in next, so a dungeon card does not zig-zag. */
function nearestStops(state: PlannerState, stops: DungeonStop[], from: Point): DungeonStop[] {
  const remaining = [...stops];
  const ordered: DungeonStop[] = [];
  let cursor: Point = from;
  while (remaining.length) {
    let bestIndex = 0;
    let bestMinutes = Infinity;
    for (let index = 0; index < remaining.length; index += 1) {
      const minutes = travelEstimate(state.dataset, cursor, remaining[index].location).minutes;
      if (minutes < bestMinutes) {
        bestMinutes = minutes;
        bestIndex = index;
      }
    }
    const [stop] = remaining.splice(bestIndex, 1);
    ordered.push(stop);
    cursor = stop.location;
  }
  return ordered;
}

/** Solve only the chosen dungeon's small, independent tours. Use the emitted
 * movement costs, including directed transit, and a fixed destination. */
function shortestDungeonStops(state: PlannerState, original: DungeonStop[], destination: Location): DungeonStop[] {
  if (original.length < 2) return original;
  const groups: DungeonStop[][] = [];
  const byPosition = new Map<string, number>();
  const originalOrder: number[] = [];
  for (const stop of original) {
    const { zone, x, y } = stop.location;
    const key = `${zone}/${x}/${y}`;
    let index = byPosition.get(key);
    if (index === undefined) {
      index = groups.length;
      if (index === 10) return original;
      byPosition.set(key, index);
      groups.push([]);
    }
    groups[index].push(stop);
    originalOrder.push(index);
  }
  const count = groups.length;
  if (count < 2) return original;
  // The extra row starts at the player. The extra column ends at the
  // entrance or at the original final collector, preserving the next trip.
  const points = groups.map(group => group[0].location);
  const preview = { ...state, steps: [] as GuideStep[] };
  const costs = [...points, state.position].map(from => [...points, destination].map(to => {
    preview.position = from;
    preview.minutes = 0;
    preview.steps.length = 0;
    preview.pendingWalkMinutes = 0;
    moveTo(preview, to);
    return preview.minutes;
  }));
  const width = count + 1;
  const all = (1 << count) - 1;
  const minutes = new Float64Array((all + 1) * width);
  const next = new Uint8Array(minutes.length);
  for (let from = 0; from <= count; from++) minutes[from] = costs[from][count];
  for (let mask = 1; mask <= all; mask++) {
    for (let from = 0; from <= count; from++) {
      if (mask & (1 << from)) continue;
      const entry = mask * width + from;
      minutes[entry] = Infinity;
      for (let to = 0; to < count; to++) {
        const bit = 1 << to;
        if (!(mask & bit)) continue;
        const duration = costs[from][to] + minutes[(mask ^ bit) * width + to];
        if (duration < minutes[entry]) { minutes[entry] = duration; next[entry] = to; }
      }
    }
  }
  const incumbent = originalOrder.reduce((sum, to, i) => sum + costs[originalOrder[i - 1] ?? count][to],
    costs[originalOrder[originalOrder.length - 1]][count]);
  if (minutes[all * width + count] >= incumbent - 0.01) return original;
  const ordered: DungeonStop[] = [];
  let mask = all;
  let from = count;
  while (mask) {
    from = next[mask * width + from];
    ordered.push(...groups[from]);
    mask ^= 1 << from;
  }
  return ordered;
}

/** The full loop: givers, entrance, run, turn-ins. Used to score the dungeon honestly. */
function estimateDungeonRoute(
  state: PlannerState,
  dungeon: Dungeon,
  quests: Quest[],
): { minutes: number; start: Location | null; end: Location | null } {
  const entrance: Location | null =
    dungeon.entrance.zone && dungeon.entrance.x != null && dungeon.entrance.y != null
      ? { zone: dungeon.entrance.zone, x: dungeon.entrance.x, y: dungeon.entrance.y }
      : null;
  let cursor: Point = state.position;
  let minutes = 0;
  let start: Location | null = null;
  let end: Location | null = null;

  const accepts = dungeonAcceptStops(state, dungeon, quests);
  for (const stop of nearestStops(state, accepts.filter((item) => !item.inside), cursor)) {
    minutes += travelEstimate(state.dataset, cursor, stop.location).minutes + 0.2;
    cursor = stop.location;
    if (!start) start = stop.location;
  }
  minutes += accepts.filter((item) => item.inside).length * 0.2;

  const runQuests = quests.filter((quest) => !state.ready.has(quest.id));
  const turnIns = dungeonTurnInStops(state, dungeon, quests);
  const needsInstance = runQuests.length > 0 || turnIns.some((item) => item.inside);
  if (entrance && needsInstance) {
    minutes += travelEstimate(state.dataset, cursor, entrance).minutes;
    cursor = entrance;
    if (!start) start = entrance;
    end = entrance;
  }

  if (runQuests.length) minutes += 24 + runQuests.length * 4;

  const outside = turnIns.filter(item => !item.inside);
  const orderedOutside = hasDungeonDeliveryConditions(state, quests) ? outside : nearestStops(state, outside, cursor);
  for (const stop of orderedOutside) {
    minutes += travelEstimate(state.dataset, cursor, stop.location).minutes + 0.25;
    cursor = stop.location;
    end = stop.location;
  }
  minutes += turnIns.filter((item) => item.inside).length * 0.25;

  return { minutes, start, end };
}

/** Accept a dungeon quest or breadcrumb now and carry it until it is useful. */
function addPickup(state: PlannerState, quest: Quest, dungeon: Dungeon): void {
  const start = questStartLocation(quest, state.position);
  if (!start) return;
  moveTo(state, start, `Travel to ${zoneName(state.dataset, start.zone)}`);
  state.minutes += 0.2;
  addStep(state, {
    kind: "accept",
    title: `Accept: ${quest.name}`,
    detail: quest.start?.name
      ? `For ${dungeon.name} · from ${quest.start.name}${quest.start.type === "item" ? " (quest starter item)" : ""}`
      : `For ${dungeon.name}`,
    zone: safeZone(state.dataset, start.zone, quest.zone),
    x: start.x ?? 50,
    y: start.y ?? 50,
    questId: quest.id,
    questName: quest.name,
    ...npcFields(quest.start),
  });
  state.inLog.add(quest.id);
  // A breadcrumb has no objectives: it is ready to turn in as soon as accepted.
  if (quest.objectives.length === 0) state.pendingTurnIns.add(quest.id);
}

/** Turn in a completed quest, adding its XP only when a run has not counted it. */
function addTurnIn(state: PlannerState, quest: Quest): void {
  if (!reputationQuestAllowed(state, quest)) return;
  const end = questEndLocation(quest, state.position);
  if (!end) return;
  const dungeon = state.index.dungeonFor(quest);
  const inside = dungeon != null && isInsideDungeon(dungeon, end, quest.end);
  const location: Location =
    inside && dungeon
      ? {
          zone: dungeon.entrance.zone ?? end.zone,
          x: dungeon.entrance.x ?? end.x,
          y: dungeon.entrance.y ?? end.y,
        }
      : end;
  moveTo(state, location, `Travel to ${zoneName(state.dataset, location.zone)}`);
  state.minutes += 0.25;
  const questXp = Math.round(quest.xp * questXpFactor(state.level, quest.level));
  const alreadyCounted = state.xpCounted.has(quest.id);
  addStep(state, {
    kind: "turnin",
    title: `Turn in: ${quest.name}`,
    detail: quest.end?.name
      ? `${inside && dungeon ? `Inside ${dungeon.name} · ` : ""}To ${quest.end.name}`
      : `Reward: ${questXp.toLocaleString()} XP`,
    zone: safeZone(state.dataset, location.zone, quest.zone),
    x: location.x ?? 50,
    y: location.y ?? 50,
    questId: quest.id,
    questName: quest.name,
    ...npcFields(quest.end),
    xp: alreadyCounted ? undefined : questXp || undefined,
  });
  if (!alreadyCounted) addXp(state, questXp, "quests");
  state.done.add(quest.id);
  state.pendingTurnIns.delete(quest.id);
  state.ready.delete(quest.id);
  state.inLog.delete(quest.id);
  state.questCount += 1;
  addReputation(state, quest);
  if (isClassQuest(quest)) state.classQuests += 1;
}

/** Turn in anything still carried at the end of the route. */
function flushPendingTurnIns(state: PlannerState, deficits?: ReadonlyMap<number, number>): void {
  if (!state.pendingTurnIns.size) return;
  const remaining = [...state.pendingTurnIns]
    .map((id) => state.dataset.questById.get(id))
    .filter((quest): quest is Quest => Boolean(quest));
  while (remaining.length) {
    let bestIndex = 0;
    let bestMinutes = Infinity;
    for (let index = 0; index < remaining.length; index += 1) {
      const end = questEndLocation(remaining[index], state.position);
      if (!end) continue;
      const minutes = travelEstimate(state.dataset, state.position, end).minutes;
      if (minutes < bestMinutes) {
        bestMinutes = minutes;
        bestIndex = index;
      }
    }
    const [quest] = remaining.splice(bestIndex, 1);
    if (!reputationQuestAllowed(state, quest)) continue;
    if (deficits) {
      const forecast = forkPlannerState(state);
      addTurnIn(forecast, quest);
      const trial = forkPlannerState(state);
      if (preserveExpiringReputation(trial, forecast.reputation, deficits, forecast.level) && reputationQuestAllowed(trial, quest)) {
        Object.assign(state, trial);
      }
    }
    addTurnIn(state, quest);
  }
}

function runDungeon(state: PlannerState, dungeon: Dungeon, quests: Quest[], exactStops: boolean): void {
  const entrance: Location | null =
    dungeon.entrance.zone && dungeon.entrance.x != null && dungeon.entrance.y != null
      ? { zone: dungeon.entrance.zone, x: dungeon.entrance.x, y: dungeon.entrance.y }
      : null;
  const runQuests = quests.filter((quest) => !state.ready.has(quest.id));

  const questIds = new Set(quests.map(q => q.id));
  // Multiple possible collectors can resolve to a different spawn when the cursor moves.
  const independent = exactStops && !hasDungeonDeliveryConditions(state, quests) && !quests.some(q =>
    q.timeLimit || (q.end?.locations?.length ?? 0) > 1 || q.reputationRewards.some(r => r.amount < 0)
    || [...q.preAll, ...q.preAny, ...q.inGroup, ...q.exclusive, ...q.breadcrumb].some(id => id !== q.id && questIds.has(id)));
  const accepts = dungeonAcceptStops(state, dungeon, quests);
  const outsideAccepts = nearestStops(state, accepts.filter(item => !item.inside), state.position);
  const pickups = independent && entrance && runQuests.length ? shortestDungeonStops(state, outsideAccepts, entrance) : outsideAccepts;
  for (const stop of pickups) {
    moveTo(state, stop.location, `Travel to ${zoneName(state.dataset, stop.location.zone)}`);
    state.minutes += 0.2;
    addStep(state, {
      kind: "accept",
      title: `${stop.quest.sourceItem ? "Loot" : "Accept"}: ${stop.quest.name}`,
      detail: stop.quest.sourceItem
        ? `For ${dungeon.name} · from ${stop.quest.start?.name ?? "the instance"}, then use it to accept the quest`
        : stop.quest.start?.name
          ? `For ${dungeon.name} · from ${stop.quest.start.name}${stop.quest.start.type === "item" ? " (quest starter item)" : ""}`
          : `For ${dungeon.name}`,
      zone: safeZone(state.dataset, stop.location.zone, stop.quest.zone),
      x: stop.location.x ?? 50,
      y: stop.location.y ?? 50,
      questId: stop.quest.id,
      questName: stop.quest.name,
      sourceItem: stop.quest.sourceItem ?? undefined,
      ...npcFields(stop.quest.start),
    });
    state.inLog.add(stop.quest.id);
  }
  const insideAccepts = accepts.filter((item) => item.inside);

  const turnIns = dungeonTurnInStops(state, dungeon, quests);
  const insideTurnIns = turnIns.filter((item) => item.inside);
  const needsInstance = runQuests.length > 0 || insideTurnIns.length > 0;
  if (entrance && needsInstance) moveTo(state, entrance, `Travel to ${dungeon.name}`);

  for (const stop of insideAccepts) {
    state.minutes += 0.2;
    addStep(state, {
      kind: "accept",
      title: `${stop.quest.sourceItem ? "Loot" : "Accept"}: ${stop.quest.name}`,
      detail: `Inside ${dungeon.name}${stop.quest.start?.name ? ` · from ${stop.quest.start.name}` : ""}${stop.quest.sourceItem ? ", then use the quest starter to accept the quest" : ""}`,
      zone: entrance?.zone ?? dungeon.entrance.zone ?? 0,
      x: entrance?.x ?? 50,
      y: entrance?.y ?? 50,
      questId: stop.quest.id,
      questName: stop.quest.name,
      sourceItem: stop.quest.sourceItem ?? undefined,
      ...npcFields(stop.quest.start),
    });
    state.inLog.add(stop.quest.id);
  }

  if (runQuests.length) {
    state.minutes += 24 + runQuests.length * 4;
    const questRewards = runQuests.map((quest) => ({
      id: quest.id,
      name: quest.name,
      xp: Math.round(quest.xp * questXpFactor(state.level, quest.level)),
      money: quest.rewardMoney ?? 0,
    }));
    const xp = Math.round(questRewards.reduce((sum, reward) => sum + reward.xp, 0) * 1.12);
    const insideNames = insideAccepts.map((stop) => stop.quest.name);
    addStep(state, {
      kind: "dungeon",
      dungeonId: dungeon.id,
      title: `Run ${dungeon.name}`,
      detail: `${runQuests.length} quest${runQuests.length === 1 ? "" : "s"}: ${runQuests.map((quest) => quest.name).join(", ")}${insideNames.length ? ` · pick up inside: ${insideNames.join(", ")}` : ""}`,
      zone: entrance?.zone ?? dungeon.entrance.zone ?? 0,
      x: entrance?.x ?? 50,
      y: entrance?.y ?? 50,
      xp: xp || undefined,
      questRewards,
    });
    addXp(state, xp, "dungeons");
    state.dungeonRuns += 1;
  }

  // XP is already on the run card. Each actual turn-in records completion and reputation.
  for (const quest of runQuests) {
    state.xpCounted.add(quest.id);
  }

  // Turn in every completed quest now, nearest first, so nothing waits for a
  // later region visit.
  if (hasDungeonDeliveryConditions(state, quests)) {
    for (const quest of quests) addTurnIn(state, quest);
  } else {
    for (const stop of insideTurnIns) addTurnIn(state, stop.quest);
    const outside = nearestStops(state, turnIns.filter(item => !item.inside), state.position);
    const last = outside.at(-1);
    // Ready quests can grant XP at individual turn-ins. Preserve that progression.
    const deliveries = independent && last && outside.length >= 3 && outside.every(stop => state.xpCounted.has(stop.quest.id))
      ? [...shortestDungeonStops(state, outside.slice(0, -1), last.location), last] : outside;
    for (const stop of deliveries) addTurnIn(state, stop.quest);
  }
  state.dungeonRunsDone.add(dungeon.id);
}

function summarize(state: PlannerState): GuideSummary {
  const zoneMap = new Map<number, ZoneSummary>();
  const first = state.levelCurve[0];
  const levelCurve = [{ level: first.level, minutes: 0, xp: first.xp }];
  let milestone = 1;
  let level = first.level;
  for (let i = 0; i < state.steps.length; i++) {
    let step = state.steps[i];
    if (step.level !== level) state.steps[i] = step = { ...step, level };
    while (state.levelCurve[milestone]?.stepId === step.id) {
      const point = state.levelCurve[milestone++];
      level = point.level;
      levelCurve.push({ level, minutes: step.time!, xp: point.xp });
    }
    if (!step.zone) continue;
    let entry = zoneMap.get(step.zone);
    if (!entry) {
      const zone = state.dataset.zoneById.get(step.zone);
      entry = {
        id: step.zone,
        name: zone?.name ?? step.zoneName,
        levelMin: step.level ?? state.level,
        levelMax: step.level ?? state.level,
        steps: 0,
        xp: 0,
        firstStep: step.id,
      };
      zoneMap.set(step.zone, entry);
    }
    entry.steps += 1;
    entry.xp += step.xp ?? 0;
    entry.levelMin = Math.min(entry.levelMin, step.level ?? entry.levelMin);
    entry.levelMax = Math.max(entry.levelMax, step.level ?? entry.levelMax);
  }
  return {
    startLevel: state.character.level,
    targetLevel: state.prefs.targetLevel,
    reachedLevel: state.level,
    totalXp: state.xpTotal,
    questCount: state.questCount,
    stepCount: state.steps.length,
    estimatedMinutes: state.minutes,
    zones: [...zoneMap.values()],
    xpBreakdown: { ...state.breakdown },
    levelCurve,
    dungeons: state.dungeonRuns,
    professions: state.prefs.professions,
    classQuests: state.classQuests,
    reputations: (state.prefs.reputationGoals ?? []).map((goal) => {
      const earned = state.reputation.get(goal.factionId) ?? 0;
      const targetPoints = standingPoints(goal.target);
      return {
        factionId: goal.factionId,
        name: state.dataset.factionById.get(goal.factionId)?.name ?? `Faction ${goal.factionId}`,
        earned,
        target: goal.target,
        targetPoints,
        standing: standingFor(earned),
        reached: earned >= targetPoints,
      };
    }),
  };
}

function defaultName(dataset: Dataset, character: CharacterProfile, target: number): string {
  const race = raceInfo(dataset, character.race)?.name ?? "Character";
  const cls = classInfo(dataset, character.class)?.name ?? "";
  return `${race} ${cls} ${character.level}-${target}`.replace(/\s+/g, " ").trim();
}

function cloneCharacter(character: CharacterProfile): CharacterProfile {
  return {
    ...character,
    questsDone: [...(character.questsDone ?? [])],
    questLog: (character.questLog ?? []).map((q) => ({ ...q, objectives: q.objectives?.map((o) => ({ ...o })) })),
    professions: (character.professions ?? []).map((p) => ({ ...p })),
  };
}

function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `guide-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A small helper for the UI: the level band a quest belongs to. */
export function questBand(quest: Quest): string {
  if (quest.level < 10) return "1-9";
  if (quest.level < 20) return "10-19";
  if (quest.level < 30) return "20-29";
  if (quest.level < 40) return "30-39";
  if (quest.level < 50) return "40-49";
  return "50-60";
}

/** A stable, readable label for a profession list. */
export function professionLabel(dataset: Dataset, ids: number[]): string {
  if (!ids.length) return "No professions";
  return ids.map((id) => professionName(dataset, id)).join(", ");
}

/** Exported for the guide viewer's map: the location of a quest giver. */
export function questGiverPoint(quest: Quest): Location | null {
  return bestLocation(quest.start, { zone: quest.zone });
}
