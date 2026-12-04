import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { hasClass, hasRace, loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { applyPlanningOverrides } from "./planningOverrides";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

function resolve(id: number, race: number, cls: number) {
  const dataset = applyPlanningOverrides(world, emptyCharacter(race, cls, 60));
  return dataset.questById.get(id)!;
}

it("matches Un'thuwa's actual race and class and chooses the nearer Horde trainer", () => {
  const quest = resolve(1883, 2, 8);
  expect(quest.alternateOfferNpcs?.slice().sort((a, b) => a - b)).toEqual([3049, 7311]);
  expect(world.meta.races.filter(r => hasRace(quest, r.id)).map(r => r.id).sort((a, b) => a - b)).toEqual([2, 5, 8]);
  expect(hasClass(quest, 8)).toBe(true);
  expect(hasClass(quest, 1)).toBe(false);
  for (const id of [3049, 7311]) {
    const p = world.npcs[id].locations[0];
    const character = { ...emptyCharacter(2, 8, 20), zone: p.zone, x: p.x, y: p.y };
    expect(applyPlanningOverrides(world, character).questById.get(1883)?.start?.id).toBe(id);
  }
});

it("keeps city and village contacts on the side that can speak to them", () => {
  const alliance = [79362, 79363, 95818, 96137, 96138, 98096];
  for (const id of alliance) {
    const quest = resolve(id, 1, 1);
    expect(hasRace(quest, 1)).toBe(true);
    expect(hasRace(quest, 6)).toBe(false);
  }
  const krak = resolve(98192, 2, 1);
  expect(hasRace(krak, 2)).toBe(true);
  expect(hasRace(krak, 3)).toBe(false);
  const sentinels = resolve(98096, 4, 1);
  expect([...sentinels.preAll, ...sentinels.preAny]).toContain(98067);
});

async function groundToKeep(race: number, cls: number, bagItems: Record<number, number>, inLog = true) {
  const quest = world.questById.get(92867)!;
  const character: CharacterProfile = { ...emptyCharacter(race, cls, 38), zone: 45, x: 27, y: 57, bagItems,
    questLog: inLog ? [{ questId: 92867, title: quest.name, readyForTurnIn: true }] : [] };
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), repeatables: [], mobReputation: [] };
  return (await planRoute(data, { character, preferences: { ...defaultPreferences(39), allowGroupQuests: true } })).steps
    .filter(s => s.questId === quest.id);
}

it("requires the Syndicate Uniform to speak to Lomar on a Horde rogue, including after accepting a quest share", async () => {
  expect((await groundToKeep(1, 1, {})).some(s => s.kind === "turnin")).toBe(true);
  expect(await groundToKeep(2, 4, {})).toEqual([]);
  expect(await groundToKeep(2, 1, { 275706: 1 })).toEqual([]);
  const disguised = await groundToKeep(2, 4, { 275706: 1 });
  expect(disguised.find(s => s.kind === "turnin")?.detail).toMatch(/Syndicate Uniform/);
  expect(resolve(92867, 2, 4).start?.instruction).toMatch(/Syndicate Uniform/);
  expect(resolve(92867, 1, 1).start?.instruction ?? "").not.toMatch(/Syndicate Uniform/);
});

it("names the battlefield and inn for each Ashenvale commander and preserves the quest-starting tokens", () => {
  for (const [id, race, token, faction, reward, directions] of [
    [79090, 1, 211814, 890, 211815, /Felore Moonray.*Moonwell.*Astranaar/],
    [79098, 2, 211813, 889, 211816, /Kazragore.*Bonfire.*Splintertree Post/],
  ] as const) {
    const quest = resolve(id, race, 1);
    expect(quest).toMatchObject({ sourceItem: token, start: { type: "item", id: token, locations: [] },
      liveTurnIn: expect.stringMatching(directions), xp: 0,
      reputationRewards: [{ faction, amount: 1000 }], rewardItems: [{ id: reward, count: 1, choice: false }] });
    expect(world.items[reward]?.name).toMatch(/Silverwing Battle Hymn|Warsong Battle Drum/);
    expect(quest.itemOnAccept).toBeUndefined();
  }
});

it("keeps both factions' scripted escort hand-in at Tirion's tower", () => {
  for (const race of [1, 2]) {
    const quest = resolve(5944, race, 1);
    expect(hasRace(quest, race)).toBe(true);
    expect(quest.end).toMatchObject({ id: 12126, instruction: expect.stringMatching(/escort.*tower/i) });
  }
});

it.each([[95384, 21, 260873], [95383, 369, 260857], [95118, 2827, 259961]])(
  "honors actual standing with the port contact on quest %i", async (id, faction, npc) => {
    const q = world.questById.get(id)!;
    const data = { ...world, quests: [q], questById: new Map([[id, q]]), repeatables: [], mobReputation: [] };
    const get = async (value: number) => {
      const character = { ...emptyCharacter(2, 1, 40), zone: q.zone, x: 50, y: 50,
        bagItems: { 213127: 1, 268811: 1 }, questLog: [{ questId: id, title: q.name, readyForTurnIn: true }],
        reputations: [{ id: faction, name: "Port faction", value, standing: value < 0 ? 1 : 4, min: value, max: 3000 }] };
      return (await planRoute(data, { character, preferences: defaultPreferences(41) })).steps.filter(s => s.questId === id);
    };
    expect((await get(0)).find(s => s.kind === "turnin")?.npcId).toBe(npc);
    expect((await get(-42000)).some(s => s.kind === "turnin")).toBe(false);
  },
);
