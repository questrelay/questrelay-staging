import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide, guideToLua, parseProfile } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter, stepTravelDetail } from "./guide";
import { planRoute } from "./planner";
import { PlannerQuestIndex } from "./plannerIndex";
import { FlightRoutes } from "./flightRoutes";
import { validateRoute } from "./routeValidation";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

// Direct no-perk tickets from 71139 flights.json. The addon receives the player's own quote.
it.each([[6, 23, 40, 3310, 76, 2864, 730, 657], [3, 5, 2, 931, 72, 2948, 210, 189]])(
  "uses the recorded taxi fare for race %i from %i to %i without spending quest money", async (race, from, to, master, faction, id, base, observed) => {
    const q = world.questById.get(id)!, start = world.flightById.get(from)!;
    const d = { ...world, quests: [q], questById: new Map([[id, q]]), inns: [], children: new Map(), dungeons: [], repeatables: [], mobReputation: [] };
    const playerGuid = "Player-123-00abc123";
    const menu = { from, master, standing: 6, flierRank: 0, playerGuid, build: 71139, fares: [[to, observed]] };
    const fee = id === 2948 ? 3000 : 0;
    const snapshot = { ...emptyCharacter(race, 1, Math.max(q.level, 37)), playerGuid, zone: start.zone, x: start.x, y: start.y, name: "Traveler",
      bagItems: id === 2948 ? { 9362: 1, 2842: 1, 1206: 1 } : {}, questsDone: q.preAny,
      reputations: [{ id: faction, name: "Boarding faction", standing: 6, value: 9000, min: 9000, max: 21000 }],
      questLog: [{ questId: id, title: q.name, readyForTurnIn: true }] };
    const run = (moneyCopper: number, taxiMenu: unknown, extra: Partial<CharacterProfile> = {}) => planRoute(d, {
      character: parseProfile(JSON.stringify({ ...snapshot, moneyCopper, taxiMenu, ...extra }), d), preferences: defaultPreferences(45),
    });
    const exact = await run(fee + observed, menu);
    expect(exact.steps[0]).toMatchObject({ kind: "fly", flightTo: to, fareCopper: observed, observedFare: true });
    const boosted = await run(fee + observed, { ...menu, flierRank: 1 });
    expect(boosted.character.frequentFlierRank).toBe(1);
    expect(boosted.steps[0]).toMatchObject({ kind: "fly", flightTo: to, fareCopper: observed });
    const baseRide = world.taxiRideSeconds![[from, to].join("/")] / 60;
    expect(exact.steps[0].time! - boosted.steps[0].time!).toBeCloseTo(baseRide - baseRide / 1.2);
    expect(exact.steps.at(-1)).toMatchObject({ kind: "turnin", questId: id });
    const decoded = decodeGuide(encodeGuide(exact)).steps[0];
    expect(decoded).toMatchObject({ fareCopper: observed, observedFare: true });
    expect(stepTravelDetail(decoded)).toBe(decoded.detail);
    expect(guideToLua([exact], exact.id)).toContain(`quotedFare=${observed},`);
    const acrossTown = await run(fee + observed, menu, { x: start.x + 1, y: start.y + 1 });
    expect(acrossTown.steps[0]).toMatchObject({ kind: "fly", observedFare: true, flightTo: to });
    for (const g of [await run(fee + observed - 1, menu), await run(fee + observed, undefined),
      await run(fee + observed, { ...menu, playerGuid: "Player-123-0000ffff" }), await run(fee + observed, { ...menu, standing: 5 }),
      await run(fee + observed, { ...menu, build: 71138 }), await run(fee + observed, { ...menu, master: 1 }),
      await run(fee + observed, { ...menu, fares: [[to, observed], [to, 0]] })]) {
      expect(g.steps.some(s => s.observedFare || (s.kind === "fly" && s.flightTo === to && s.fareCopper === base))).toBe(false);
    }
    const usual = await run(fee + base, undefined);
    expect(stepTravelDetail(usual.steps[0])).toContain("Base fare");
    expect(exact.summary.estimatedMinutes).toBeCloseTo(usual.summary.estimatedMinutes);
    const network = new FlightRoutes(d, undefined, exact.character.taxiMenu);
    expect(network.path(from, to, observed, true, true)?.[0].observedFare).toBe(true);
    expect(network.path(from, to, observed, true)?.some(leg => leg.observedFare)).toBeFalsy();
    const intro = { ...exact.steps[0], id: "other", time: 0, title: "Intervening action", kind: "note" as const, observedFare: undefined, fareCopper: undefined };
    const index = new PlannerQuestIndex(d, { character: exact.character, preferences: defaultPreferences(45) });
    expect(validateRoute(d, exact.character, index, [intro, ...exact.steps], new Map())).toContain("different boarding");
  });
