import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { optimizeRouteParallel } from "./parallel";
import type { Dataset, Guide, PlanProgress, PlanRequest } from "./types";
import type { RouteScore } from "./planner";

const { generate, createPlanner, optimize } = vi.hoisted(() => {
  const generate = vi.fn();
  return { generate, createPlanner: vi.fn(() => generate), optimize: vi.fn() };
});
vi.mock("./planner", async (importOriginal) => ({
  ...await importOriginal<typeof import("./planner")>(),
  createRoutePlanner: createPlanner,
  optimizeRoute: optimize,
  scoreRoute: () => score,
}));

const guide = { steps: [] } as unknown as Guide;
const score: RouteScore = { reached: true, level: 20, minutes: 10, totalXp: 100, quests: 1, steps: 2, missingMandatory: 0, reputationDeficits: {} };
const initial = { type: "initial", guide, score };
const progress: PlanProgress = { phase: "route", progress: 0.5, message: "Following the route", questsScanned: 40, candidates: 2, steps: 15, minutes: 10, level: 15 };

class SimulatedWorker {
  static pool: SimulatedWorker[] = [];
  onmessage?: (event: { data: unknown }) => void;
  onerror?: (event: { message: string }) => void;
  terminate = vi.fn();
  postMessage = vi.fn();
  constructor() { SimulatedWorker.pool.push(this); }
  send(data: unknown) { this.onmessage?.({ data }); }
  sendPayload(guide: Guide) {
    const read = vi.fn(() => guide);
    this.onmessage?.({ get data() { return read(); } });
    return read;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", SimulatedWorker);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  SimulatedWorker.pool = [];
  generate.mockReset();
  createPlanner.mockClear();
  optimize.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function search(workers = 2, abortOnGuide = false, maxRuns?: number) {
  const controller = new AbortController();
  const counts: number[] = [];
  const concurrency: number[] = [];
  const routes: Guide[] = [];
  const onProgress = vi.fn();
  const result = optimizeRouteParallel({} as Dataset, { character: { level: 10 }, preferences: {} } as PlanRequest, {
    workers, maxRuns, signal: controller.signal, timeBudgetMs: 20_000, onProgress,
    onRoute: guide => { routes.push(guide); if (abortOnGuide) controller.abort(); },
    onRuns: n => counts.push(n), onWorkers: n => concurrency.push(n),
  });
  return { counts, concurrency, result, routes, onProgress, finish: () => controller.abort() };
}

it("reports the greedy walk from one worker and reuses it for variations", async () => {
  const run = search();
  expect(createPlanner).not.toHaveBeenCalled();
  expect(SimulatedWorker.pool).toHaveLength(1);
  const [lead] = SimulatedWorker.pool;
  lead.send({ type: "progress", progress });
  expect(run.onProgress).toHaveBeenCalledWith(progress);
  await vi.advanceTimersByTimeAsync(35_000);
  expect(run.routes).toEqual([]);
  expect(optimize).not.toHaveBeenCalled();
  lead.send(initial);
  await vi.advanceTimersByTimeAsync(0);
  expect(run.routes).toEqual([guide]);
  expect(SimulatedWorker.pool).toHaveLength(2);
  lead.send({ type: "stats", runs: 2 });
  SimulatedWorker.pool[1].send({ type: "stats", runs: 3 });
  run.finish();
  expect(await run.result).toEqual({ guide, score, runs: 6 });
  expect(run.counts).toEqual([1, 3, 6]);
  expect(createPlanner).not.toHaveBeenCalled();
  expect(run.concurrency).toEqual([1, 2]);
});

it("terminates the first calculation as soon as the search is cancelled", async () => {
  const run = search();
  run.finish();
  await expect(run.result).rejects.toMatchObject({ name: "AbortError" });
  expect(SimulatedWorker.pool[0].terminate).toHaveBeenCalledOnce();
  expect(optimize).not.toHaveBeenCalled();
  expect(createPlanner).not.toHaveBeenCalled();
});

it("returns exactly one guide if its first-result listener stops the search", async () => {
  const run = search(4, true);
  expect(SimulatedWorker.pool).toHaveLength(1);
  SimulatedWorker.pool[0].send(initial);
  expect(await run.result).toEqual({ guide, score, runs: 1 });
  expect(run.routes).toEqual([guide]);
  expect(SimulatedWorker.pool).toHaveLength(1);
  expect(SimulatedWorker.pool[0].terminate).toHaveBeenCalledOnce();
});

it("counts the greedy guide once toward a caller's run limit", async () => {
  const run = search(1, false, 2);
  const [lead] = SimulatedWorker.pool;
  lead.send(initial);
  await vi.advanceTimersByTimeAsync(0);
  lead.send({ type: "stats", runs: 1 });
  expect(lead.terminate).toHaveBeenCalledOnce();
  expect((await run.result).runs).toBe(2);
});

it("recovers with the local planner when a browser cannot load the initial worker", async () => {
  optimize.mockResolvedValue({ guide, score, runs: 2 });
  const run = search();
  expect(SimulatedWorker.pool).toHaveLength(1);
  SimulatedWorker.pool[0].send({ type: "error", message: "worker dataset unavailable" });
  expect(await run.result).toEqual({ guide, score, runs: 2 });
  expect(optimize).toHaveBeenCalledOnce();
  expect(SimulatedWorker.pool[0].terminate).toHaveBeenCalledOnce();
});

it("keeps worker results and continues locally after the last worker fails", async () => {
  let finishFallback!: (guide: Guide) => void;
  generate.mockImplementation(() => new Promise(resolve => { finishFallback = resolve; }));
  const run = search();
  expect(SimulatedWorker.pool).toHaveLength(1);
  SimulatedWorker.pool[0].send(initial);
  await vi.advanceTimersByTimeAsync(0);
  const [first, second] = SimulatedWorker.pool;
  first.send({ type: "stats", runs: 2 });
  first.send({ type: "error", message: "failed" });
  first.onerror?.({ message: "same failure" });
  expect(run.concurrency.at(-1)).toBe(1);
  expect(generate).not.toHaveBeenCalled();
  second.send({ type: "stats", runs: 3 });
  second.send({ type: "error", message: "failed" });
  expect(generate).toHaveBeenCalledOnce();
  finishFallback(guide);
  await Promise.resolve();
  run.finish();
  expect((await run.result).runs).toBe(7);
  expect(first.terminate).toHaveBeenCalledOnce();
  expect(second.terminate).toHaveBeenCalledOnce();
});

it("replaces an unresponsive startup within the worker limit and cancels fallback on deadline", async () => {
  generate.mockImplementation(() => new Promise(() => {}));
  const run = search();
  expect(SimulatedWorker.pool).toHaveLength(1);
  SimulatedWorker.pool[0].send(initial);
  await vi.advanceTimersByTimeAsync(0);
  SimulatedWorker.pool[0].onerror?.({ message: "lead failed" });
  await vi.advanceTimersByTimeAsync(12_000);
  expect(SimulatedWorker.pool[1].terminate).toHaveBeenCalledOnce();
  expect(generate).toHaveBeenCalledOnce();
  const signal = generate.mock.lastCall![0].signal as AbortSignal;
  expect(signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(8_000);
  expect((await run.result).guide).toBe(guide);
  expect(signal.aborted).toBe(true);
  expect(Math.max(...run.concurrency)).toBe(2);
});

it("uses the local optimizer for environments without Worker", async () => {
  vi.stubGlobal("Worker", undefined);
  optimize.mockResolvedValue({ guide, score, runs: 1 });
  const run = search();
  expect(await run.result).toEqual({ guide, score, runs: 1 });
  expect(run.concurrency).toEqual([1]);
});

it("returns the completed guide if local recovery cannot initialize", async () => {
  const run = search(1);
  SimulatedWorker.pool[0].send(initial);
  await vi.advanceTimersByTimeAsync(0);
  createPlanner.mockImplementationOnce(() => { throw new Error("local index unavailable"); });
  SimulatedWorker.pool[0].onerror?.({ message: "variation failed" });
  let complete = false;
  void run.result.then(() => { complete = true; });
  await Promise.resolve();
  await Promise.resolve();
  expect(complete).toBe(true);
  expect((await run.result).guide).toBe(guide);
});

it("skips decoding a losing guide and compares delayed payloads to the latest result", async () => {
  const run = search(2, false, 4);
  const [lead] = SimulatedWorker.pool;
  lead.send(initial);
  await vi.advanceTimersByTimeAsync(0);
  const second = SimulatedWorker.pool[1];
  const winner = { ...guide, id: "winner" };
  lead.send({ type: "candidate", score: { ...score, minutes: 8 } });
  second.send({ type: "candidate", score: { ...score, minutes: 7 } });
  expect(second.sendPayload(winner)).toHaveBeenCalledOnce();
  expect(lead.sendPayload(guide)).not.toHaveBeenCalled();
  lead.send({ type: "stats", runs: 1 });

  second.send({ type: "candidate", score: { ...score, minutes: 20 } });
  expect(second.sendPayload(guide)).not.toHaveBeenCalled();
  second.send({ type: "stats", runs: 2 });
  expect(run.routes).toEqual([guide, winner]);
  expect(await run.result).toMatchObject({ guide: winner, score: { minutes: 7 }, runs: 4 });
});

it("keeps both selected faction goals when a lane offers a reputation trade", async () => {
  const run = search(1);
  const [lead] = SimulatedWorker.pool;
  const baseline = { ...score, reputationDeficits: { 21: 100, 470: 100 } };
  lead.send({ ...initial, score: baseline });
  await vi.advanceTimersByTimeAsync(0);

  lead.send({ type: "candidate", score: { ...baseline, minutes: 5, reputationDeficits: { 21: 0, 470: 200 } } });
  expect(lead.sendPayload(guide)).not.toHaveBeenCalled();
  const better = { ...baseline, minutes: 12, reputationDeficits: { 21: 0, 470: 100 } };
  const winner = { ...guide, id: "both-goals" };
  lead.send({ type: "candidate", score: better });
  expect(lead.sendPayload(winner)).toHaveBeenCalledOnce();

  lead.send({ type: "candidate", score: { ...better, minutes: 10 } });
  run.finish();
  expect(lead.sendPayload(guide)).not.toHaveBeenCalled();
  expect(await run.result).toMatchObject({ guide: winner, score: better });
});

it("keeps each independently supported goal when comparing workers before decoding their full guides", async () => {
  const run = search(2);
  const [lead] = SimulatedWorker.pool;
  const conditional = { ...score, minutes: 21, reputationDeficits: { 76: 0, 81: 0, 2587: 0 }, auctionDeficits: { 81: 50, 2587: 75 } };
  lead.send({ ...initial, score: conditional });
  await vi.advanceTimersByTimeAsync(0);
  const other = SimulatedWorker.pool[1];
  const supported = { ...conditional, minutes: 27, auctionDeficits: { 2587: 75 } };
  const winner = { ...guide, id: "thunder-bluff-before-auction" };
  other.send({ type: "candidate", score: supported });
  expect(other.sendPayload(winner)).toHaveBeenCalledOnce();
  lead.send({ type: "candidate", score: { ...conditional, minutes: 20 } });
  expect(lead.sendPayload(guide)).not.toHaveBeenCalled();
  lead.send({ type: "candidate", score: { ...conditional, auctionDeficits: { 81: 50 } } });
  expect(lead.sendPayload(guide)).not.toHaveBeenCalled();
  run.finish();
  expect(await run.result).toMatchObject({ guide: winner, score: supported });
});

it("replaces an expired incumbent with a lower scoring guide and skips outdated payloads", async () => {
  const run = search(2, false, 3);
  const [lead] = SimulatedWorker.pool;
  const first = { ...guide, id: "deliver the brew", timedStartBy: Date.now() + 100 };
  const next = { ...guide, id: "do other work" };
  lead.send({ ...initial, guide: first });
  await vi.advanceTimersByTimeAsync(0);
  const second = SimulatedWorker.pool[1];
  // Both headers arrive before the incumbent expires. Decide eligibility when
  // their payloads arrive, even if another lane has since advanced the clock.
  const fast = { ...score, minutes: 1 };
  lead.send({ type: "candidate", score: fast, timedStartBy: first.timedStartBy });
  const lower = { ...score, reached: false, quests: 0 };
  second.send({ type: "candidate", score: lower });
  await vi.advanceTimersByTimeAsync(120);
  expect(lead.sendPayload({ ...first, id: "late result" })).not.toHaveBeenCalled();
  expect(second.sendPayload(next)).toHaveBeenCalledOnce();
  lead.send({ type: "stats", runs: 1 });
  second.send({ type: "stats", runs: 1 });
  expect(run.routes).toEqual([first, next]);
  expect(await run.result).toMatchObject({ guide: next, score: lower });
});
