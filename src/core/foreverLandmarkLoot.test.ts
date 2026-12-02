import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { decodeGuide, encodeGuide } from "./addon";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it.each([[1799, 9, 405, 50, 77], [1954, 8, 405, 50, 77], [1954, 8, 405, 80, 78],
  [98246, 1, 11, 66.7, 37.7], [98246, 1, 11, 35, 20]])(
  "routes quest %i for class %i in zone %i from %s, %s to a nearby recorded source",
  async (id, cls, zone, x, y) => {
    const q = world.questById.get(id)!;
    const catalog = { ...world, quests: [q], questById: new Map([[q.id, q]]), repeatables: [], dungeons: [], mobReputation: [] };
    const level = Math.max(30, q.level + 3);
    const character = { ...emptyCharacter(1, cls, level), zone, x, y,
      questLog: [{ questId: id, title: q.name }] };
    const guide = await planRoute(catalog, { character, preferences: { ...defaultPreferences(level + 1), includeClassQuests: true } });
    const gather = guide.steps.find(s => s.kind === "collect" && s.questId === id);
    expect(gather).toBeDefined();
    expect(Math.abs(gather!.x! - x)).toBeLessThan(6);
    expect(Math.abs(gather!.y! - y)).toBeLessThan(6);
    const addon = decodeGuide(encodeGuide(guide)).steps.find(s => s.id === gather!.id)!;
    expect(addon.zone).toBe(zone);
    expect(addon.x).toBeCloseTo(gather!.x!, 1);
    expect(addon.y).toBeCloseTo(gather!.y!, 1);
  });

it("goes to a living Flutterfly with the quest swatter before collecting its dust", async () => {
  const q = world.questById.get(92683)!;
  const catalog = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(95, 1, 10), zone: 16593, x: 46.7, y: 81.95,
    bagItems: { 253666: 1 }, questLog: [{ questId: q.id, title: q.name }] };
  const guide = await planRoute(catalog, { character, preferences: defaultPreferences(11) });
  const gather = decodeGuide(encodeGuide(guide)).steps.find(s => s.questId === q.id && s.kind === "collect");
  expect(gather?.title).toMatch(/swat.*Flutterfl/i);
  expect(gather?.detail).toMatch(/ground/i);
  expect(gather?.npcId).toBe(251622);
  expect(q.objectives[0].locations.every(p => p.source === "fight" && p.zone === 16593)).toBe(true);
});

it("walks onto a confirmed ravasaur nest to summon Lar'korwi Mates for their glands", async () => {
  const q = world.questById.get(4291)!;
  const catalog = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(2, 1, 53), zone: 490, x: 60.93, y: 72.25, questLog: [{ questId: q.id, title: q.name }] };
  const guide = await planRoute(catalog, { character, preferences: defaultPreferences(54) });
  const gather = decodeGuide(encodeGuide(guide)).steps.find(s => s.questId === q.id && s.kind === "collect");
  expect(gather?.title).toMatch(/egg|nest/i);
  expect(gather?.detail).toMatch(/another nest/i);
  expect(gather?.npcId).toBe(9683);
  expect(gather?.x).toBeCloseTo(60.93, 1);
  expect(gather?.y).toBeCloseTo(72.25, 1);
  expect(q.objectives[0].locations.length).toBe(5);
  expect(q.objectives[0].locations.every(p => p.source === "fight" && p.sourceId === 9683)).toBe(true);
});
