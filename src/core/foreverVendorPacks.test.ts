import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("buys a full vendor pack for a carried paladin quest but can buy a single biscuit at auction", async () => {
  const quests = [7643, 7644, 7645].map(id => world.questById.get(id)!);
  const dungeon = world.dungeons.find(d => d.id === 10023)!;
  const catalog = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), repeatables: [], mobReputation: [], dungeons: [{ ...dungeon, quests: [7643, 7644] }] };
  const character = { ...emptyCharacter(1, 2, 60), zone: 139, x: 75.8, y: 53.6, moneyCopper: 600000, questsDone: [7642],
    reputations: [{ id: 529, name: "Argent Dawn", standing: 5, min: 3000, value: 5000, max: 9000 }],
    bagItems: { 18753: 1, 13724: 19 },
    questLog: [{ questId: 7643, title: quests[0].name }, { questId: 7645, title: quests[2].name }] };
  const preferences = { ...defaultPreferences(60), dungeons: [10023], mandatoryDungeons: [10023], includeClassQuests: true };
  const guide = await planRoute(catalog, { character, preferences });
  expect(guide.steps.find(s => s.title.startsWith("Buy Enriched Manna Biscuit"))?.title).toMatch(/×5 .+ Miranda Breechlock/);
  const addon = decodeGuide(encodeGuide(guide));
  expect(addon.steps.find(s => s.title.startsWith("Buy Enriched Manna Biscuit"))?.shoppingItem)
    .toEqual({ id: 13724, quantity: 5, bagTarget: 24 });
  const below = await planRoute(catalog, { character: { ...character, reputations: [] }, preferences });
  const auction = below.steps.find(s => s.title.startsWith("Buy Enriched Manna Biscuit"));
  expect(auction?.title).toBe("Buy Enriched Manna Biscuit at the auction house");
  expect(auction?.shoppingItem).toEqual({ id: 13724, quantity: 1, bagTarget: 20 });
  expect(guide.steps.some(s => s.questId === 7643 && s.kind === "turnin")).toBe(true);
  expect(guide.steps.some(s => s.questId === 7645 && s.kind === "turnin")).toBe(true);
});
it("reuses the remaining bottled water on another carried quest after crossing zones", async () => {
  const quests = [16, 99050].map(id => world.questById.get(id)!);
  const catalog = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), repeatables: [], mobReputation: [], dungeons: [] };
  const character = { ...emptyCharacter(4, 1, 12), zone: 12, x: 43.7, y: 65.8,
    questsDone: [99047], bagItems: { 286017: 6, 3371: 1 },
    questLog: quests.map(q => ({ questId: q.id, title: q.name })) };
  const guide = await planRoute(catalog, { character, preferences: defaultPreferences(20) });
  expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId).sort()).toEqual([16, 99050]);
  const purchases = guide.steps.filter(s => s.title.startsWith("Buy Refreshing Spring Water"));
  expect(purchases).toHaveLength(1);
  expect(purchases[0].shoppingItem).toEqual({ id: 159, quantity: 5, bagTarget: 5 });
});
