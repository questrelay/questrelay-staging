import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { nearestAuctionHouse } from "./auctionHouses";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset, QuestLogEntry } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

function route(ids: number[], faction: number, points: number, bags: Record<number, number>, questLog: QuestLogEntry[] = []) {
  const quests = ids.map(id => world.questById.get(id)!);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), children: new Map(),
    repeatables: world.repeatables.filter(r => ids.includes(r.id)), mobReputation: [], dungeons: [] };
  const character = { ...emptyCharacter(6, 1, 60), questLog, questsDone: [1707], zone: quests[0].zone, bagItems: bags,
    reputations: [{ id: faction, name: "Town", standing: points < -6000 ? 1 : points < -3000 ? 2 : points < 0 ? 3 : 4,
      value: points, min: -42000, max: 3000 }] };
  return planRoute(data, { character, preferences: { ...defaultPreferences(60), dungeons: [],
    reputationGoals: [{ factionId: faction, target: "friendly" }] } }, { background: true });
}

it("requires Neutral to collect Akiris rewards from Privateer Bloads, including an already-ready quest", async () => {
  const bags = { 4029: 10 };
  const ready = [{ questId: 617, title: "Akiris by the Bundle", readyForTurnIn: true }];
  for (const log of [[], ready]) {
    const blocked = await route([617], 21, -1, bags, log);
    expect(blocked.steps.some(s => s.questId === 617 && s.kind === "turnin")).toBe(false);
    const neutral = await route([617], 21, 0, bags, log);
    expect(neutral.steps.some(s => s.questId === 617 && s.kind === "turnin")).toBe(true);
  }
});

it("allows a neutral intermediary to restore Gadgetzan access before the Water Pouch Bounty", async () => {
  const pouches = { 8483: 5 };
  const blocked = await route([1878], 369, -4500, pouches);
  expect(blocked.summary.reputations[0].earned).toBe(-4500);
  const restored = await route([1878, 9268], 369, -10, { ...pouches, 4338: 40, 3466: 4 });
  const pardon = restored.steps.findIndex(s => s.title.includes("Turn in War at Sea"));
  const bounty = restored.steps.findIndex(s => s.title.includes("Turn in Water Pouch Bounty"));
  expect(pardon).toBeGreaterThanOrEqual(0);
  expect(bounty).toBeGreaterThan(pardon);
});

it("only sends a player in Booty Bay to its auctioneers when they will trade", () => {
  const character = emptyCharacter(6, 1, 48);
  const point = { zone: 33, x: 27.8, y: 77.0 };
  character.reputations = [{ id: 21, name: "Booty Bay", standing: 2, value: -4500, min: -6000, max: -3000 }];
  const alternatives = nearestAuctionHouse(world, character, point);
  expect(alternatives?.house.name).toBeDefined();
  expect(alternatives!.house.name).not.toBe("Booty Bay");
  expect(nearestAuctionHouse(world, character, point, [], undefined, new Map([[21, 0]]))?.house.name).toBe("Booty Bay");
});
