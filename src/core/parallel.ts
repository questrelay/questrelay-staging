import { betterRoute, createRoutePlanner, optimizeRoute, RouteSearch, scoreRoute, type OptimizeOptions, type RouteScore } from "./planner";
import type { Dataset, Guide, PlanRequest } from "./types";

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

interface WorkerMessage {
  type: string;
  guide?: Guide;
  score?: RouteScore;
  runs?: number;
  message?: string;
}

/**
 * Report the greedy route from the main thread first. Each worker explores its
 * own alternatives and sends improvements and faction trade-offs for comparison.
 */
export async function optimizeRouteParallel(
  dataset: Dataset,
  request: PlanRequest,
  options: ParallelOptions = {},
): Promise<ParallelResult> {
  if (typeof Worker === "undefined") {
    options.onWorkers?.(1);
    return optimizeRoute(dataset, request, options);
  }
  const generate = createRoutePlanner(dataset, request);
  const fallbackSearch = new RouteSearch((options.startSeed ?? 1) + 9973);
  const base = await generate({ ...fallbackSearch.initial(), onProgress: options.onProgress, signal: options.signal });
  const mandatoryDungeons = request.preferences.mandatoryDungeons ?? [];
  let best = base;
  let bestScore = scoreRoute(base, mandatoryDungeons);
  fallbackSearch.observe(bestScore);
  let runs = 1;
  options.onRoute?.(base, bestScore, runs);
  options.onRuns?.(runs);
  if (options.signal?.aborted) return { guide: best, score: bestScore, runs };

  const count = Math.max(1, Math.min(12, Math.round(options.workers ?? suggestedWorkers())));
  const workers = new Set<Worker>();
  const fallbackStop = new AbortController();
  let timer: ReturnType<typeof setInterval> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let finished = false;
  let sawStats = false;
  let sequentialActive = false;
  let paused = false;
  let pausedAt = 0;
  let pausedFor = 0;

  const dataRoot = (() => {
    try {
      const base = typeof document !== "undefined" ? document.baseURI : `${self.location.origin}/`;
      return new URL(`${import.meta.env.BASE_URL}data/forever`, base).href;
    } catch {
      return undefined;
    }
  })();

  return await new Promise<ParallelResult>((resolve) => {
    const deadline = Date.now() + (options.timeBudgetMs ?? 120_000);
    const effectiveDeadline = () => deadline + pausedFor + (paused ? Date.now() - pausedAt : 0);
    const reportConcurrency = () => options.onWorkers?.(workers.size + Number(sequentialActive));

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
      if (watchdog) clearTimeout(watchdog);
      options.signal?.removeEventListener("abort", finish);
      for (const worker of workers) worker.terminate();
      resolve({ guide: best, score: bestScore, runs });
    };

    // If the workers cannot start (or never report), keep searching on this thread so
    // the screen is never silently idle.
    const startSequential = () => {
      if (sequentialActive || finished) return;
      sequentialActive = true;
      reportConcurrency();
      void (async () => {
        while (!finished && Date.now() < effectiveDeadline() && !options.signal?.aborted) {
          while (paused && !finished) await new Promise((done) => setTimeout(done, 100));
          if (finished || options.signal?.aborted) break;
          let guide: Guide;
          try {
            guide = await generate({ ...fallbackSearch.next(), signal: fallbackStop.signal });
          } catch {
            break;
          }
          if (finished) break;
          runs += 1;
          const score = scoreRoute(guide, mandatoryDungeons);
          fallbackSearch.observe(score);
          if (betterRoute(score, bestScore)) {
            best = guide;
            bestScore = score;
            options.onRoute?.(best, bestScore, runs);
          }
          options.onRuns?.(runs);
          await new Promise((done) => setTimeout(done, 0));
        }
        sequentialActive = false;
        if (!finished) {
          if (workers.size) reportConcurrency();
          else finish();
        }
      })();
    };

    timer = setInterval(() => {
      if (finished || paused) return;
      if (Date.now() >= effectiveDeadline() || options.signal?.aborted) finish();
    }, 200);
    options.signal?.addEventListener("abort", finish, { once: true });
    watchdog = setTimeout(() => {
      if (!sawStats && !finished) {
        console.warn("No route worker reported in time; searching on the main thread too.");
        startSequential();
      }
    }, 12_000);

    for (let index = 0; index < count; index += 1) {
      let worker: Worker;
      try {
        worker = new Worker(new URL("./planner.worker.ts", import.meta.url), { type: "module" });
      } catch (error) {
        console.warn("Could not start a route worker", error);
        continue;
      }
      workers.add(worker);
      let workerRuns = 0;
      const workerFailed = (reason: unknown) => {
        if (finished || !workers.delete(worker)) return;
        console.warn("Route worker failed:", reason);
        worker.terminate();
        if (!workers.size && !sequentialActive) startSequential();
        else reportConcurrency();
      };
      worker.onmessage = (event: MessageEvent) => {
        if (finished || !workers.has(worker)) return;
        const message = event.data as WorkerMessage;
        if (message.type === "route" && message.guide && message.score) {
          if (betterRoute(message.score, bestScore)) {
            best = message.guide;
            bestScore = message.score;
            options.onRoute?.(best, bestScore, runs);
          }
        } else if (message.type === "stats" && typeof message.runs === "number" && message.runs > workerRuns) {
          sawStats = true;
          runs += message.runs - workerRuns;
          workerRuns = message.runs;
          options.onRuns?.(runs);
        } else if (message.type === "error") {
          workerFailed(message.message);
        }
      };
      worker.onerror = (event) => workerFailed(event.message);
      try {
        worker.postMessage({ type: "start", request, seed: (options.startSeed ?? 1) + index * 7919, lane: workers.size - 1, dataRoot });
      } catch (error) {
        console.warn("Could not initialize a route worker", error);
        workers.delete(worker);
        worker.terminate();
      }
    }

    options.onControl?.({ pause, resume });
    if (workers.size) reportConcurrency();
    else startSequential();
  });
}
