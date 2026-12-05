import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SavedRouteComparison } from "../components/SavedRouteComparison";
import type { Dataset, Guide, GuideStep, ReputationResult } from "./types";
import { comparisonInputDifferences, comparisonStandings, compareStandings, compareStops, routeFigures } from "./guideComparison";
import { defaultPreferences, emptyCharacter } from "./guide";
import { restoreAddonRoute } from "./addonRoute";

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

describe("saved guide comparison", () => {
  function stop(id: string, questId: number, extra: Partial<GuideStep> = {}): GuideStep {
    return { id, questId, kind: "turnin", zone: 1, zoneName: "Dun Morogh", title: "Deliver supplies", ...extra };
  }
  it("reports only the insertion when new IDs and elapsed times shift later cards", () => {
    const a = [stop("s1", 10), stop("s2", 20)];
    const b = [stop("s1", 30), stop("s2", 10, { time: 5 }), stop("s3", 20, { time: 15 })];
    const diff = compareStops(a, b);
    expect(diff.baseline).toHaveLength(0);
    expect(diff.candidate).toMatchObject([{ position: 1, status: "Added" }]);
  });
  it("recognizes the same stop after addon export fills previously unrecorded walking geometry", () => {
    const flight: GuideStep = { id: "s1", kind: "fly", title: "Fly to Sentinel Hill", zone: 12, zoneName: "Elwynn Forest",
      flightTo: 4, x: 43, y: 65, arrival: { zone: 40, x: 56, y: 52 } };
    const prepared = { ...flight, walkPath: "1415:110,230;111,235", arrival: { ...flight.arrival!, mapID: 1436 } };
    expect(compareStops([flight], [prepared])).toEqual({ baseline: [], candidate: [] });
    expect(compareStops([prepared], [{ ...prepared, walkPath: "1415:114,220;111,235" }]).candidate[0].status).toBe("Changed");
    expect(compareStops([flight], [{ ...prepared, arrival: { ...prepared.arrival, x: 61 } }]).candidate[0].status).toBe("Changed");
  });
  it("compares repeated deliveries without guessing which occurrence disappeared", () => {
    const delivery = stop("s1", 10, { kind: "reputation", deliveryCount: 2 });
    const a = [delivery, stop("s2", 20), { ...delivery, id: "s3" }];
    const b = [delivery, stop("s2", 20)];
    const diff = compareStops(a, b);
    expect(diff.baseline.map(s => [s.position, s.status])).toEqual([[1, "Compare manually"], [3, "Compare manually"]]);
    expect(diff.candidate.map(s => s.status)).toEqual(["Compare manually"]);
    expect(compareStops(a, a)).toEqual({ baseline: [], candidate: [] });
  });
  it("recognizes relative order and compares all objectives at a shared camp", () => {
    const refs = [{ questId: 10, index: 1 }, { questId: 11, index: 2 }];
    const camp = stop("s1", 10, { kind: "collect", objectiveRefs: refs });
    const turnIn = stop("s2", 10);
    const diff = compareStops([camp, turnIn], [turnIn, { ...camp, objectiveRefs: [...refs].reverse() }]);
    expect(diff.baseline.map(s => s.status)).toEqual(["Order changed", "Order changed"]);
    expect(compareStops([camp], [{ ...camp, objectiveRefs: [refs[0]] }]).candidate[0].status).toBe("Added");
  });
  it("retains goals with missing results and counts each recorded hand-in in a delivery", () => {
    const prefs = defaultPreferences(60);
    prefs.reputationGoals = [{ factionId: 68, target: "revered" }, { factionId: 369, target: "honored" }];
    prefs.dungeons = [1, 2];
    prefs.mandatoryDungeons = [1];
    const guide = { preferences: prefs, character: emptyCharacter(6, 1),
      steps: [stop("s1", 10), stop("s2", 20, { kind: "reputation", deliveryCount: 4 }),
        stop("s3", 22, { kind: "dungeon", dungeonId: 2 })],
      summary: { reputations: [result(68, 12000, { target: "revered", targetPoints: 21000 })] } } as Guide;
    expect(routeFigures(guide)).toMatchObject({ turnIns: 5, mandatory: [{ id: 1, visited: false }],
      optional: [{ id: 2, visited: true }], reputations: [
        { factionId: 68, target: "revered", shortfall: 9000 }, { factionId: 369, target: "honored", shortfall: null }] });
  });
  it("keeps unknown planning results distinct from zero in snapshotless addon imports", () => {
    const { guide } = restoreAddonRoute({ name: "Older route", startLevel: 10, targetLevel: 16, steps: [stop("s1", 10)] });
    expect(routeFigures(guide)).toMatchObject({ minutes: null, xp: null, finishLevel: null, turnIns: 1,
      mandatory: null, optional: null, reputations: null });
    expect(routeFigures({ ...guide, summary: { ...guide.summary, estimatedMinutes: 46 } }).minutes).toBe(46);
  });
  it("flags different selected targets even when the two routes finish with equal standing", () => {
    const base = { character: emptyCharacter(), preferences: defaultPreferences(60), steps: [], summary: {} } as unknown as Guide;
    function route(target: "honored" | "revered") {
      return { ...base, preferences: { ...base.preferences, reputationGoals: [{ factionId: 68, target }] },
        summary: { ...base.summary, reputations: [result(68, 12000, { target, targetPoints: target === "honored" ? 9000 : 21000,
          reached: target === "honored" })] } };
    }
    const a = route("honored"), b = route("revered");
    expect(comparisonInputDifferences(a, b)).toEqual(["Selected goals or route preferences differ."]);
    expect(routeFigures(a).reputations?.[0].shortfall).toBe(0);
    expect(routeFigures(b).reputations?.[0].shortfall).toBe(9000);
  });
  it("keeps recorded faction changes visible when an unrelated selected faction has no result", () => {
    const { guide } = restoreAddonRoute({ name: "Other route", startLevel: 10, targetLevel: 16, steps: [stop("s1", 10)] });
    const base = { ...guide, generationOptionsUnavailable: undefined, preferences: { ...guide.preferences,
      reputationGoals: [{ factionId: 68, target: "honored" as const }, { factionId: 369, target: "honored" as const }] } };
    const makeResult = (id: number, points: number) => result(id, points, { startingPoints: 0, sources: [
      { key: "quest/12", name: "A Royal Errand", points }], target: "honored", targetPoints: 9000 });
    const saved = { ...base, summary: { ...base.summary, reputations: [makeResult(68, 100), makeResult(369, 200)] } };
    const candidate = { ...base, summary: { ...base.summary, reputations: [makeResult(68, 150)] } };
    const data = { ...dataset, meta: { ...dataset.meta, races: [], classes: [] }, factionById: new Map() };
    const view = renderToStaticMarkup(createElement(SavedRouteComparison, { dataset: data, saved, candidate }));
    expect(view).toContain("+50 rep");
    expect(view).toContain("Result unavailable");
    expect(view).not.toContain("Goal removed");
  });
  it("reports differing recorded world data and identifies a guide without that provenance", () => {
    const base = { character: emptyCharacter(), preferences: defaultPreferences(60), steps: [], summary: {} } as unknown as Guide;
    const recorded = { ...base, replayRecipe: { dataVersion: "1", dataBuiltAt: "2026-12-01" } as Guide["replayRecipe"] };
    const updated = { ...recorded, replayRecipe: { ...recorded.replayRecipe!, dataBuiltAt: "2026-12-02" } };
    expect(comparisonInputDifferences(recorded, updated)).toContain("The guides used different world data.");
    expect(comparisonInputDifferences(recorded, base)).toContain("The world data version is recorded for only one guide.");
  });
});
