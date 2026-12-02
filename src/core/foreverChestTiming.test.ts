import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset, Location } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

function route(dataset: Dataset, id: number, start: Location, bagItems: Record<number, number> = {}) {
  const q = dataset.questById.get(id)!;
  const scope = { ...dataset, quests: [q], questById: new Map([[id, q]]),
    dungeons: [], dungeonById: new Map(), mobReputation: [], repeatables: [] };
  const character = { ...emptyCharacter(1, 1, q.level), ...start, source: "addon" as const,
    bagItems, questLog: [{ questId: id, title: q.name, readyForTurnIn: false }] };
  return planRoute(scope, { character, preferences: defaultPreferences(q.level + 1) }, { background: true });
}

it("caps the three Assorted Parts farms separately, and can choose a nearby vendor over a depleted box", async () => {
  const [westfall, north] = world.objects[19019].locations;
  const [south] = world.objects[19020].locations;
  expect(westfall.chestRespawn).toEqual({ slots: 2, seconds: 300, pooled: true });
  expect(north.chestRespawn).toEqual({ slots: 1, seconds: 300, pooled: true });
  expect(south.chestRespawn).toEqual({ slots: 3, seconds: 300, pooled: true });
  const collect = async (p: Location) => (await route(world, 174, p)).steps.find(s => s.kind === "collect" && s.questId === 174);
  expect((await collect(westfall))?.title).toMatch(/Buy Bronze Tube from Herble Baubbletump/);
  expect((await collect(north))?.title).toMatch(/Buy Bronze Tube from Gagsprocket/);
  expect(await collect(south)).toMatchObject({ x: south.x, y: south.y, detail: expect.stringMatching(/search the nearby spawn sites/i) });
});

it("waits once for Clara's second apple at the single tree while an already-held apple removes the wait", async () => {
  const tree = world.objects[142076], [pin] = tree.locations;
  expect(pin.chestRespawn).toEqual({ slots: 1, seconds: 10 });
  const legacy = { ...world, objects: { ...world.objects, [tree.id]: { ...tree, locations: [{ ...pin, chestRespawn: undefined }] } } };
  for (const held of [0, 1]) {
    const bags = { 4306: 3, 8683: held };
    const priced = await route(world, 2746, pin, bags);
    const unpriced = await route(legacy, 2746, pin, bags);
    expect(priced.steps.find(s => s.kind === "collect" && s.questId === 2746)).toMatchObject({ x: pin.x, y: pin.y });
    expect(priced.summary.estimatedMinutes - unpriced.summary.estimatedMinutes).toBeCloseTo(held ? 0 : 10 / 60, 8);
  }
});

it("keeps fishing pools and multi-open mining nodes outside one-use chest timing", () => {
  expect(world.objects[2055]).toMatchObject({ name: "Copper Vein", gathering: [186, 1] });
  for (const id of [180712, 2055, 175404]) {
    expect(world.objects[id].locations.some(p => p.chestRespawn)).toBe(false);
  }
});
