import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { optimizeRouteParallel } from "./parallel";
import type { Dataset, Guide, PlanRequest } from "./types";

const { generate } = vi.hoisted(() => ({ generate: vi.fn() }));
vi.mock("./planner", async (importOriginal) => ({
  ...await importOriginal<typeof import("./planner")>(),
  createRoutePlanner: () => generate,
  scoreRoute: () => ({ reached: true, level: 20, minutes: 10, totalXp: 100, quests: 1, steps: 2, missingMandatory: 0, reputationDeficits: {} }),
  betterRoute: () => false,
}));

class SimulatedWorker {
  static pool: SimulatedWorker[] = [];
  onmessage?: (event: { data: unknown }) => void;
  onerror?: (event: { message: string }) => void;
  terminate = vi.fn();
  postMessage = vi.fn();
  constructor() { SimulatedWorker.pool.push(this); }
  send(data: unknown) { this.onmessage?.({ data }); }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", SimulatedWorker);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  SimulatedWorker.pool = [];
  generate.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function search(workers: number) {
  const guide = {} as Guide;
  let completeFallback!: (guide: Guide) => void;
  generate.mockResolvedValueOnce(guide).mockImplementation(() => new Promise(resolve => { completeFallback = resolve; }));
  const controller = new AbortController();
  const counts: number[] = [];
  const concurrency: number[] = [];
  const result = optimizeRouteParallel({} as Dataset, { preferences: {} } as PlanRequest, {
    workers, signal: controller.signal, timeBudgetMs: 20_000,
    onRuns: n => counts.push(n), onWorkers: n => concurrency.push(n),
  });
  await Promise.resolve();
  return { counts, concurrency, result, finish: () => controller.abort(), completeFallback: () => completeFallback(guide) };
}

it("continues on the main thread when workers report fatal errors after producing routes", async () => {
  const searchRun = await search(2);
  const [first, second] = SimulatedWorker.pool;
  first.send({ type: "stats", runs: 2 });
  first.send({ type: "error", message: "failed" });
  first.onerror?.({ message: "same failure" });
  expect(searchRun.concurrency.at(-1)).toBe(1);
  expect(generate).toHaveBeenCalledTimes(1);
  second.send({ type: "stats", runs: 3 });
  second.send({ type: "error", message: "failed" });
  expect(generate).toHaveBeenCalledTimes(2);
  searchRun.completeFallback();
  await Promise.resolve();
  searchRun.finish();
  expect((await searchRun.result).runs).toBe(7);
  expect(first.terminate).toHaveBeenCalledTimes(1);
  expect(second.terminate).toHaveBeenCalledTimes(1);
});

it("retains completed fallback runs when a delayed worker starts reporting", async () => {
  const searchRun = await search(1);
  await vi.advanceTimersByTimeAsync(12_000);
  expect(generate).toHaveBeenCalledTimes(2);
  searchRun.completeFallback();
  await Promise.resolve();
  const [worker] = SimulatedWorker.pool;
  worker.send({ type: "stats", runs: 2 });
  worker.send({ type: "stats", runs: 3 });
  expect(searchRun.counts).toEqual([1, 2, 4, 5]);
  expect(searchRun.concurrency).toEqual([1, 2]);
  searchRun.finish();
  expect((await searchRun.result).runs).toBe(5);
});

it("cancels a fallback replay in progress when the search budget expires", async () => {
  const searchRun = await search(1);
  await vi.advanceTimersByTimeAsync(12_000);
  const signal = generate.mock.lastCall![0].signal as AbortSignal;
  expect(signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(8_000);
  await searchRun.result;
  expect(signal.aborted).toBe(true);
  searchRun.completeFallback();
});

it("stops after the initial guide when its listener cancels before worker startup", async () => {
  const guide = {} as Guide;
  generate.mockResolvedValueOnce(guide);
  const controller = new AbortController();
  const result = optimizeRouteParallel({} as Dataset, { preferences: {} } as PlanRequest, {
    workers: 1, signal: controller.signal, onRoute: () => controller.abort(),
  });
  await Promise.resolve();
  expect(SimulatedWorker.pool).toHaveLength(0);
  expect((await result).guide).toBe(guide);
});
