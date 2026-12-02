import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { applyProfile, createProgress, defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset, PlanPreferences } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

function route(ids: number[], race: number, anchor: number, character: Partial<CharacterProfile> = {}, full = false, preferences: Partial<PlanPreferences> = {}) {
  const start = world.questById.get(anchor)!.start!;
  const level = character.level ?? world.questById.get(anchor)!.level;
  const quests = ids.map(id => world.questById.get(id)!);
  const data = full ? world : { ...world, quests, questById: new Map(quests.map(q => [q.id, q])),
    children: new Map([...world.children].filter(([id]) => ids.includes(id)).map(([id, kids]) => [id, kids.filter(k => ids.includes(k))])),
    repeatables: [], mobReputation: [], dungeons: [], dungeonById: new Map() };
  return planRoute(data, { character: { ...emptyCharacter(race, 1, level),
    zone: start.zone!, x: start.x!, y: start.y!, ...character }, preferences: { ...defaultPreferences(Math.min(60, level + 1)), ...preferences } }, { background: true });
}

it.each([1, 6])("unlocks Lotwil and Lucien's paid follow-ups for race %i", async race => {
  const guide = await route([734, 777, 778], race, 734, { level: 45, questsDone: [712, 714] });
  expect(guide.steps.filter(s => s.kind === "turnin").map(s => [s.questId, s.xp ?? 0])).toEqual([[734, 0], [777, 3450], [778, 4850]]);
  for (const done of [[712], [712, 714, 777, 778]]) {
    const closed = await route([734, 777, 778], race, 734, { questsDone: done });
    expect(closed.steps.some(s => s.questId === 734)).toBe(false);
  }
});

it.each([1, 6])("triggers Zamek only during Keeping Pace and takes Rizzle's plans before leaving for race %i", async race => {
  const ids = [1190, 1191, 1194];
  for (const character of [
    { questsDone: [1137] },
    { questsDone: [1137, 1191], questLog: [{ questId: 1190, title: "Keeping Pace", readyForTurnIn: true }] },
  ]) {
    const g = await route(ids, race, 1190, character);
    const steps = decodeGuide(encodeGuide(g)).steps.filter(s => s.questId && ids.includes(s.questId));
    const helper = steps.findIndex(s => s.questId === 1191 && s.kind === "turnin");
    expect(helper).toBeGreaterThanOrEqual(0);
    expect(steps[helper].detail).toMatch(/Zamek/);
    expect(steps[helper + 1]).toMatchObject({ questId: 1190, kind: "turnin" });
    expect(steps[helper + 1].detail).toMatch(/while Rizzle/);
    expect(steps[helper + 2]).toMatchObject({ questId: 1194, kind: "accept" });
    const synced = applyProfile(world, g, createProgress(g), { ...g.character, questsDone: [1137, 1191],
      questLog: [{ questId: 1190, title: "Keeping Pace", readyForTurnIn: true }] });
    expect(synced.completed).not.toContain(steps[helper].id);
    expect(g.steps.find(s => s.questId === 1191)?.xp ?? 0).toBe(0);
  }
  const finished = await route(ids, race, 1190, { questsDone: [1137, 1190] });
  expect(finished.steps.some(s => s.questId === 1191)).toBe(false);
  expect(finished.steps.some(s => s.questId === 1194)).toBe(false);
  const held = await route(ids, race, 1190, { questsDone: [1137, 1190], questLog: [{ questId: 1194, title: "Rizzle's Schematics" }] });
  expect(held.steps.filter(s => s.questId === 1194).map(s => s.kind)).toEqual(["turnin"]);
});

it("directs Xylem's visiting mage to Sanath's teleport and omits the service as a standalone reward", async () => {
  const guide = await route([3503, 8251], 7, 8251, { class: 8, questsDone: [8250], bagItems: { 20028: 10 } });
  const cards = decodeGuide(encodeGuide(guide)).steps;
  expect(cards.some(s => s.questId === 3503)).toBe(false);
  expect(cards.find(s => s.questId === 8251 && s.kind === "accept")?.detail).toMatch(/Sanath.*28.1.*50.1.*Meeting with the Master/);
});

it("preserves the two real chains in full Forever leveling routes", async () => {
  const lotwil = await route([], 6, 734, { level: 45, questsDone: [712, 714] }, true);
  const zamek = await route([], 1, 1190, { level: 41, questsDone: [1137] }, true);
  expect(lotwil.steps.some(s => s.questId === 777 && s.kind === "turnin")).toBe(true);
  expect(zamek.steps.some(s => s.questId === 1191 && s.kind === "turnin")).toBe(true);
}, 30000);

it.each([1, 6])("keeps the diversion in a max-level Ratchet reputation route for race %i", async race => {
  const guide = await route([1190, 1191, 1194], race, 1190, { level: 60, questsDone: [1137] }, false,
    { reputationGoals: [{ factionId: 470, target: "exalted" }] });
  const turns = guide.steps.filter(s => s.kind === "turnin");
  expect(turns.map(s => s.questId)).toEqual([1191, 1190, 1194]);
  expect(guide.summary.reputations[0].earned).toBeGreaterThan(guide.summary.reputations[0].startingPoints!);
  expect(guide.summary.totalXp).toBe(0);
});
