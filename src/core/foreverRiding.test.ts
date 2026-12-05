import { decodeGuide, encodeGuide } from "./addon";
import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

const chains = [
  [97018, 97017, 4772, 1261], [97074, 95511, 4753, 4730], [97170, 97045, 4732, 384],
  [97188, 97046, 7954, 7955], [97194, 96994, 4752, 3362], [97200, 96989, 7953, 7952],
  [97203, 96997, 4773, 4731], [97204, 96982, 3690, 3685], [97205, 96996, 265756, 265756],
];
it.each(chains)("maps riding quest %i to the trainer and the mount stables", (id, mount, trainer, keeper) => {
  const training = world.questById.get(id)!;
  const choosing = world.questById.get(mount)!;
  expect(training?.start?.id).toBe(trainer);
  expect(training.end?.id).toBe(keeper);
  expect(training.xp).toBe(0);
  expect(training.objectives).toHaveLength(1);
  expect(training.objectives[0].locations[0].zone).toBe(training.start!.zone);
  expect(choosing.start?.id).toBe(keeper);
  expect(choosing.end?.id).toBe(keeper);
  expect(choosing.objectives.length).toBeGreaterThan(2);
  expect(choosing.objectives.every(o => o.locations.some(p => p.zone === choosing.zone))).toBe(true);
  expect(choosing.rewardItems.every(i => i.choice && i.count === 1)).toBe(true);
  expect(choosing.rewardItems.length).toBeGreaterThan(2);
});

async function trollRoute(profile: Partial<CharacterProfile>) {
  const ids = [97200, 96989];
  const quests = world.quests.filter(q => ids.includes(q.id));
  const catalog = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(8, 1, 40), zone: 14, x: 55, y: 75, ...profile };
  const guide = await planRoute(catalog, { character, preferences: { ...defaultPreferences(41), reputationGoals: [{ factionId: 530, target: "exalted" }] } });
  const exported = decodeGuide(encodeGuide(guide)).steps;
  for (const step of guide.steps.filter(s => s.ridingFee != null)) {
    expect(exported.find(s => s.id === step.id)?.routePaymentCopper).toBe(step.ridingFee);
  }
  return guide.steps.filter(s => ids.includes(s.questId ?? 0));
}
it("charges for Apprentice Riding once and awards the racial mount separately", async () => {
  const honored = [{ id: 530, name: "Darkspear Trolls", standing: 6, value: 9000, min: 9000, max: 21000 }];
  expect(await trollRoute({ moneyCopper: 899999, reputations: honored })).toHaveLength(0);
  expect(await trollRoute({ moneyCopper: 999999 })).toHaveLength(0);
  for (const [moneyCopper, reputations, fee] of [[900000, honored, "90 gold"], [1000000, [], "100 gold"]] as const) {
    const steps = await trollRoute({ moneyCopper, reputations: [...reputations] });
    expect(steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([97200, 96989]);
    const training = steps.filter(s => s.title.includes("Train Apprentice Riding"));
    expect(training).toHaveLength(1);
    expect(training[0].detail).toContain(fee);
    expect(training[0].trainerLesson).toEqual({ trainerId: 7953, spellId: 33388 });
  }
});
it.each([33388, 33391])("accepts an already trained rider with spell %i and no cash", async spell => {
  const steps = await trollRoute({ knownSpells: [spell], moneyCopper: 0 });
  expect(steps.some(s => s.title.includes("Train Apprentice Riding"))).toBe(false);
  expect(steps.some(s => s.questId === 96989 && s.kind === "turnin")).toBe(true);
});

it("uses live turn-in credit and old racial mount completions without charging again", async () => {
  const ready = await trollRoute({ moneyCopper: 0, questLog: [{ questId: 97200, title: "Learning to Ride", readyForTurnIn: true }] });
  expect(ready.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([97200, 96989]);
  const mounted = await trollRoute({ moneyCopper: 0, questsDone: [96989] });
  expect(mounted.some(s => s.kind === "turnin" && s.questId === 97200)).toBe(true);
  for (const steps of [ready, mounted]) expect(steps.some(s => s.ridingFee != null)).toBe(false);
});

it("reserves class mount gold and lets a returning warlock learn by summoning the Felsteed", async () => {
  expect(await trollRoute({ class: 9, moneyCopper: 1000000 })).toHaveLength(0);
  const recovered = await trollRoute({ class: 9, moneyCopper: 0, questsDone: [4490], knownSpells: [5784] });
  expect(recovered.some(s => s.title.includes("Summon your Felsteed") && s.ridingFee === 0)).toBe(true);
  expect(recovered.every(s => !s.trainerLesson)).toBe(true);
});
