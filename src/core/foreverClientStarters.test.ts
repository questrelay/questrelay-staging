import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { hasRace, loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { applyPlanningOverrides } from "./planningOverrides";
import { questMaterialCosts } from "./questInventory";
import starterRows from "./questStarterLevels.json";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it.each([1, 2])("retains every confirmed client item start after race %i contact overrides", race => {
  const catalog = applyPlanningOverrides(world, emptyCharacter(race, 1, 40));
  expect(Object.keys(starterRows)).toHaveLength(281);
  for (const [item, row] of Object.entries(starterRows)) {
    const quest = catalog.questById.get(Number(row[0]))!;
    expect([quest.sourceItem, ...quest.alternateStarterItems ?? []], quest.id + ": " + quest.name).toContain(Number(item));
  }
  const writs = catalog.quests.filter(q => /^Craftsman's Writ(?: - |: )/.test(q.name));
  expect(writs).toHaveLength(48);
  for (const q of writs) {
    expect(q.start, q.name).toMatchObject({ type: "item", id: q.requiredWrit, locations: [] });
    expect(q.sourceItem).toBe(q.requiredWrit);
    expect(questMaterialCosts(q).get(q.requiredWrit!)).toBe(1);
  }
  for (let id = 81730; id <= 81747; id++) {
    const mission = catalog.questById.get(id)!;
    expect(mission.routeRestriction).toContain("unavailable");
    expect(mission.start).toMatchObject({ type: "item", id: mission.sourceItem, locations: [] });
  }
  const voucher = catalog.questById.get(92454)!;
  expect(voucher).toMatchObject({ sourceItem: 251900, requiredParcel: 251900, end: null, xp: 0 });
  expect(voucher.rewardItems).toHaveLength(3);
  expect(voucher.rewardItems.map(r => [catalog.items[r.id]?.name, r.count, r.choice])).toEqual([
    ["Diablo Stone", 1, true], ["Panda Collar", 1, true], ["Zergling Leash", 1, true],
  ]);
});

async function run(id: number, profile: CharacterProfile) {
  const q = world.questById.get(id)!;
  const dataset = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  return (await planRoute(dataset, { character: profile, preferences: defaultPreferences(Math.min(60, profile.level + 1)) }))
    .steps.filter(s => s.questId === id);
}

it("accepts all 48 writs from the player's bags with the merchandise and withholds each missing document", async () => {
  for (const q of world.quests.filter(q => q.requiredWrit)) {
    const race = hasRace(q, 2) ? 2 : 1;
    const player = { ...emptyCharacter(race, 1, 59), zone: q.end!.zone!, x: q.end!.x! + 0.2, y: q.end!.y!,
      bagItems: Object.fromEntries(questMaterialCosts(q)) };
    const have = await run(q.id, player);
    expect(have.find(s => s.kind === "accept"), String(q.id)).toMatchObject({ sourceItem: q.requiredWrit, x: player.x, y: player.y });
    expect(have.some(s => s.kind === "turnin"), String(q.id)).toBe(true);
    delete player.bagItems[q.requiredWrit!];
    expect(await run(q.id, player), String(q.id)).toEqual([]);
  }
});

it("starts Monty's delivery either at Monty or from a carried Squirrel Token", async () => {
  const q = world.questById.get(6662)!;
  const player = { ...emptyCharacter(3, 1, 12), zone: 1519, x: 40, y: 50, questsDone: [6661], bagItems: {} };
  expect(q).toMatchObject({ alternateStarterItems: [17116], requiredParcel: 17118, itemOnAccept: 17118 });
  const fromNpc = await run(q.id, player);
  expect(fromNpc.find(s => s.kind === "accept")).toMatchObject({ npcId: 12997 });
  const fromToken = await run(q.id, { ...player, bagItems: { 17116: 1 } });
  expect(fromToken.find(s => s.kind === "accept")).toMatchObject({ sourceItem: 17116, zone: 1519, x: 40, y: 50 });
  expect(fromToken.find(s => s.kind === "accept")?.detail).toMatch(/Squirrel Token in your bags/);
  expect(fromToken.some(s => s.kind === "turnin")).toBe(true);
});

it("preserves the briefings and Flayed Demon Skin required by the collectors", async () => {
  for (const [id, primary, other] of [[1480, 20310, 6766], [8536, 21751, 20946], [8770, 21749, 21246], [8771, 21750, 21247]]) {
    const q = world.questById.get(id)!;
    expect(q).toMatchObject({ sourceItem: primary, alternateStarterItems: [other], requiredParcel: primary, itemOnAccept: primary });
    expect(questMaterialCosts(q).get(primary)).toBe(1);
  }
  const q = world.questById.get(1480)!;
  const profile = { ...emptyCharacter(2, 1, q.level), zone: q.end!.zone!, x: q.end!.x!, y: q.end!.y!, bagItems: { 6766: 1 } };
  const steps = await run(q.id, profile);
  expect(steps.find(s => s.kind === "accept")).toMatchObject({ sourceItem: 6766, x: profile.x, y: profile.y });
  expect(steps.some(s => s.kind === "turnin")).toBe(true);
});

it("issues the shaman's book and Corrupted Totems independently of the optional notes", async () => {
  expect(world.questById.get(79358)).toMatchObject({ start: { type: "npc", id: 259023 }, itemOnAccept: 274483, alternateStarterItems: [212748] });
  const q = world.questById.get(96135)!;
  expect(q).toMatchObject({ start: { type: "npc", id: 259023 }, itemOnAccept: 268582, alternateStarterItems: [272319] });
  expect(q.objectives[0]).toMatchObject({ target: 212792, requiredTool: 268582, instruction: expect.stringMatching(/steam pools/) });
  const profile = { ...emptyCharacter(3, 7, 43), zone: 45, x: 57, y: 35, questsDone: [79358], bagItems: { 272319: 1 } };
  const fresh = await run(q.id, profile);
  expect(fresh.find(s => s.kind === "accept")).toMatchObject({ sourceItem: 272319, zone: 45, x: 57, y: 35 });
  expect(fresh.some(s => s.kind === "turnin")).toBe(true);
  const active = { ...profile, questLog: [{ questId: q.id, title: q.name }] };
  expect((await run(q.id, { ...active, bagItems: {} })).some(s => s.kind === "turnin")).toBe(false);
  expect((await run(q.id, { ...active, bagItems: { 212792: 1 } })).some(s => s.kind === "turnin")).toBe(true);
});
