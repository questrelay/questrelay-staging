import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset, Quest } from "./types";
import { parseProfile } from "./addon";

let catalog: Dataset;
let commanderQuest: Quest;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    catalog = await loadDataset();
    commanderQuest = catalog.questById.get(95773)!;
  } finally {
    vi.unstubAllGlobals();
  }
});

function run(quest: Quest, unlocked: boolean, profile: Partial<CharacterProfile> = {}) {
  const dataset = { ...catalog, quests: [quest], questById: new Map([[quest.id, quest]]),
    repeatables: [], mobReputation: [], dungeons: [] };
  return planRoute(dataset, {
    character: { name: "Traveler", source: "addon", race: 6, class: 1, level: 48, xp: 0,
      zone: 405, x: 20, y: 50, hearth: "Booty Bay", professions: [], questsDone: [], questLog: [],
      flightPoints: { known: unlocked ? [18, 20] : [18], unavailable: unlocked ? [] : [20] },
      reputations: [{ id: 530, name: "Darkspear Trolls", value: 2990, standing: 4, min: 0, max: 3000 }], ...profile },
    preferences: { ...defaultPreferences(48), targetLevel: 48, dungeons: [], mandatoryDungeons: [],
      reputationGoals: [{ factionId: 530, target: "friendly" }] },
  });
}

it("respects a synced hearthstone cooldown until it expires, including time since sync", async () => {
  const updatedAt = new Date().toISOString();
  const snapshot = parseProfile(JSON.stringify({ race: 6, class: 1, hearth: "Booty Bay", bagItems: { 6948: 1 },
    updatedAt, hearthCooldownSeconds: 1800 }), catalog);
  const profile = { updatedAt, hearthCooldownSeconds: snapshot.hearthCooldownSeconds, bagItems: snapshot.bagItems };
  const blocked = await run(commanderQuest, true, profile);
  expect(blocked.steps[0].kind).not.toBe("hearth");
  expect(blocked.steps.some(s => s.kind === "turnin" && s.questId === commanderQuest.id)).toBe(true);
  const old = new Date(Date.now() - 31 * 60_000).toISOString();
  expect((await run(commanderQuest, true, { ...profile, updatedAt: old })).steps[0].kind).toBe("hearth");
});

it("requires a carried hearthstone or an earlier visit to bind at an inn", async () => {
  const { steps } = await run(commanderQuest, true, { bagItems: {} });
  expect(steps[0].kind).not.toBe("hearth");
  const firstCast = steps.findIndex(s => s.title.startsWith("Hearth to"));
  if (firstCast >= 0) expect(steps.slice(0, firstCast).some(s => s.title.startsWith("Set hearthstone"))).toBe(true);
});

it("includes the faster onward flight when a long journey is replaced by a hearth", async () => {
  const { steps, summary } = await run(commanderQuest, true);
  expect(steps.slice(0, 3).map(s => s.kind)).toEqual(["hearth", "fly", "accept"]);
  expect(steps[1]).toMatchObject({ zone: 33, flightTo: 20, walkFrom: { zone: 33, x: 27.04, y: 77.31 } });
  expect(steps[2].time).toBeCloseTo(0.5 + 0.3 + 1 + 1.693 + 0.3 + 0.2);
  expect(summary.estimatedMinutes).toBeCloseTo(steps.at(-1)!.time!);
  expect(new Set(steps.map(s => s.id)).size).toBe(steps.length);
});

it("does not use a landing until the later quest step that discovers it", async () => {
  const ratchet = catalog.flightById.get(80)!;
  const end = { ...commanderQuest.end!, zone: ratchet.zone, x: ratchet.x, y: ratchet.y, locations: [ratchet] };
  const { steps } = await run({ ...commanderQuest, id: 900001, objectives: [], end }, false);
  expect(steps.slice(0, 2).map(s => s.kind)).toEqual(["hearth", "accept"]);
  expect(steps.findIndex(s => s.kind === "talk" && s.flightTo === 20)).toBeGreaterThan(1);
});
