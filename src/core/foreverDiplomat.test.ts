import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { parseProfile } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it.each([[5, 3000, true], [2, 2994, false], [0, 2990, false], [undefined, 2990, false]])(
  "applies synced Diplomat rank %s to Scrimshank's six awards at hand-in", async (rank, points, reached) => {
    const quest = world.questById.get(10)!;
    const data = { ...world, quests: [quest], questById: new Map([[10, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
    const character = parseProfile(JSON.stringify({ ...emptyCharacter(6, 1, 60), source: "addon", diplomatRank: rank,
      zone: quest.end!.zone, x: quest.end!.x, y: quest.end!.y, questsDone: quest.preAny, bagItems: { 8593: 1 },
      questLog: [{ questId: 10, title: quest.name, readyForTurnIn: true }], reputations: [
        { id: 369, value: 2890, name: "Gadgetzan", standing: 4, min: 0, max: 3000 },
        { id: 470, value: 2945, name: "Ratchet", standing: 4, min: 0, max: 3000 },
        { id: 169, value: 21000, name: "Cartel", standing: 7, min: 21000, max: 42000 }] }), world);
    const guide = await planRoute(data, { character, preferences: { ...defaultPreferences(60),
      reputationGoals: [{ factionId: 369, target: "friendly" }, { factionId: 470, target: "friendly" }, { factionId: 169, target: "exalted" }] } });
    expect(guide.steps.filter(s => s.questId === 10 && s.kind === "turnin")).toHaveLength(1);
    expect(guide.summary.reputations.map(r => r.earned)).toEqual([points, 2945 + (Number(points) - 2890) / 2, 21000]);
    expect(guide.summary.reputations[0].reached).toBe(reached);
    expect(guide.character.diplomatRank).toBe(rank);
  });

it("drops invalid or unsupported talent ranks at import", () => {
  for (const diplomatRank of [-1, 6, 1.5, "5", null]) {
    const profile = parseProfile(JSON.stringify({ ...emptyCharacter(), diplomatRank }), world);
    expect(profile.diplomatRank).toBeUndefined();
  }
});
