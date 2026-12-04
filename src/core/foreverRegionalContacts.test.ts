import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { hasRace, loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { applyPlanningOverrides } from "./planningOverrides";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});
const scoped = (id: number) => {
  const quest = world.questById.get(id)!;
  return { ...world, quests: [quest], questById: new Map([[id, quest]]), children: new Map(),
    repeatables: [], mobReputation: [] };
};

it("keeps each commendation exchange at its listed officer and preserves the event checks", () => {
  const officers = [
    [8811, 15731], [8812, 15733], [8813, 15734], [8814, 15735], [8815, 15736], [8816, 15737], [8817, 15738], [8818, 15739],
    [8819, 15731], [8820, 15733], [8821, 15734], [8822, 15735], [8823, 15736], [8824, 15737], [8825, 15739], [8826, 15738],
    [8830, 15762], [8831, 15762], [8832, 15768], [8833, 15768], [8834, 15764], [8835, 15764], [8836, 15766], [8837, 15766],
    [8838, 15763], [8839, 15763], [8840, 15765], [8841, 15765], [8842, 15767], [8843, 15767], [8844, 15761], [8845, 15761],
  ];
  for (const [id, npc] of officers) {
    const quest = world.questById.get(id)!;
    expect(quest.start?.id, String(id)).toBe(npc);
    expect(quest.end, String(id)).toEqual(quest.start);
    expect(quest.zone, String(id)).toBe(quest.end?.zone);
    expect(quest.liveTurnIn, String(id)).toContain("officer");
    expect(quest.xp, String(id)).toBe(0);
  }
  expect(world.questById.get(8837)?.alternateOfferNpcs).toEqual([15766, 15763]);
  for (const id of [8492, 8493, 8532, 8533, 8846, 8855]) expect(world.questById.get(id)?.xp, String(id)).toBe(0);
  expect(world.questById.get(8792)?.xp).toBeGreaterThan(0);
});

it("offers both factions The Islander through their own warrior trainers, even in the other capital", async () => {
  const id = 1718;
  for (const [race, zone, side] of [[1, 1638, "A"], [2, 1519, "H"]] as const) {
    const character = { ...emptyCharacter(race, 1, 31), zone, x: 57, y: 86 };
    const route = await planRoute(scoped(id), { character, preferences: defaultPreferences(32) });
    const offer = route.steps.find(s => s.kind === "accept" && s.questId === id);
    expect(offer?.npcId).toBeDefined();
    expect(world.npcs[offer!.npcId!].friendly).toContain(side);
    expect(offer?.zone).not.toBe(zone);
  }
});

it("keeps verified dungeon, escort and city contact locations separate from outdoor lookalikes", () => {
  for (const [id, role, zone] of [[976, "start", 331], [5321, "start", 148], [1142, "start", 491],
    [3446, "end", 1477], [3447, "end", 1477], [7761, "end", 1583], [94819, "end", 1537],
    [93035, "end", 16651], [97287, "end", 130]] as const) {
    const ref = world.questById.get(id)![role]!;
    expect(ref.zone, String(id)).toBe(zone);
    expect(ref.locations.every(p => p.zone === zone), String(id)).toBe(true);
  }
});

it("keeps each earth sapta action, spirit contact and quartz return in its trainer's region", () => {
  for (const [action, delivery, zone] of [[1517, 1518, 14], [1520, 1521, 215], [94374, 94375, 1]]) {
    const ritual = world.questById.get(action)!;
    const quartz = world.questById.get(delivery)!;
    expect(ritual.objectives[0].locations.map(p => p.zone)).toEqual([zone]);
    expect(ritual.end?.locations.map(p => p.zone)).toEqual([zone]);
    expect(quartz.start?.locations.map(p => p.zone)).toEqual([zone]);
    expect(quartz.zone).toBe(zone);
  }
});

it("keeps a carried Alliance shaman hand-in open at Rau and delivers it to Veyric once in Arathi", async () => {
  const q = world.questById.get(79358)!;
  const character = { ...emptyCharacter(3, 7, 42), zone: 400, x: 46, y: 51,
    bagItems: Object.fromEntries(q.objectives.map(o => [o.target!, o.amount])), questsDone: q.preAll,
    questLog: [{ questId: q.id, title: q.name, readyForTurnIn: true }] };
  const preferences = defaultPreferences(43);
  const nearRau = await planRoute(scoped(q.id), { character, preferences });
  expect(nearRau.steps.some(s => s.kind === "turnin" && s.zone === 400)).toBe(false);
  const inArathi = await planRoute(scoped(q.id), {
    character: { ...character, zone: 45, x: 60, y: 28 }, preferences,
  });
  expect(inArathi.steps.find(s => s.kind === "turnin" && s.questId === q.id)).toMatchObject({ npcId: 259023, zone: 45 });
});

it("retains a neutral druid trainer and selects an accessible trainer when the closest city is excluded", () => {
  for (const race of [4, 6]) {
    const char = { ...emptyCharacter(race, 11, 51), zone: 493, x: 53, y: 40 };
    expect(applyPlanningOverrides(scoped(9063), char).questById.get(9063)?.start?.id).toBe(12042);
  }
  const char = { ...emptyCharacter(1, 1, 31), zone: 1519, x: 78, y: 45 };
  expect(applyPlanningOverrides(scoped(1718), char, [1519]).questById.get(1718)?.start?.zone).toBe(1537);
});

it("chooses a verified friendly contact for each shared offer on either faction", () => {
  const shared = world.quests.filter(q => q.alternateOfferNpcs && hasRace(q, 1) && hasRace(q, 2));
  expect(shared).toHaveLength(15);
  for (const [race, side] of [[1, "A"], [2, "H"]] as const) {
    const catalog = applyPlanningOverrides(world, emptyCharacter(race, 1, 40));
    for (const q of shared) {
      const selected = catalog.questById.get(q.id)?.start;
      expect(q.alternateOfferNpcs, q.name).toContain(selected?.id);
      expect(world.npcs[selected!.id].friendly, q.name).toContain(side);
    }
  }
});
