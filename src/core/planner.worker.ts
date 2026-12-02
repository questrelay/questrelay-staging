/// <reference lib="webworker" />
import { characterDepartureSpell, characterMountBonus, loadDataset, setDataRoot } from "./data";
import { createRoutePlanner, RouteSearch, scoreRoute } from "./planner";
import type { PlanProgress, PlanRequest } from "./types";

interface WorkerMessage {
  type: "start" | "pause" | "resume";
  initial?: boolean;
  request?: PlanRequest;
  seed?: number;
  lane?: number;
  dataRoot?: string;
  terrainAvailable?: boolean;
  groundMountBonus?: number;
  departureSpellId?: number;
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage: (message: unknown) => void;
};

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
  scope.postMessage({ type: "ready" });
  try {
    if (message.dataRoot) setDataRoot(message.dataRoot);
    const report = (progress: PlanProgress) => scope.postMessage({ type: "progress",
      progress: { ...progress, partialSteps: progress.partialSteps?.slice(-40) } });
    if (message.initial) {
      report({ phase: "index", message: "Loading quests and walking terrain…", progress: 0,
        questsScanned: 0, candidates: 0, steps: 0, level: request.character.level, minutes: 0 });
    }
    const dataset = await loadDataset();
    if (message.terrainAvailable !== undefined && message.terrainAvailable !== Boolean(dataset.terrain)) {
      throw new Error("Worker terrain coverage differs from the loaded guide data");
    }
    if (message.groundMountBonus !== undefined && message.groundMountBonus !== characterMountBonus(dataset, request.character)) {
      throw new Error("Worker mount speed differs from the loaded character and travel data");
    }
    if (message.departureSpellId !== undefined && message.departureSpellId !== (characterDepartureSpell(dataset, request.character)?.spellId ?? 0)) {
      throw new Error("Worker class travel differs from the loaded character and terrain");
    }
    const search = new RouteSearch(message.seed ?? 1, message.lane ?? 0);
    const generate = createRoutePlanner(dataset, request);
    const mandatory = request.preferences.mandatoryDungeons ?? [];
    if (message.initial) {
      const guide = await generate({ ...search.initial(), onProgress: report });
      const score = scoreRoute(guide, mandatory);
      search.observe(score, guide.timedStartBy);
      scope.postMessage({ type: "initial", guide, score });
      await new Promise(resolve => setTimeout(resolve, 0));
    }

    // Variation counters exclude the separately reported greedy guide.
    let runs = 0;
    for (;;) {
      while (paused) await new Promise((done) => setTimeout(done, 150));
      const guide = await generate({ ...search.next(), background: true });
      runs += 1;
      const score = scoreRoute(guide, mandatory);
      const comparison = search.observe(score, guide.timedStartBy);
      if (comparison === null || comparison > 0) {
        scope.postMessage({ type: "candidate", score, timedStartBy: guide.timedStartBy });
        try {
          scope.postMessage(guide);
        } catch (error) {
          // Close the pending payload before reporting a serialization error.
          scope.postMessage(null);
          throw error;
        }
      }
      scope.postMessage({ type: "stats", runs });
      // Let pause/resume messages run between CPU-bound variations.
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  } catch (error) {
    scope.postMessage({ type: "error", message: String(error) });
  }
};
