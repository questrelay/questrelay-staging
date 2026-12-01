/// <reference lib="webworker" />
import { loadDataset, setDataRoot } from "./data";
import { createRoutePlanner, RouteSearch, scoreRoute } from "./planner";
import type { Dataset, PlanRequest } from "./types";

interface WorkerMessage {
  type: "start" | "pause" | "resume";
  request?: PlanRequest;
  seed?: number;
  lane?: number;
  dataRoot?: string;
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage: (message: unknown) => void;
};

let dataset: Dataset | null = null;
let paused = false;

scope.onmessage = async (event: MessageEvent) => {
  const message = event.data as WorkerMessage;
  if (message?.type === "pause") {
    paused = true;
    return;
  }
  if (message?.type === "resume") {
    paused = false;
    return;
  }
  if (message?.type !== "start" || !message.request) return;
  const request = message.request;

  if (!dataset) {
    try {
      if (message.dataRoot) setDataRoot(message.dataRoot);
      dataset = await loadDataset();
    } catch (error) {
      scope.postMessage({ type: "error", message: String(error) });
      return;
    }
  }

  const search = new RouteSearch(message.seed ?? 1, message.lane ?? 0);
  let runs = 0;
  const generate = createRoutePlanner(dataset, request);

  // Keep trying variations until the main thread terminates this worker.
  for (;;) {
    while (paused) await new Promise((done) => setTimeout(done, 150));
    try {
      const guide = await generate({
        ...search.next(),
        background: true,
      });
      runs += 1;
      const score = scoreRoute(guide, request.preferences.mandatoryDungeons ?? []);
      const comparison = search.observe(score);
      if (comparison === null || comparison > 0) {
        scope.postMessage({ type: "route", guide, score });
      }
      scope.postMessage({ type: "stats", runs });
      // Let pause/resume messages run between CPU-bound variations.
      await new Promise(resolve => setTimeout(resolve, 0));
    } catch (error) {
      scope.postMessage({ type: "error", message: String(error) });
      return;
    }
  }
};
