import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { auctionStandingOutlook } from "./auctionStandings";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute, scoreRoute } from "./planner";
import type { Dataset, Guide } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function donations(race: number, cloth: number, city: number, already: number, supplier: number, writ: number) {
  const handin = world.questById.get(cloth)!, trade = world.questById.get(writ)!;
  const quests = [handin, trade], ids = new Set([cloth, writ]);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), repeatables: world.repeatables.filter(r => ids.has(r.id)),
    children: new Map(), dungeons: [], mobReputation: [] };
  const { zone, x, y } = handin.end!.locations[0];
  const character = { ...emptyCharacter(race, 1, 60), zone, x, y, moneyCopper: 1000, questsDone: handin.preAny,
    bagItems: { 14047: 20, [trade.requiredWrit!]: 1 },
    reputations: [[city, 2950], [already, 3100], [supplier, 2925]].map(([id, value]) => ({
      id, name: "Standing", value, standing: value < 3000 ? 4 : 5, min: 0, max: 6000,
    })) };
  return planRoute(data, { character, preferences: { ...defaultPreferences(60),
    reputationGoals: [city, already, supplier].map(factionId => ({ factionId, target: "friendly" as const })) } }, { background: true });
}

it.each([[1, 7796, 72, 47, 2586, 94221], [6, 7825, 81, 76, 2587, 94227]])(
  "separates the starting, pre-auction donation, and auction writ standings for race %i", async (race, cloth, city, already, supplier, writ) => {
    const route = await donations(race, cloth, city, already, supplier, writ);
    const delivery = route.steps.findIndex(s => s.questId === cloth && s.deliveryCount === 1);
    const auction = route.steps.findIndex(s => s.auctionPurchase);
    expect(delivery).toBeGreaterThanOrEqual(0);
    expect(auction).toBeGreaterThan(delivery);
    expect(route.summary.reputations.map(r => [r.factionId, r.auctionIndependentFloor])).toEqual([
      [city, 3000], [already, 3100], [supplier, 2925],
    ]);
    for (const old of [false, true]) {
      const guide = old ? { ...route, summary: { ...route.summary, reputations: route.summary.reputations.map(r =>
        ({ ...r, auctionIndependentFloor: undefined })) } } : route;
      expect(scoreRoute(guide).auctionDeficits).toEqual({ [supplier]: 75 });
      const outlook = auctionStandingOutlook(guide);
      expect(outlook.statuses.get(already)).toBe("Met at start");
      expect(outlook.statuses.get(city)).toBe("Before auctions");
      expect(outlook.statuses.get(supplier)).toBe("Projected");
      expect(outlook.label).toBe("2/3 reputation goals reached · 1 projected");
    }
  });

it("keeps repeated and unplaced rewards conservative and respects subsequent losses", async () => {
  const guide = await donations(1, 7796, 72, 47, 2586, 94221);
  const reward = guide.steps.find(s => s.questId === 7796 && s.deliveryCount)!;
  const goal = guide.summary.reputations.find(r => r.factionId === 72)!;
  const one: Guide = { ...guide, summary: { ...guide.summary, reputations: [{ ...goal, auctionIndependentFloor: undefined }] } };
  const status = (g: Guide) => auctionStandingOutlook(g).statuses.get(72);
  // The old aggregate kill ledger cannot rule out losses around the auction.
  const ambiguous: Guide = { ...one, character: { ...one.character, reputations: [] }, summary: { ...one.summary,
    reputations: [{ ...goal, startingPoints: 3000, auctionIndependentFloor: undefined,
      sources: [{ key: "kill/1", name: "Unplaced kills", points: 0 }] }] } };
  expect(status(ambiguous)).toBe("Projected");
  expect(scoreRoute(ambiguous).auctionDeficits?.[72]).toBeGreaterThan(0);
  expect(status({ ...one, steps: [...one.steps, { ...reward, id: "later-delivery" }] })).toBe("Projected");
  expect(status({ ...one, summary: { ...one.summary, reputations: [{ ...goal, auctionIndependentFloor: undefined,
    sources: [{ key: "kill/1", name: "Unplaced kill", points: 50 }] }] } })).toBe("Projected");
  const rep = [{ id: 72, name: "Stormwind", standing: 5, min: 3000, max: 9000, value: 3000 }];
  expect(status({ ...one, character: { ...one.character, reputations: rep }, summary: { ...one.summary,
    reputations: [{ ...goal, startingPoints: 3000, auctionIndependentFloor: 2999 }] } })).toBe("Projected");
  expect(status({ ...one, character: { ...one.character, reputations: rep }, summary: { ...one.summary,
    reputations: [{ ...goal, earned: 2999, reached: false }] } })).toBe("Not reached");
  expect(status({ ...one, character: { ...one.character, reputations: rep }, summary: { ...one.summary,
    reputations: [{ ...goal, startingPoints: undefined, auctionIndependentFloor: undefined, sources: undefined }] } })).toBe("Met at start");
});
