import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { auctionStandingOutlook } from "./auctionStandings";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute, scoreRoute } from "./planner";
import { isAuctionPurchase } from "./shoppingTrips";
import type { Dataset, Standing } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

type Goal = [faction: number, points: number, target: Standing];

async function questAndWrit(race: number, level: number, questId: number, goals: Goal[], startAtWrit = false, lootNpc?: number) {
  const supplier = race === 4 ? 2586 : 2587;
  const quest = world.questById.get(questId)!;
  const writ = world.questById.get(race === 4 ? 94221 : 94227)!;
  const quests = [quest, writ];
  const goalsWithWrit: Goal[] = [[supplier, 2925, "friendly"], ...goals];
  const loot = lootNpc ? quest.objectives[0].locations.find(p => p.sourceId === lootNpc) : undefined;
  const { zone, x, y } = loot ?? (startAtWrit ? writ : quest).end!.locations[0];
  const data = {
    ...world, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(), dungeons: [],
    repeatables: world.repeatables.filter(r => quests.some(q => q.id === r.id)),
    mobReputation: world.mobReputation.filter(m => m.creatureId === lootNpc || quest.objectives.some(o => o.type === "creature" && o.target === m.creatureId)),
  };
  const character = {
    ...emptyCharacter(race, 1, level), source: "addon" as const, zone, x, y, moneyCopper: 1000, questsDone: quest.preAny,
    xp: quest.id === 8460 || loot ? world.meta.xpTable[level] - 1 : 0,
    // The Bloodsail Charts and Orders have already been collected. Only the swashbucklers remain.
    bagItems: Object.fromEntries([[writ.requiredWrit!, 1], ...quest.objectives.filter(o => !loot && o.type === "item").map(o => [o.target!, o.amount])]),
    questLog: [{ questId, title: quest.name, objectives: quest.objectives.map(o => ({
      text: `${o.name}: ${!loot && o.type === "item" ? o.amount : 0}/${o.amount}`, done: !loot && o.type === "item",
    })) }],
    reputations: goalsWithWrit.map(([id, value]) => ({
      id, name: world.factionById.get(id)!.name, value, standing: value < 3000 ? 4 : 5,
      min: value < 3000 ? 0 : 3000, max: value < 3000 ? 3000 : 9000,
    })),
  };
  const preferences = { ...defaultPreferences(level + 1),
    reputationGoals: goalsWithWrit.map(([factionId, , target]) => ({ factionId, target })) };
  return planRoute(data, { character, preferences }, { background: true });
}

it.each([4, 6])("credits all 18 Timbermaw Ally kills before a later writ purchase for race %i", async race => {
  const guide = await questAndWrit(race, 50, 8460, [[576, 2760, "friendly"]]);
  const kills = guide.steps.filter(s => s.kind === "kill" && s.questId === 8460);
  expect(kills).toHaveLength(3);
  const turnIn = guide.steps.findIndex(s => s.kind === "turnin" && s.questId === 8460);
  expect(turnIn).toBeGreaterThan(guide.steps.indexOf(kills[2]));
  expect(guide.steps.findIndex(isAuctionPurchase)).toBeGreaterThan(turnIn);
  const goal = guide.summary.reputations.find(r => r.factionId === 576)!;
  expect(goal).toMatchObject({ earned: 3000, auctionIndependentFloor: 3000 });
  expect(goal.sources!.filter(s => s.key.startsWith("kill/")).map(s => s.points)).toEqual([30, 30, 30]);
  expect(auctionStandingOutlook(guide).statuses.get(576)).toBe("Before auctions");
  expect(scoreRoute(guide).auctionDeficits).toEqual({ [race === 4 ? 2586 : 2587]: 75 });
});

it.each([false, true])("respects the order and cap of Bloodsail kills and spillover (writ first %s)", async writFirst => {
  const guide = await questAndWrit(6, 58, 604, [[21, 8998, "honored"], [470, 2996, "friendly"]], writFirst);
  const auction = guide.steps.findIndex(isAuctionPurchase);
  const kill = guide.steps.findIndex(s => s.questId === 604 && s.kind === "kill");
  expect(auction).toBeGreaterThanOrEqual(0);
  expect(kill).toBeGreaterThanOrEqual(0);
  expect(auction < kill).toBe(writFirst);
  const bootyBay = guide.summary.reputations.find(r => r.factionId === 21)!;
  const ratchet = guide.summary.reputations.find(r => r.factionId === 470)!;
  expect(bootyBay.sources).toContainEqual(expect.objectContaining({ key: "kill/1563", points: 2 }));
  expect(bootyBay).toMatchObject({ earned: 9100, auctionIndependentFloor: writFirst ? 8998 : 9100 });
  expect(ratchet).toMatchObject({ earned: 2997, auctionIndependentFloor: writFirst ? 2996 : 2997 });
  expect(auctionStandingOutlook(guide).statuses.get(21)).toBe(writFirst ? "Projected" : "Before auctions");
});

it.each([false, true])("retains rival Bloodsail losses from the pirate captains and their hand-in (writ first %s)", async writFirst => {
  const guide = await questAndWrit(4, 55, 608, [[87, 5500, "friendly"]], writFirst);
  const auction = guide.steps.findIndex(isAuctionPurchase);
  const firstKill = guide.steps.findIndex(s => s.questId === 608 && s.kind === "kill");
  expect(auction).toBeGreaterThanOrEqual(0);
  expect(firstKill).toBeGreaterThanOrEqual(0);
  expect(auction < firstKill).toBe(writFirst);
  const bloodsail = guide.summary.reputations.find(r => r.factionId === 87)!;
  expect(bloodsail.sources!.filter(s => s.key.startsWith("kill/")).reduce((sum, s) => sum + s.points, 0)).toBe(-250);
  expect(bloodsail).toMatchObject({ earned: 4500, auctionIndependentFloor: 4500 });
});

it("counts the Singing Blue Crystal loot card toward Ratchet before buying the writ supplies", async () => {
  const guide = await questAndWrit(6, 42, 600, [[21, 2895, "friendly"], [470, 2998, "friendly"]], false, 674);
  const collect = guide.steps.findIndex(s => s.questId === 600 && s.kind === "collect" && s.npcId === 674);
  expect(collect).toBeGreaterThanOrEqual(0);
  expect(guide.steps.findIndex(isAuctionPurchase)).toBeGreaterThan(collect);
  const ratchet = guide.summary.reputations.find(r => r.factionId === 470)!;
  expect(ratchet.sources).toEqual([{ key: "kill/674", name: "Venture Co. Strip Miner", points: 2 }]);
  expect(ratchet.auctionIndependentFloor).toBe(3000);
  expect(auctionStandingOutlook(guide).statuses.get(470)).toBe("Before auctions");
});
