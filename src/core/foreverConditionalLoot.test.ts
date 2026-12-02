import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { parseProfile } from "./addon";
import { AUCTION_HOUSES } from "./auctionHouses";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function route(id: number, character: Partial<CharacterProfile>, carry = true, excludedZones: number[] = []) {
  const q = world.questById.get(id)!;
  const data = { ...world, quests: [q], questById: new Map([[id, q]]), children: new Map(), dungeons: [],
    repeatables: [], mobReputation: [] };
  return (await planRoute(data, { character: { ...emptyCharacter(1, 2, Math.max(59, q.minLevel)), zone: q.zone, x: 50, y: 50,
    bagItems: {}, questLog: carry ? [{ questId: id, title: q.name }] : [], ...character },
  preferences: { ...defaultPreferences(60), allowGroupQuests: true, excludedZones,
    reputationGoals: q.minLevel === 60 ? [{ factionId: 910, target: "friendly" }] : [] } })).steps;
}

it("requires an equipped commission effect for the paladin farm, including upgraded trinkets", async () => {
  const id = 8414;
  expect((await route(id, {})).some(s => s.questId === id && s.kind === "collect")).toBe(false);
  for (const trinket of [12846, 13209, 19812, 23206, 23207]) {
    const step = (await route(id, { equippedTrinkets: [trinket] })).find(s => s.questId === id && s.kind === "collect");
    expect(step?.title).toContain("Scourgestone");
    expect(step?.detail).not.toContain("Equip ");
  }
  const bagged = (await route(id, { bagItems: { 19812: 1 } })).find(s => s.kind === "collect");
  expect(bagged?.detail).toContain("Equip Rune of the Dawn");
  const replaced = await route(id, { questsDone: [5401] });
  expect(replaced.filter(s => s.kind === "collect").map(s => s.title)).toEqual([
    "Collect Argent Dawn Commission", "Collect Minion's Scourgestone ×20"]);
  expect((await route(id, { bagItems: { 12840: 20 } })).some(s => s.kind === "turnin")).toBe(true);
});

it("restricts focuser pickup by each faction's cauldron-chain completion", async () => {
  const bagItems = { 13320: 1, 14047: 4 };
  expect((await route(5218, { bagItems, questsDone: [5217] })).some(s => s.kind === "collect")).toBe(false);
  for (const [race, unlock, provider] of [[1, 5237, "Arbington"], [2, 5238, "Dithers"]] as const) {
    const steps = await route(5218, { race, class: 1, questsDone: [unlock], bagItems });
    const farm = steps.findIndex(s => s.title.includes("Osseous Agitator"));
    const pickup = steps.findIndex(s => s.title.includes("Vitreous Focuser"));
    expect(pickup).toBeGreaterThanOrEqual(0);
    expect(pickup).toBeLessThan(farm);
    expect(steps[pickup].detail).toContain(provider);
  }
});

it("handles tradeable fragments, the issued Agent badge, and a proxy held for another player", async () => {
  const fresh = await route(8301, { questsDone: [8288], zone: 1377, x: 50.21, y: 40.97 }, false);
  expect(world.questById.get(8301)?.itemOnAccept).toBe(20402);
  expect(fresh.some(s => s.kind === "accept" && s.questId === 8301)).toBe(true);
  const excluded = AUCTION_HOUSES.map(h => h.zone);
  const badge = await route(8301, { questsDone: [8288] }, false, excluded);
  expect(badge.some(s => s.kind === "collect" && s.detail?.includes("Agent of Nozdormu"))).toBe(true);
  expect((await route(8302, { bagItems: { 20403: 1 }, questsDone: [8301] }, true, excluded))
    .some(s => s.kind === "collect")).toBe(false);
  const held = await route(8302, { bagItems: { 20403: 1 }, questsDone: [8301] });
  expect(held.some(s => s.title.includes("Silithid Carapace Fragment") && !s.title.includes("auction"))).toBe(false);
  expect(held.some(s => s.title.includes("Silithid Carapace Fragment") && s.title.includes("auction"))).toBe(true);
  expect((await route(8302, { bagItems: { 20384: 200 }, questsDone: [8301] })).some(s => s.kind === "turnin")).toBe(true);
});

it("replaces the Winterspring cache after its quest or uses tradable E'ko from another player", async () => {
  for (let id = 4801; id <= 4807; id++) {
    expect(world.questById.get(id)?.objectives[0].farmTool?.items).toEqual([12384]);
  }
  expect(world.questById.get(4801)?.objectives[0].farmTool?.providers).toEqual([[10307, 975]]);
  const market = await route(4801, { race: 2, questsDone: [975], zone: 618, x: 61.92, y: 38.3 });
  expect(market.some(s => s.title === "Collect Cache of Mau'ari")).toBe(false);
  expect(market.some(s => s.title.includes("at the auction house"))).toBe(true);
  const delivered = await route(4801, { bagItems: { 12430: 3 } });
  expect(delivered.some(s => s.kind === "turnin")).toBe(true);
  expect(delivered.some(s => s.kind === "collect")).toBe(false);
});

it("spends the existing scourgestone stacks once on reputation repeats without a farm trinket", async () => {
  const id = 5402, q = world.questById.get(id)!;
  const data = { ...world, quests: [q], questById: new Map([[id, q]]), children: new Map(), dungeons: [],
    mobReputation: [], repeatables: world.repeatables.filter(r => r.id === id) };
  const run = (count: number) => planRoute(data, { character: { ...emptyCharacter(1, 2, 60), zone: 28,
    x: 42.97, y: 83.55, questsDone: [5401, id], bagItems: { 12840: count }, equippedTrinkets: [],
    reputations: [{ id: 529, name: "Argent Dawn", standing: 7, min: 21000, max: 42000, value: 41950 }] },
  preferences: { ...defaultPreferences(60), reputationGoals: [{ factionId: 529, target: "exalted" }] } }, { background: true });
  expect((await run(40)).summary.reputations[0].reached).toBe(true);
  const short = await run(20);
  expect(short.summary.reputations[0].reached).toBe(false);
  expect(short.steps.some(s => s.kind === "collect")).toBe(false);
  const parsed = parseProfile(JSON.stringify({ ...emptyCharacter(1, 2, 59), equippedTrinkets: [19812, -1] }), world);
  expect(parsed.equippedTrinkets).toEqual([19812]);
  expect(parsed.bagItems?.[19812]).toBeUndefined();
});
