import { characterDepartureSpell, characterMountBonus } from "./data";
import { betterRoute, createRoutePlanner, optimizeRoute, RouteSearch, scoreRoute, type OptimizeOptions, type RouteScore } from "./planner";
import { routeTimerExpired } from "./questTimers";
import type { Dataset, Guide, PlanProgress, PlanRequest } from "./types";

export interface ParallelOptions extends OptimizeOptions {
  /** Number of workers to run. Defaults to one less than the CPU count, clamped to 2–8. */
  workers?: number;
  onWorkers?: (count: number) => void;
  onRuns?: (runs: number) => void;
}

export interface ParallelResult {
  guide: Guide;
  score: RouteScore;
  runs: number;
}

export function suggestedWorkers(): number {
  const cores =
    typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
  return Math.max(2, Math.min(8, cores - 1));
}

type WorkerMessage =
  | { type: "ready" }
  | { type: "progress"; progress: PlanProgress }
  | { type: "initial"; guide: Guide; score: RouteScore }
  | { type: "candidate"; score: RouteScore; timedStartBy?: number }
  | { type: "stats"; runs: number }
  | { type: "error"; message: string };

function newPlannerWorker() {
  return new Worker(new URL("./planner.worker.ts", import.meta.url), { type: "module" });
}

/** Time out startup only. An acknowledged CPU-bound calculation can legitimately
 * take longer than the entire variation-search budget. */
const WORKER_START_TIMEOUT = 12_000;

function firstWorkerRoute(request: PlanRequest, options: ParallelOptions, coverage: { dataRoot?: string; terrainAvailable: boolean; groundMountBonus: number; departureSpellId: number }) {
  return new Promise<{ worker: Worker; guide: Guide; score: RouteScore }>((resolve, reject) => {
    const worker = newPlannerWorker();
    const startup = setTimeout(() => fail(new Error("The route worker did not start")), WORKER_START_TIMEOUT);
    const abort = () => fail(new DOMException("Guide generation cancelled", "AbortError"));
    const release = () => {
      clearTimeout(startup);
      options.signal?.removeEventListener("abort", abort);
      worker.onerror = null;
      worker.onmessage = null;
    };
    function fail(error: unknown) {
      release();
      worker.terminate();
      reject(error);
    }
    worker.onerror = event => fail(new Error(event.message));
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      clearTimeout(startup);
      if (message.type === "progress") options.onProgress?.(message.progress);
      if (message.type === "error") fail(new Error(message.message));
      if (message.type === "initial") {
        release();
        resolve({ worker, guide: message.guide, score: message.score });
      }
    };
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) { abort(); return; }
    try {
      worker.postMessage({ type: "start", initial: true, request, seed: options.startSeed ?? 1, lane: 0, ...coverage });
      options.onWorkers?.(1);
    } catch (error) {
      fail(error);
    }
  });
}

/**
 * One worker computes the greedy guide and keeps its terrain cache and search
 * trace. Once that guide is available, the remaining lanes explore alternatives.
 */
export async function optimizeRouteParallel(
  dataset: Dataset,
  request: PlanRequest,
  options: ParallelOptions = {},
): Promise<ParallelResult> {
  if (options.signal?.aborted) throw new DOMException("Guide generation cancelled", "AbortError");
  if (typeof Worker === "undefined") {
    options.onWorkers?.(1);
    return optimizeRoute(dataset, request, options);
  }
  const dataRoot = typeof document === "undefined" ? undefined
    : new URL(`${import.meta.env.BASE_URL}data/forever`, document.baseURI).href;
  const coverage = { dataRoot, terrainAvailable: Boolean(dataset.terrain), groundMountBonus: characterMountBonus(dataset, request.character),
    departureSpellId: characterDepartureSpell(dataset, request.character)?.spellId ?? 0 };
  let initial: Awaited<ReturnType<typeof firstWorkerRoute>>;
  try {
    initial = await firstWorkerRoute(request, options, coverage);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    console.warn("Could not compute the first route in a worker; using the local planner.", error);
    options.onWorkers?.(1);
    return optimizeRoute(dataset, request, options);
  }
  const mandatoryDungeons = request.preferences.mandatoryDungeons ?? [];
  let best = initial.guide;
  let bestScore = initial.score;
  if (routeTimerExpired(best)) {
    initial.worker.terminate();
    options.onWorkers?.(1);
    return optimizeRoute(dataset, request, options);
  }
  let runs = 1;
  const limit = options.maxRuns ?? Infinity;
  options.onRoute?.(best, bestScore, runs);
  options.onRuns?.(runs);
  if (options.signal?.aborted || runs >= limit) {
    initial.worker.terminate();
    if (routeTimerExpired(best)) return optimizeRoute(dataset, request, { ...options, maxRuns: 1 });
    return { guide: best, score: bestScore, runs };
  }

  const count = Math.max(1, Math.min(12, Math.round(options.workers ?? suggestedWorkers())));
  const workers = new Set<Worker>();
  const fallbackStop = new AbortController();
  let timer: ReturnType<typeof setInterval> | undefined;
  const starting = new Map<Worker, ReturnType<typeof setTimeout>>();
  let finished = false;
  let paused = false;
  let pausedAt = 0;
  let pausedFor = 0;

  const result = await new Promise<ParallelResult>((resolve) => {
    const deadline = Date.now() + (options.timeBudgetMs ?? 120_000);
    const effectiveDeadline = () => deadline + pausedFor + (paused ? Date.now() - pausedAt : 0);
    const reportConcurrency = () => options.onWorkers?.(workers.size);

    const pause = () => {
      if (finished || paused) return;
      paused = true;
      pausedAt = Date.now();
      for (const worker of workers) worker.postMessage({ type: "pause" });
    };
    const resume = () => {
      if (finished || !paused) return;
      pausedFor += Date.now() - pausedAt;
      paused = false;
      for (const worker of workers) worker.postMessage({ type: "resume" });
    };

    const finish = () => {
      if (finished) return;
      finished = true;
      fallbackStop.abort();
      if (timer) clearInterval(timer);
      for (const timeout of starting.values()) clearTimeout(timeout);
      options.signal?.removeEventListener("abort", finish);
      for (const worker of workers) worker.terminate();
      resolve({ guide: best, score: bestScore, runs });
    };

    // Allocate main-thread planning state only after every worker has failed.
    const continueLocally = async () => {
      options.onWorkers?.(1);
      try {
        const generate = createRoutePlanner(dataset, request);
        const fallbackSearch = new RouteSearch((options.startSeed ?? 1) + 9973);
        while (!finished && Date.now() < effectiveDeadline() && !options.signal?.aborted) {
          while (paused && !finished) await new Promise((done) => setTimeout(done, 100));
          if (finished || options.signal?.aborted) break;
          const guide = await generate({ ...fallbackSearch.next(), signal: fallbackStop.signal });
          if (finished) break;
          runs += 1;
          const score = scoreRoute(guide, mandatoryDungeons);
          fallbackSearch.observe(score, guide.timedStartBy);
          if (!routeTimerExpired(guide) && (routeTimerExpired(best) || betterRoute(score, bestScore))) {
            best = guide;
            bestScore = score;
            options.onRoute?.(best, bestScore, runs);
          }
          options.onRuns?.(runs);
          if (runs >= limit) break;
          await new Promise((done) => setTimeout(done, 0));
        }
      } catch (error) {
        if (!fallbackStop.signal.aborted) console.warn("Local search stopped:", error);
      } finally {
        finish();
      }
    };

    timer = setInterval(() => {
      if (finished || paused) return;
      if (Date.now() >= effectiveDeadline() || options.signal?.aborted) finish();
    }, 200);
    options.signal?.addEventListener("abort", finish, { once: true });
    for (let index = 0; index < count; index += 1) {
      let worker: Worker;
      try {
        worker = index === 0 ? initial.worker : newPlannerWorker();
      } catch (error) {
        console.warn("Could not start a route worker", error);
        continue;
      }
      workers.add(worker);
      let workerRuns = 0;
      let candidate: Extract<WorkerMessage, { type: "candidate" }> | undefined;
      const workerFailed = (reason: unknown) => {
        if (finished || !workers.delete(worker)) return;
        clearTimeout(starting.get(worker));
        starting.delete(worker);
        console.warn("Route worker failed:", reason);
        worker.terminate();
        if (!workers.size) void continueLocally();
        else reportConcurrency();
      };
      worker.onmessage = (event: MessageEvent) => {
        if (finished || !workers.has(worker)) return;
        clearTimeout(starting.get(worker));
        starting.delete(worker);
        // A worker posts its score and guide in FIFO order. Reading event.data
        // materializes the guide on the UI thread, so compare before touching it.
        if (candidate) {
          const header = candidate;
          candidate = undefined;
          if (!routeTimerExpired(header) && (routeTimerExpired(best) || betterRoute(header.score, bestScore))) {
            const guide = event.data as Guide | null;
            if (guide && !routeTimerExpired(guide)) {
              best = guide;
              bestScore = header.score;
              options.onRoute?.(best, bestScore, runs);
            }
          }
          return;
        }
        const message = event.data as WorkerMessage;
        if (message.type === "candidate") {
          candidate = message;
        } else if (message.type === "stats" && typeof message.runs === "number" && message.runs > workerRuns) {
          runs += message.runs - workerRuns;
          workerRuns = message.runs;
          options.onRuns?.(runs);
          if (runs >= limit) finish();
        } else if (message.type === "error") {
          workerFailed(message.message);
        }
      };
      worker.onerror = (event) => workerFailed(event.message);
      if (index === 0) continue;
      try {
        starting.set(worker, setTimeout(() => workerFailed("Worker did not start"), WORKER_START_TIMEOUT));
        worker.postMessage({ type: "start", request, seed: (options.startSeed ?? 1) + index * 7919, lane: workers.size - 1,
          ...coverage });
      } catch (error) {
        workerFailed(error);
      }
    }

    options.onControl?.({ pause, resume });
    if (workers.size > 1) reportConcurrency();
  });
  if (!routeTimerExpired(result.guide)) return result;
  const guide = await createRoutePlanner(dataset, request)({ signal: options.signal });
  const score = scoreRoute(guide, mandatoryDungeons);
  options.onRoute?.(guide, score, result.runs + 1);
  options.onRuns?.(result.runs + 1);
  return { guide, score, runs: result.runs + 1 };
}
