import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { questMaterialCosts } from "./questInventory";
import type { CharacterProfile, Dataset } from "./types";

let catalog: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { catalog = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function errands(ids: number[], race: number, level: number, character: Partial<CharacterProfile>) {
  const quests = ids.map(id => catalog.questById.get(id)!);
  const data = { ...catalog, quests, questById: new Map(quests.map(q => [q.id, q])), dungeons: [], repeatables: [], mobReputation: [] };
  const start = quests[0].start!;
  return (await planRoute(data, { character: { ...emptyCharacter(race, 1, level), zone: start.zone!, x: start.x!, y: start.y!,
    ...character }, preferences: defaultPreferences(level + 1) })).steps.filter(s => s.questId != null);
}

it.each([[8, 7628, 2, 3], [123, 2223, 1, 10], [819, 4926, 2, 15]])(
  "requires the supplied parcel for held courier %i and consumes one copy", async (id, parcel, race, level) => {
    const quest = catalog.questById.get(id)!;
    const held = [{ questId: id, title: quest.name, readyForTurnIn: false }];
    expect((await errands([id], race, level, { questLog: held, bagItems: {} })).map(s => s.kind)).toEqual([]);
    expect((await errands([id], race, level, { questLog: held })).map(s => s.kind)).toEqual([]);
    const unrelated = [{ questId: id, title: quest.name, objectives: [{ text: "Conversation complete", done: true }] }];
    expect((await errands([id], race, level, { questLog: unrelated })).map(s => s.kind)).toEqual([]);
    expect(questMaterialCosts(quest).get(parcel)).toBe(1);
    expect((await errands([id], race, level, { questLog: held, bagItems: { [parcel]: 1 } })).map(s => s.kind)).toContain("turnin");
    expect((await errands([id], race, level, { questLog: [{ ...held[0], readyForTurnIn: true }], bagItems: {} }))
      .map(s => s.kind)).toContain("turnin");
    const fresh = await errands([id], race, level, { bagItems: quest.sourceItem ? { [quest.sourceItem]: 1 } : {} });
    expect(fresh.map(s => s.kind)).toEqual(["accept", "turnin"]);
    expect(fresh[0].sourceItem).toBe(quest.sourceItem || undefined);
  });

it("does not deliver the same parcel twice when two active errands use it", async () => {
  const ids = [94, 248];
  const held = ids.map(id => ({ questId: id, title: catalog.questById.get(id)!.name, readyForTurnIn: false }));
  const one = await errands(ids, 1, 20, { questLog: held, bagItems: { 1083: 1 } });
  expect(one.filter(s => s.kind === "turnin")).toHaveLength(1);
});
