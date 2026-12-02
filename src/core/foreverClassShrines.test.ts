import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { decodeGuide, encodeGuide } from "./addon";
import { planRoute } from "./planner";
import { PlannerQuestIndex } from "./plannerIndex";
import { eligibleItemLocations } from "./combat";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function replay(id: number, race: number, cls: number, level: number, extra: Partial<CharacterProfile> = {}) {
  const q = world.questById.get(id)!;
  const data = { ...world, quests: [q], questById: new Map([[id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(race, cls, level), zone: q.start!.zone!, x: q.start!.x!, y: q.start!.y!,
    questsDone: [...q.preAll, ...q.preAny], ...extra };
  const guide = await planRoute(data, { character, preferences: defaultPreferences(Math.min(60, level + 1)) });
  return decodeGuide(encodeGuide(guide)).steps.filter(s => s.questId === id);
}

it.each([[1526, 2, 14], [94467, 3, 38]])("uses the local fire shrine and both quest items for %i", async (id, race, zone) => {
  const q = world.questById.get(id)!;
  expect(q.end?.locations.map(p => p.zone)).toEqual([zone]);
  const bagged = { bagItems: { 6636: 1 } };
  const steps = await replay(id, race, 7, 14, bagged);
  expect(steps.find(s => s.kind === "collect")).toMatchObject({ zone, detail: expect.stringMatching(/drink.*Fire Sapta/i) });
  expect(steps.at(-1)).toMatchObject({ kind: "turnin", zone });
  const logged = { questLog: [{ questId: id, title: q.name, readyForTurnIn: false }], zone: zone === 14 ? 38 : 14 };
  const resumed = await replay(id, race, 7, 14, { ...logged, bagItems: { 6653: 1 } });
  expect(resumed.findIndex(s => s.shoppingItem?.id === 6636)).toBeGreaterThanOrEqual(0);
  expect(resumed.at(-1)).toMatchObject({ kind: "turnin", zone });
  const noTorch = await replay(id, race, 7, 14, { ...logged, bagItems: { 6655: 1 } });
  expect(noTorch.some(s => s.kind === "turnin")).toBe(false);
});

it.each([[63, 2, 130], [94502, 3, 40]])("prepares the sapta and carries the pure water to its local shrine for %i", async (id, race, zone) => {
  const q = world.questById.get(id)!;
  const log = { questLog: [{ questId: id, title: q.name, readyForTurnIn: false }] };
  const steps = await replay(id, race, 7, 24, { ...log, bagItems: { 7811: 1, 6637: 1 } });
  expect(steps.find(s => s.kind === "collect")).toMatchObject({ zone, detail: expect.stringMatching(/Water Sapta/i) });
  expect(steps.at(-1)).toMatchObject({ kind: "turnin", zone });
  expect((await replay(id, race, 7, 24, { ...log, bagItems: { 7812: 1 } })).some(s => s.kind === "turnin")).toBe(false);
  const ready = await replay(id, race, 7, 24, { ...log, bagItems: { 7812: 1, 7811: 1 } });
  expect(ready.map(s => s.kind)).toEqual(["turnin"]);
});

it("channels a prison on a living Doomguard Commander before collecting the captured demon", () => {
  const q = world.questById.get(7583)!;
  const character = { ...emptyCharacter(2, 9, 60), questsDone: [7581, 7582], questLog: [{ questId: q.id, title: q.name }] };
  const index = new PlannerQuestIndex(world, { character, preferences: defaultPreferences(60) });
  expect(index.workObjectives(q, 60, "solo", undefined, new Map())).toBeNull();
  const [action] = index.workObjectives(q, 60, "solo", undefined, new Map([[18601, 1]]))!;
  expect(action.itemAction).toMatch(/imprison.*Doomguard Commander/i);
  expect(action.locations.length).toBeGreaterThan(0);
  expect(action.locations.every(p => p.source === "interact" && p.sourceId === 12396 && p.zone === 4)).toBe(true);
  expect(index.workObjectives(q, 60, "solo", undefined, new Map([[18601, 1], [18605, 1]]))).toEqual([]);
});

it("waits for a safe level before sending a dwarf to fight the spirit at the Westfall shrine", () => {
  const q = world.questById.get(94502)!;
  const spirit = q.objectives[0];
  const sources = (level: number) => eligibleItemLocations(world, spirit, level, "solo", q.level, 3, []);
  expect(sources(19)).toEqual([]);
  expect(sources(20)).toMatchObject([{ zone: 40, source: "search" }]);
});

it("attends the ritual, then lights the Valanaar brazier before the timer expires", async () => {
  const q = world.questById.get(97257)!;
  const steps = await replay(q.id, 96, 7, q.level, {});
  expect(steps.filter(s => s.objectiveRefs?.length).map(s => [s.kind, s.title, s.zone, s.x, s.y])).toEqual([
    ["use", "Complete the ritual with Olariaan", 16593, 51.2, 85.9],
    ["use", "Light the Brazier of Eternal Flame", 16593, 58.35, 78.84],
  ]);
  expect(steps.at(-1)?.kind).toBe("turnin");
  expect(q.timeLimit).toBe(360);
});
