import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { parseProfile } from "./addon";
import { loadDataset } from "./data";
import { applyProfile, createProgress, defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { questLogReady } from "./questInventory";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("reads the same quest text from a WoW SavedVariables file and a pasted profile", () => {
  const text = 'First line\nTab\t"quoted" with a literal \\new and café';
  const json = JSON.stringify({ race: 6, class: 1, level: 47, questLog: [
    { questId: 600, title: "Venture Company Mining", objectives: [{ text, done: false }] },
  ] });
  const saved = "QuestRelayProfileJSON = " + JSON.stringify(json);
  expect(parseProfile(saved, world)).toEqual(parseProfile(json, world));
  expect(parseProfile(saved.replace("é", "\\195\\169"), world).questLog[0].objectives?.[0].text).toBe(text);
  expect(parseProfile(saved.replace("{", "{\\\r\n"), world)).toEqual(parseProfile(json, world));
});

async function route(ids: number[], character: CharacterProfile) {
  const quests = ids.map(id => world.questById.get(id)!);
  const data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])),
    dungeons: [], repeatables: [], mobReputation: [] };
  return planRoute(data, { character, preferences: defaultPreferences(character.level + 1) });
}

it("resolves legacy completion titles only for the matching character and stage", () => {
  for (const [race, reagent] of [[1, 17], [6, 2202]]) {
    const p = parseProfile(JSON.stringify({ race, class: 1,
      questsDone: ["Uldaman Reagent Run", "The Bloodsail Buccaneers", "Caught!", "604", 999999] }), world);
    expect(p.questsDone).toEqual([reagent, 4449, 604, 999999]);
  }
});

it("avoids accepting a possible copy of an ambiguous carried or previously completed Bloodsail quest", async () => {
  const ids = [595, 597, 599, 604, 608];
  const title = "The Bloodsail Buccaneers";
  const start = world.questById.get(595)!.start!;
  const profile = { ...emptyCharacter(6, 1, 42), zone: start.zone, x: start.x, y: start.y, source: "addon" };
  for (const fragment of [{ questLog: [{ title }] }, { questsDone: [title] }]) {
    const p = parseProfile(JSON.stringify({ ...profile, ...fragment }), world);
    const guide = await route(ids, p);
    expect(guide.steps.filter(s => s.kind === "accept" && ids.includes(s.questId!))).toEqual([]);
  }
  const current = parseProfile(JSON.stringify({ ...profile, questLog: [{ title, objectives: [
    { text: "Bloodsail Swashbuckler slain: 3/10", done: false },
  ] }] }), world);
  expect(current.questLog[0].questId).toBe(604);
  const resumed = await route(ids, current);
  expect(resumed.steps.filter(s => s.kind === "accept" && [595, 597, 599, 604].includes(s.questId!))).toEqual([]);
});

it("keeps a failed Pyrewood Ambush out of routes and synced objective completions until retaken", async () => {
  const q = world.questById.get(452)!;
  const base = { ...emptyCharacter(5, 1, 18), zone: q.zone, x: q.start!.x, y: q.start!.y };
  const row = { questId: q.id, title: q.name, objectives: [{ text: q.objectives[0].name, done: true }] };
  const fresh = await route([q.id], parseProfile(JSON.stringify(base), world));
  expect(fresh.steps.some(s => s.kind === "turnin" && s.questId === q.id)).toBe(true);
  const failed = parseProfile(JSON.stringify({ ...base, questLog: [{ ...row, failed: true }] }), world);
  expect((await route([q.id], failed)).steps.some(s => s.questId === q.id)).toBe(false);
  const objective = fresh.steps.find(s => s.objectiveRefs?.some(ref => ref.questId === q.id))!;
  expect(applyProfile(world, fresh, createProgress(fresh), failed).completed).not.toContain(objective.id);
});

it("requires the client's explicit completion flag for missing or restricted quest work", () => {
  const base = world.questById.get(617)!;
  const partial = { title: base.name, objectives: [{ text: "Akiris Reed: 10/10", done: true }] };
  for (const q of [{ ...base, routeRestriction: "Requires a live encounter" },
    { ...base, unresolvedRequirements: ["Perform an additional action"] }]) {
    expect(questLogReady(partial, q)).toBe(false);
    expect(questLogReady({ ...partial, readyForTurnIn: true }, q)).toBe(true);
  }
});

it("syncs same-name documents by item ID and same-name shackles by the named prisoner's credit", async () => {
  const player = emptyCharacter(2, 1, 22);
  const guide = await route([498], player);
  const ids = [4282, 498];
  guide.steps = ids.flatMap(id => world.questById.get(id)!.objectives.map(o => ({
    id: id + "-" + o.i, questId: id, kind: id === 498 ? "use" as const : "collect" as const,
    title: o.name!, zone: 0, zoneName: "", objectiveRefs: [{ questId: id, index: o.i, name: o.name! }],
  })));
  const questLog = ids.map(id => ({ questId: id, title: world.questById.get(id)!.name, readyForTurnIn: false,
    objectives: [{ text: id === 498 ? "Rescue Tog'thar: 1/1" : "Marshal Windsor's Lost Information: 1/1", done: true }] }));
  const sync = (bagItems?: Record<number, number>) => applyProfile(world, guide, createProgress(guide),
    { ...player, questLog, bagItems }).completed;
  expect(sync()).toEqual(["498-2"]);
  expect(sync({ 11464: 1 })).toEqual(["4282-1", "498-2"]);
});

it("syncs the current run of Chen's Empty Keg without checking off its next batch", async () => {
  const q = world.questById.get(822)!;
  const player = emptyCharacter(2, 1, 30);
  const guide = await route([q.id], player);
  const delivery = { title: q.name, questId: q.id, zone: q.zone, zoneName: "The Barrens" };
  guide.steps = [
    { ...delivery, id: "first", kind: "accept" },
    { ...delivery, id: "firstDelivery", kind: "reputation" },
    { ...delivery, id: "second", kind: "accept" },
    { ...delivery, id: "secondDelivery", kind: "reputation" },
  ];
  const old = { ...player, questsDone: [q.id] };
  const progress = createProgress(guide);
  expect(applyProfile(world, guide, progress, old).completed).toEqual([]);
  expect(applyProfile(world, guide, progress, { ...old, questLog: [{ title: q.name, questId: q.id }] }).completed).toEqual(["first"]);
});
