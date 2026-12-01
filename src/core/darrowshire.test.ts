import { fetchForeverFixture } from "../../tests/foreverFixture";
import { beforeAll, expect, it, vi } from "vitest";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const world = await loadDataset();
    const quests = world.quests.filter(q => [5149, 5152, 5153, 5154, 5210, 5181].includes(q.id));
    data = { ...world, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  } finally { vi.unstubAllGlobals(); }
});

function route(bagItems: Record<number, number>, world = data) {
  return planRoute(world, {
    character: { ...emptyCharacter(1, 2, 60), zone: 139, bagItems },
    preferences: { ...defaultPreferences(60), reputationGoals: [{ factionId: 529, target: "exalted" }] },
  });
}

it.each([
  [{}, [12886, 12887, 12888], true],
  [{ 12887: 1 }, [12886, 12888], true],
  [{ 12886: 1, 12887: 1, 12888: 1 }, [], true],
  [{ 12885: 1 }, [], false],
] as [Record<number, number>, number[], boolean][])("uses the Darrowshire pieces already carried in %j", async (bags, needed, assemble) => {
  const guide = await route(bags);
  const steps = decodeGuide(encodeGuide(guide)).steps.filter(s => s.questId === 5149);
  const collections = steps.filter(s => s.kind === "collect");
  expect(collections.map(s => s.shoppingItem?.id)).toEqual(needed);
  for (const step of collections) {
    const sources = data.items[step.shoppingItem!.id].sources.flatMap(source => source.locations ?? []);
    expect(sources).toHaveLength(2);
    expect(sources.some(point => point.zone === 139 && point.x === step.x && point.y === step.y)).toBe(true);
  }
  const assembly = steps.filter(s => s.kind === "use");
  expect(assembly).toHaveLength(assemble ? 1 : 0);
  if (assemble) expect(assembly[0].objectiveRefs).toEqual([{ questId: 5149, index: 1, name: "Pamela's Doll" }]);
  expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([5149, 5152, 5153, 5154, 5210, 5181]);
});

it("spends assembled pieces once and preserves spare pieces when turning in a finished doll", async () => {
  const doll = data.questById.get(5149)!;
  const second = { ...doll, id: 1000001, preAll: [5149], reputationRewards: [{ faction: 529, amount: 1 }] };
  const quests = [doll, second];
  const world = { ...data, quests, questById: new Map(quests.map(q => [q.id, q])) };
  const pieces = { 12886: 1, 12887: 1, 12888: 1 };
  const collect = (bags: Record<number, number>) => route(bags, world).then(guide =>
    guide.steps.filter(s => s.questId === second.id && s.kind === "collect").map(s => s.shoppingItem?.id));
  expect(await collect(pieces)).toEqual([12886, 12887, 12888]);
  expect(await collect({ ...pieces, 12885: 1 })).toEqual([]);
});
