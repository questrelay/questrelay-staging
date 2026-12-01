import { beforeAll, expect, it, vi } from "vitest";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { PlannerQuestIndex } from "./plannerIndex";
import type { CharacterProfile, Dataset } from "./types";
import { fetchForeverFixture } from "../../tests/foreverFixture";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function route(id: number, profile: Partial<CharacterProfile> = {}) {
  const q = data.questById.get(id)!;
  const world = { ...data, quests: [q], questById: new Map([[id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const level = Math.min(59, q.level);
  const character = { ...emptyCharacter(2, id === 2458 ? 4 : 1, level), zone: q.start!.zone!, x: q.start!.x!, y: q.start!.y!,
    questsDone: [...q.preAny, ...q.preAll], ...profile };
  const preferences = defaultPreferences(level + 1);
  preferences.reputationGoals = q.reputationRewards.filter(r => r.amount > 0).map(r => ({ factionId: r.faction, target: "exalted" }));
  const guide = await planRoute(world, { character, preferences });
  return guide.steps.filter(s => s.questId === id);
}

it("requires one actual Hakkari bijou and takes it to the altar before claiming Zanza's reward", async () => {
  expect(await route(8240, { bagItems: { 19858: 1 } })).toEqual([]);
  for (const color of [19707, 19715]) {
    const steps = await route(8240, { bagItems: { [color]: 1 } });
    expect(steps.map(s => s.kind)).toEqual(["accept", "explore", "turnin"]);
    expect(steps[1]).toMatchObject({ zone: 33, x: 13.38, y: 15.07, title: expect.stringMatching(/bijou/i) });
  }
  const ready = await route(8240, { questLog: [{ questId: 8240, title: "A Bijou for Zanza", readyForTurnIn: true }], bagItems: {} });
  expect(ready.map(s => s.kind)).toEqual(["turnin"]);
});

it("takes a player to the Vile Reef cave before returning to Kin'weelay", async () => {
  const steps = await route(95770);
  expect(steps.map(s => s.kind)).toEqual(["accept", "explore", "turnin"]);
  expect(steps[1]).toMatchObject({ zone: 33, x: 21.7, y: 27.1 });
});

it("uses the supplied Flare Gun for Deep Cover, including two flares before the salute", async () => {
  const steps = await route(2458);
  expect(steps.find(s => s.kind === "explore")?.detail).toMatch(/two flares.*salute/i);
  expect(await route(2458, { bagItems: {}, questLog: [{ questId: 2458, title: "Deep Cover", readyForTurnIn: false }] })).toEqual([]);
});

it("uses the documented quest collector and withholds text-only objectives whose work is unknown", () => {
  for (const [id, npc] of [[5634, 11406], [94778, 376], [95349, 259119], [97287, 269127]]) {
    expect(data.questById.get(id)?.end?.id, String(id)).toBe(npc);
  }
  for (const id of [94901, 94902, 93122]) expect(data.questById.get(id)?.unresolvedRequirements?.length, String(id)).toBeGreaterThan(0);
});

it("applies the parcel check to Forever-specific deliveries, including a different item that starts the quest", () => {
  const head = data.questById.get(91740)!;
  expect(head.requiredParcel).toBe(head.sourceItem);
  expect(head.requiredParcel).toBe(247826);
  expect(data.questById.get(96294)).toMatchObject({ sourceItem: 273658, requiredParcel: 273659, itemOnAccept: 273659 });
  expect(data.questById.get(92469)?.requiredParcel).toBeUndefined();
});

it("keeps Philmor's upstairs shipment separate from the downstairs hand-in", () => {
  const q = data.questById.get(97220)!;
  expect(q.itemOnAccept).toBe(277119);
  expect(q.requiredParcel).toBeUndefined();
  expect(q.objectives.map(o => o.actionTitle)).toEqual(["Speak with Elaine Trias", "Place the shipment upstairs"]);
  expect(q.objectives[1]).toMatchObject({ actionItems: [277119], consumesActionItem: true });
});

it("checks a carried action tool again when a later candidate no longer has it", () => {
  const q = data.questById.get(96060)!;
  const character = { ...emptyCharacter(2, 1, 50), bagItems: { 271992: 1 }, questLog: [{ questId: q.id, title: q.name }] };
  const index = new PlannerQuestIndex(data, { character, preferences: defaultPreferences(51) });
  expect(index.workObjectives(q, 50, "solo", undefined, new Map([[271992, 1]]))).not.toBeNull();
  expect(index.workObjectives(q, 50, "solo", undefined, new Map())).toBeNull();
});
