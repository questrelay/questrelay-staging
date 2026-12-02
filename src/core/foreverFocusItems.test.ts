import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { decodeGuide, encodeGuide } from "./addon";
import { emptyCharacter, defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function replay(id: number, race: number, level: number, profile: Partial<CharacterProfile> = {}) {
  const q = world.questById.get(id)!;
  const data = { ...world, quests: [q], questById: new Map([[id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(race, 1, level), zone: q.start!.zone!, x: q.start!.x!, y: q.start!.y!,
    questsDone: [...q.preAny, ...q.preAll], ...profile };
  const guide = await planRoute(data, { character, preferences: defaultPreferences(Math.min(60, level + 1)) });
  return decodeGuide(encodeGuide(guide)).steps.filter(s => s.questId === id);
}

it("shows the supplied phial and its moonwell in the exported night elf route", async () => {
  const steps = await replay(921, 4, 5);
  expect(steps.find(s => s.title.includes("Shadowglen Moonwell"))).toMatchObject({
    title: "Fill the Crystal Phial at the Shadowglen Moonwell", zone: 141, x: 59.95, y: 33.05,
    objectiveRefs: [{ questId: 921, index: 1, name: "Filled Crystal Phial" }],
  });
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("places four Sentinel Owls with the supplied pendant and resumes only the unfinished locations", async () => {
  const id = 98067;
  const steps = await replay(id, 4, 11);
  const placements = steps.filter(s => s.kind === "use");
  expect(placements.map(s => s.title).sort()).toEqual([
    "Place a Sentinel Owl at the Cenarion Hold depths entrance", "Place a Sentinel Owl at the City Gate",
    "Place a Sentinel Owl at the Craftsman's Terrace Inn", "Place a Sentinel Owl at the Darnassus Bank",
  ]);
  expect(placements.every(s => s.zone === 1657 && !s.xp)).toBe(true);
  const entry = { title: "Eyes of the Sentinels", questId: id, objectives: [
    { text: "City Gate: 1/1", done: true }, { text: "Craftsman's Terrace Inn: 0/1", done: false },
  ] };
  const carried = await replay(id, 4, 11, { questLog: [entry], bagItems: { 279378: 1 } });
  expect(carried.filter(s => s.kind === "use")).toHaveLength(3);
  expect(carried.some(s => s.title.includes("City Gate"))).toBe(false);
  expect((await replay(id, 4, 11, { questLog: [entry], bagItems: {} })).some(s => s.kind === "turnin")).toBe(false);
});

it("visits the secluded house before examining the dead turncoat without farming quest credit NPCs", async () => {
  const steps = await replay(92643, 4, 14);
  const actions = steps.filter(s => s.objectiveRefs?.length);
  expect(actions.map(s => [s.kind, s.zone, s.x, s.y])).toEqual([
    ["explore", 16593, 56.16, 60.59], ["use", 16593, 56.04, 58.77],
  ]);
  expect(actions.every(s => !s.xp && !s.title.includes("KILL CREDIT"))).toBe(true);
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it.each([[5801, 1], [5802, 2]])("prepares two Thorium Bars before using the mold for quest %i", async (id, race) => {
  const q = world.questById.get(id)!;
  const log = { questLog: [{ title: q.name, questId: id, readyForTurnIn: false }] };
  const steps = await replay(id, race, 58, { ...log, bagItems: { 14644: 1, 12359: 1 } });
  const material = steps.findIndex(s => s.shoppingItem?.id === 12359);
  expect(material, JSON.stringify(steps.map(s => [s.kind, s.title, s.shoppingItem]))).toBeGreaterThanOrEqual(0);
  expect(steps[material].shoppingItem?.bagTarget).toBe(2);
  const forge = steps.findIndex(s => s.title.includes("Skeleton Key Mold"));
  expect(forge).toBeGreaterThan(material);
  expect(steps[forge]).toMatchObject({ zone: 490, x: 48.86, y: 47.01 });
  expect(steps.at(-1)?.kind).toBe("turnin");
  expect((await replay(id, race, 58, { ...log, bagItems: { 12359: 2 } })).some(s => s.kind === "turnin")).toBe(false);
  expect((await replay(id, race, 58, { ...log, bagItems: { 14645: 1 } })).map(s => s.kind)).toContain("turnin");
});

it("opens Cuely's box once and fills each numbered vial at its own tide pool", async () => {
  const steps = await replay(3568, 2, 52);
  const open = steps.filter(s => s.title === "Open Box of Empty Vials");
  expect(open).toHaveLength(1);
  expect(open[0].shoppingItem).toEqual({ id: 10687, bagTarget: 1 });
  const fills = steps.filter(s => s.title.startsWith("Fill Empty Vial"));
  expect(fills.map(s => [s.objectiveRefs?.[0].index, s.zone, s.x, s.y])).toEqual([
    [1, 16, 47.98, 61.03], [2, 16, 47.84, 51.39], [3, 16, 48.65, 48.5], [4, 16, 47.39, 46.2],
  ]);
  expect(steps.indexOf(open[0])).toBeLessThan(steps.indexOf(fills[0]));
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("resumes an opened box with mixed empty and filled vials, and detects a missing vial", async () => {
  const log = { questLog: [{ title: "Seeping Corruption", questId: 3568, readyForTurnIn: false }] };
  const bags = { 10691: 1, 10692: 1, 10689: 1, 10690: 1 };
  const resumed = await replay(3568, 2, 52, { ...log, bagItems: bags });
  expect(resumed.some(s => s.title.startsWith("Open"))).toBe(false);
  expect(resumed.filter(s => s.title.startsWith("Fill Empty Vial")).map(s => s.objectiveRefs?.[0].index)).toEqual([3, 4]);
  expect(resumed.at(-1)?.kind).toBe("turnin");
  const missing = await replay(3568, 2, 52, { ...log, bagItems: { ...bags, 10690: 0 } });
  expect(missing.some(s => s.kind === "turnin")).toBe(false);
});
