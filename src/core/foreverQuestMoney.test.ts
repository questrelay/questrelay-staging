import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { replayRewards } from "./replayRewards";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("matches Forever quest cash across levels and keeps unverified payouts and hand-in fees", () => {
  const cash = (id: number) => world.questById.get(id)?.rewardMoney;
  expect(cash(10)).toBe(6600); // The Scrimshank Redemption
  expect(cash(81)).toBe(10100); // Ripple Delivery
  expect(cash(745)).toBe(225); // Sharing the Land
  expect(cash(752)).toBe(17); // A Humble Task pays this even though its query omits money.
  expect(cash(4463)).toBe(-300000); // Mathredis charges 30g.
});

it("can fund the return to Orgrimmar after a penniless Horde warrior delivers the Scrimshank equipment", async () => {
  const quests = [10, 81].map(id => world.questById.get(id)!);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])),
    dungeons: [], repeatables: [], mobReputation: [] };
  const { zone, x, y } = quests[0].end!;
  const character = { ...emptyCharacter(6, 1, 48), zone: zone!, x: x!, y: y!, bagItems: { 8593: 1, 8685: 1 }, moneyCopper: 0,
    questsDone: [82, 77], questLog: quests.map(q => ({ questId: q.id, title: q.name, readyForTurnIn: true })) };
  const route = await planRoute(data, { character, preferences: defaultPreferences(49) });
  const first = route.steps.findIndex(s => s.kind === "turnin" && s.questId === 10);
  const flight = route.steps.findIndex(s => s.kind === "fly" && (s.fareCopper ?? 0) > 0);
  const last = route.steps.findIndex(s => s.kind === "turnin" && s.questId === 81);
  expect(first).toBeGreaterThanOrEqual(0);
  expect(flight).toBeGreaterThan(first);
  expect(last).toBeGreaterThan(flight);
  expect(route.steps[first].handInCopper).toBe(6600);
  const replay = replayRewards(route.steps, data, character);
  expect(replay.stepTotals[first].money).toBe(6600);
  expect(replay.stepTotals[last].money).toBe(16700);
  expect(replay.stepTotals[last].flights).toBeGreaterThan(0);
});

it("keeps a saved hand-in's quoted income or fee through catalog changes and counts each delivery once", () => {
  const base = { zone: 440, zoneName: "Tanaris", questId: 10, questName: "The Scrimshank Redemption" };
  const ledger = replayRewards([
    { ...base, kind: "turnin", id: "free", title: "Turn in", handInCopper: 0 },
    { ...base, kind: "reputation", id: "repeat", title: "Deliver", handInCopper: 30, deliveryCount: 3 },
    { ...base, kind: "turnin", id: "paid", title: "Turn in", handInCopper: -10 },
    { ...base, kind: "turnin", id: "older", title: "Turn in" },
  ], world);
  expect(ledger.stepTotals.map(s => [s.money, s.fees])).toEqual([[0, 0], [90, 0], [90, 10], [6690, 10]]);
});
