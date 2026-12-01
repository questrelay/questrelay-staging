import { beforeAll, expect, it, vi } from "vitest";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";
import { fetchForeverFixture } from "../../tests/foreverFixture";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("identifies six PvP wins separately from uncertain objectives", () => {
  for (let id = 98903; id <= 98908; id++) {
    expect(data.questById.get(id)).toMatchObject({
      routeRestriction: expect.stringMatching(/battleground/i),
      objectives: [expect.objectContaining({ text: "Win in Darkspear Islands", locations: [] })],
    });
    expect(data.questById.get(id)?.unresolvedRequirements).toBeUndefined();
  }
  expect(data.questById.get(94559)?.routeRestriction).toMatch(/unused/i);
  expect(data.questById.get(1174)?.objectives[0]).toMatchObject({ target: 5768, type: "item", locations: [] });
  expect(data.questById.get(1174)?.unresolvedRequirements).toBeUndefined();
});

it("sends only a rogue on C's job to pick a logger's pocket before the instant exchange at Veenix", async () => {
  const q = data.questById.get(78270)!;
  expect(q).toMatchObject({ activeParent: 78261, classes: 8, xp: 0, rewardItems: [{ id: 210186, count: 1, choice: false }] });
  const world = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], mobReputation: [], repeatables: [] };
  async function steps(cls: number, hasJob: boolean, workOrders = 0) {
    const character = { ...emptyCharacter(1, cls, 23), zone: 406, x: 65, y: 50, bagItems: { 210187: workOrders },
      questLog: hasJob ? [{ questId: 78261, title: "The Horn of Xelthos" }] : [] };
    const guide = await planRoute(world, { character, preferences: defaultPreferences(24) });
    return guide.steps.filter(s => s.questId === q.id);
  }
  const work = await steps(4, true);
  expect(work.map(s => s.kind)).toEqual(["collect", "turnin"]);
  expect(work[0]).toMatchObject({ title: expect.stringMatching(/pickpocket.*logger/i), npcId: 3989,
    shoppingItem: expect.objectContaining({ id: 210187, bagTarget: 1 }) });
  expect(work[1].detail).toMatch(/Veenix/);
  expect((await steps(4, true, 1)).map(s => s.kind)).toEqual(["turnin"]);
  expect(await steps(4, false)).toEqual([]);
  expect(await steps(1, true)).toEqual([]);
});
