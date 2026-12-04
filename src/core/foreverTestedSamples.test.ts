import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { applyProfile, createProgress, defaultPreferences, emptyCharacter } from "./guide";
import { decodeGuide, encodeGuide } from "./addon";
import { planRoute } from "./planner";
import type { Dataset, Guide, GuideStep } from "./types";

let world: Dataset;

beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); }
  finally { vi.unstubAllGlobals(); }
});

it.each([[4293, 4661, 15103, 12234, "red"], [4294, 4561, 15102, 12236, "green"]] as const)(
  "opens the tested sample in the bags before leaving to farm for %i", async (parent, helper, box, result, color) => {
    const quests = [parent, helper].map(id => world.questById.get(id)!);
    const scope = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
    const character = { ...emptyCharacter(6, 1, 55), zone: 1497, x: 47.8, y: 73.5,
      questLog: [{ questId: parent, title: quests[0].name }], bagItems: { [result]: 4, [box]: 1 } };
    const route = await planRoute(scope, { character, preferences: defaultPreferences(56) });
    const steps = decodeGuide(encodeGuide(route)).steps;
    const open = steps.findIndex(s => s.kind === "use" && s.questId === parent && s.sourceItem === box);
    expect(open).toBeGreaterThanOrEqual(0);
    expect(steps[open].title).toContain(world.items[box].name);
    expect(steps.findIndex(s => s.kind === "transport" || s.kind === "fly")).toBeGreaterThan(open);
    const farm = steps.find(s => s.questId === parent && s.shoppingItem);
    expect(farm?.shoppingItem?.bagTarget).toBe(4); // The unopened box can contain only junk.
    expect(steps.find(s => s.questId === parent && s.kind === "collect" && !s.shoppingItem)?.detail).toContain(color + " bowl");
    expect(steps.some(s => s.questId === helper)).toBe(false);
    const progress = { ...createProgress(route), currentStepId: steps[open].id, completed: steps.slice(0, open).map(s => s.id) };
    const synced = (amount: number) => applyProfile(scope, route, progress, { ...character,
      source: "addon", bagItems: { [result]: amount }, questLog: [{ questId: parent, title: quests[0].name }] });
    expect(synced(5).currentStepId).toBe(steps.find(s => s.questId === parent && s.kind === "turnin")?.id);
    expect(synced(4).completed).not.toContain(farm!.id);
    const pending = applyProfile(scope, route, progress, { ...character, source: "addon", questLog: [
      { questId: parent, title: quests[0].name, readyForTurnIn: true },
    ] });
    expect(pending.currentStepId).toBe(steps[open].id);
    expect(pending.completed).not.toContain(farm!.id);
    const remote = applyProfile(scope, route, progress, { ...character, source: "addon", zone: farm!.zone,
      bagItems: { [result]: 5 } });
    const returnTrip = steps.slice(steps.indexOf(farm!) + 1).find(s => ["fly", "transport", "hearth", "travel"].includes(s.kind));
    expect(returnTrip).toBeDefined();
    expect(remote.completed).toContain(farm!.id);
    expect(remote.currentStepId).toBe(returnTrip!.id);
  });

it("keeps a Shadow Hold disguise pending when only quest-log credit is known", () => {
  const character = { ...emptyCharacter(1, 9, 60), zone: 361 };
  const steps: GuideStep[] = [7623, 7624, 7625].map((questId, index) => ({
    id: String(questId), kind: "use", title: "Drink a Shadowy Potion", sourceItem: 18802,
    zone: 361, zoneName: "Felwood", questId, questName: world.questById.get(questId)!.name,
    ...(index === 0 ? { objectiveRefs: [{ questId, index: 1 }] } : {}),
  }));
  const guide = { id: "shadow-hold", character, steps } as Guide;
  const progress = createProgress(guide);
  const readyLog = steps.map(s => ({ questId: s.questId!, title: s.questName!, readyForTurnIn: true }));
  const ready = { ...character, questLog: readyLog, bagItems: { 18802: 2, 18719: 1, 18687: 1 } };
  expect(applyProfile(world, guide, progress, ready).completed).toEqual([]);
  expect(applyProfile(world, guide, { ...progress, completed: ["7623"] }, ready).completed).toEqual(["7623"]);
  const handedIn = applyProfile(world, guide, progress, { ...ready, questsDone: [7623] });
  expect(handedIn.completed).toEqual(["7623"]);
  expect(handedIn.currentStepId).toBe("7624");
});
