import { describe, expect, it } from "vitest";
import type { Dataset, Guide, GuideStep, ReputationResult } from "./types";
import { comparisonStandings, compareStandings } from "./guideComparison";

const dataset = { meta: {}, repeatables: [], questById: new Map([[12, {
  id: 12, name: "A Royal Errand", reputationRewards: [{ faction: 68, amount: 350 }],
}]]) } as unknown as Dataset;
const quest = { kind: "turnin", questId: 12, questName: "A Royal Errand" } as GuideStep;
function result(id: number, earned: number, extra: Partial<ReputationResult> = {}): ReputationResult {
  return { factionId: id, name: id === 68 ? "Undercity" : "Gadgetzan", earned, target: "exalted", targetPoints: 42000,
    standing: "honored", reached: earned >= 42000, ...extra };
}
function side(results: ReputationResult[], steps: GuideStep[] = []) {
  return comparisonStandings(dataset, { character: { race: 6, class: 1 }, steps, summary: { reputations: results } } as Guide);
}

describe("reputation comparison", () => {
  it("separates the character's opening standing from changed rewards and cancels identical sources", () => {
    const kept = { key: "farm/33/30/89", name: "Stranglethorn Vale (30, 89)", points: 200 };
    const before = result(68, 950, { startingPoints: 400, sources: [kept, { key: "quest/12", name: quest.questName!, points: 350 }] });
    const after = result(68, 725, { startingPoints: 500, sources: [kept, { key: "delivery/8", name: "Cloth", points: 25 }] });
    const [row] = compareStandings(side([before]), side([after]));
    expect(row.delta).toBe(-225);
    expect(Object.fromEntries(row.changes.map(c => [c.key, c.delta]))).toEqual({ start: 100, "quest/12": -350, "delivery/8": 25 });
    expect(row.changes.reduce((sum, change) => sum + change.delta, 0)).toBe(row.delta);
  });
  it("identifies a skipped quest from an older save and leaves the unrecorded balance explicit", () => {
    const [row] = compareStandings(side([result(68, 370)], [quest]), side([result(68, 0, { startingPoints: 0, sources: [] })]));
    expect(row.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: "quest/12", delta: -350, estimated: true }),
      expect.objectContaining({ key: "unrecorded", delta: -20 }),
    ]));
  });
  it("marks added and removed goals without assigning a zero standing to the missing route", () => {
    const rows = compareStandings(side([result(68, 3000)]), side([result(369, 3500)]));
    expect(rows.find(r => r.factionId === 369)).toMatchObject({ delta: null, saved: undefined });
    expect(rows.find(r => r.factionId === 68)).toMatchObject({ delta: null, next: undefined });
  });
  it("does not invent a source change between two identically named old Dire Maul deliveries", () => {
    const rewards = [{ faction: 68, amount: 350 }];
    const data = { ...dataset, repeatables: [
      { id: 5525, name: "Free Knot!", schedule: "once", rewards },
      { id: 7429, name: "Free Knot!", schedule: "repeatable", rewards },
    ] } as Dataset;
    const old = comparisonStandings(data, { character: { race: 6, class: 1 }, summary: { reputations: [result(68, 350)] },
      steps: [{ kind: "reputation", title: "Turn in Free Knot!", reputationFarm: { faction: 68, gain: 350 } }] } as Guide);
    const [row] = compareStandings(old, side([result(68, 350, { startingPoints: 0, sources: [
      { key: "quest/5525", name: "Free Knot!", points: 350 },
    ] })]));
    expect(row.changes).toEqual([]);
  });
});
