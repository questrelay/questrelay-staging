import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AtlasMap, ZoneMap } from "./MapView";
import { stepEnd } from "../core/mapWalks";
import type { CharacterProfile, Dataset, GuideStep, Location } from "../core/types";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { clearDatasetCache, loadDataset } from "../core/data";

const bounds = { map: 0, minX: 0, maxX: 100, minY: 0, maxY: 100 };
const zone = { id: 3, name: "West", map: { parent: 1415, width: 800, height: 600, file: "west.webp", bounds } };
const east = { id: 4, name: "East", map: { ...zone.map, file: "east.webp", bounds: { ...bounds, minY: -100, maxY: 0 } } };
const path = vi.fn<(from: Location, to: Location) => Location[] | undefined>();
const dataset = {
  zoneById: new Map([[3, zone], [4, east]]), zones: [zone, east], terrain: { path },
  meta: { continents: [{ id: 1415, width: 1000, height: 500, file: "continent.webp", bounds: { ...bounds, minY: -100 } }] },
};
let activeDataset: typeof dataset | Dataset = dataset;
vi.mock("../state", () => ({ useApp: () => ({ dataset: activeDataset }) }));

const point = (zone: number, x: number, y: number): Location => ({ zone, x, y });
const step = (id: string, at: Location, fields?: Partial<GuideStep>): GuideStep =>
  ({ id, kind: "talk", title: id, zoneName: String(at.zone), ...at, ...fields });
const draw = (steps: GuideStep[], id: string) =>
  renderToStaticMarkup(createElement(ZoneMap, { zoneId: 3, steps, activeStepId: id }));

describe("terrain on the guide maps", () => {
  beforeEach(() => { path.mockReset(); });

  it("places the character at its saved coordinates on both the atlas and zone map", () => {
    const profile: CharacterProfile = { ...point(4, 10, 60), name: "Traveler", race: 1, class: 1, level: 10,
      xp: 0, questsDone: [], questLog: [], professions: [], source: "addon" };
    const steps = [step("camp", point(4, 90, 20))];
    const atlas = renderToStaticMarkup(createElement(AtlasMap, { steps, profile }));
    expect(atlas).toMatch(/class="you-here" transform="translate\(550, 300\) scale\(1\)"><g><circle r=/);
    const zone = renderToStaticMarkup(createElement(ZoneMap, { zoneId: 4, steps, profile }));
    expect(zone).toMatch(/transform="translate\(80, 360\) scale\(1\)" class="you-here"/);

    const unknown = renderToStaticMarkup(createElement(AtlasMap, { steps, profile: { ...profile, x: undefined } }));
    expect(unknown).toContain("Last known zone · East");
  });

  it("draws a Skyborne guide on the real Zephras Isle map and carries its visit into the mainland itinerary", async () => {
    vi.stubGlobal("fetch", fetchForeverFixture);
    try {
      activeDataset = await loadDataset();
      const start = point(16593, 43.44, 24.79), camp = point(16593, 46.14, 27.03);
      const kill = step("Infestation Investigation", camp, { kind: "kill", walkFrom: start });
      const island = renderToStaticMarkup(createElement(AtlasMap, { steps: [kill] }));
      expect(island).toContain("2521.webp");
      expect(island).toContain("Start · Zephras Isle");
      expect(island).toContain("Finish · Zephras Isle");
      expect(island).toMatch(/<polyline [^>]*class="walking-path"/);
      expect(island).not.toContain("Your route will be drawn here");

      const boat = step("Mainland passage", camp, { kind: "transport", arrival: point(14, 51.1, 41.3) });
      const mixed = renderToStaticMarkup(createElement(AtlasMap, { steps: [kill, boat], activeStepId: boat.id }));
      expect(mixed).toContain("Start · Zephras Isle");
      expect(mixed).toContain("Finish · Durotar");
      expect(mixed).not.toContain("<line ");
    } finally {
      activeDataset = dataset;
      clearDatasetCache();
      vi.unstubAllGlobals();
    }
  });

  it("keeps a moving escort off the map between the pickup and the hand-in", () => {
    const escort: GuideStep = { id: "escort", kind: "explore", title: "Follow the prisoner", zone: 3, zoneName: "West" };
    const steps = [step("cage", point(3, 24, 13)), escort, step("wharf", point(3, 26, 74))];
    const svg = draw(steps, "escort");
    expect(stepEnd(escort)).toBeUndefined();
    expect(svg.match(/class="map-pin/g)).toHaveLength(2);
    expect(svg).not.toContain("<line ");
    expect(path).not.toHaveBeenCalled();
  });

  it("draws a cross-zone detour from the guide's actual starting point on both maps", () => {
    const from = point(3, 40, 20);
    const to = point(4, 10, 60);
    const steps = [step("pass", to, { kind: "travel", walkFrom: from })];
    path.mockReturnValue([from, point(3, 70, 90), to]);
    const svg = draw(steps, "pass");
    expect(svg).toMatch(/<polyline [^>]*points="320,120 560,540 880,360"/);
    const atlas = renderToStaticMarkup(createElement(AtlasMap, { steps, activeStepId: "pass" }));
    expect(atlas).toMatch(/<polyline [^>]*points="200,100 350,450 550,300"/);
    expect(atlas).toContain("Start · West");
  });

  it("draws boarding and landing walks independently without routing the ride or a hearth cast", () => {
    const origin = point(3, 5, 20);
    const board = point(3, 10, 30);
    const landing = point(3, 70, 30);
    const end = point(3, 80, 60);
    path.mockImplementation((from, to) => [from, point(3, from.x, to.y), to]);
    const svg = draw([
      step("boat", board, { kind: "transport", walkFrom: origin, arrival: landing, journeyDestination: end }),
      step("home", point(3, 95, 50), { kind: "hearth" }),
    ], "boat");
    expect(svg.match(/<polyline [^>]*points="([^"]+)"/g)?.map(line => line.match(/points="([^"]+)"/)?.[1]))
      .toEqual(["40,120 40,180 80,180", "560,180 560,360 640,360"]);
    expect(svg).not.toContain("<line ");
  });

  it("keeps the step pins when the selected walking path is unavailable", () => {
    path.mockReturnValue(undefined);
    const svg = draw([step("pass", point(3, 10, 40), { walkFrom: point(3, 50, 30) })], "pass");
    expect(svg).toContain("Ground path unavailable");
    expect(svg).toContain("translate(80, 240)");
    expect(svg).not.toContain("<polyline ");
  });

  it.each([true, false])("highlights the landing trail once on either card (explicit approach %s)", explicit => {
    const station = point(3, 70, 30), contact = point(3, 80, 60);
    const steps = [
      step("taxi", point(3, 10, 30), { kind: "fly", arrival: station, journeyDestination: contact }),
      step("quest", contact, explicit ? { walkFrom: station } : {}),
    ];
    path.mockImplementation((from, to) => [from, point(3, from.x, to.y), to]);
    for (const selected of steps) {
      path.mockClear();
      const svg = draw(steps, selected.id);
      expect(svg.match(/class="walking-path"/g)).toHaveLength(1);
      expect(svg).toContain("Selected ground path");
      expect(path).toHaveBeenCalledTimes(1);
    }
    path.mockReturnValue(undefined);
    expect(draw(steps, "quest")).toContain("Ground path unavailable");
  });

  it("uses stored travel minutes for old guides and never invents a start at a missing pin", () => {
    path.mockImplementation((from, to) => [from, point(3, from.x, to.y), to]);
    const svg = draw([
      step("unmapped", point(0, 50, 50)),
      step("after gap", point(3, 33, 25), { travelMinutes: 1 }),
      step("old walk", point(3, 20, 30), { travelMinutes: 2 }),
    ], "old walk");
    expect(svg.match(/<polyline /g)).toHaveLength(1);
    expect(svg).toMatch(/<polyline [^>]*points="264,150 264,180 160,180"/);
  });

  it("limits terrain searches around the focused step in a long guide", () => {
    path.mockImplementation((from, to) => [from, point(3, from.x, to.y), to]);
    const steps = Array.from({ length: 2000 }, (_, i) => step(String(i), point(3, 1 + i % 70, 40), { travelMinutes: 1 }));
    const svg = draw(steps, "1000");
    expect(svg).toMatch(/<polyline [^>]*points="160,240 160,240 168,240"/);
    expect(path.mock.calls.length).toBeLessThanOrEqual(10);
  });

  it("shows local walking paths when inspecting a zone away from the current step", () => {
    path.mockImplementation((from, to) => [from, point(from.zone, from.x, to.y), to]);
    const steps = [
      ...Array.from({ length: 12 }, (_, index) => step(String(index), point(4, index + 1, 15))),
      step("local camp", point(3, 40, 10), { walkFrom: point(3, 30, 20) }),
    ];
    expect(draw(steps, "1")).toMatch(/<polyline [^>]*points="240,120 240,60 320,60"/);
  });

  it("leaves a gap for manual transfers and inferred walks inside old dungeon guides", () => {
    path.mockImplementation((from, to) => [from, to]);
    const svg = draw([
      step("start", point(3, 30, 40)),
      step("manual", point(3, 70, 80), { kind: "travel", manualTransfer: true }),
      step("interior", point(3, 50, 10), { detail: "Inside Shadowfang Keep · Speak to the prisoner", travelMinutes: 2 }),
      step("exit", point(3, 50, 11), { travelMinutes: 2 }),
    ], "manual");
    expect(svg).not.toContain("<polyline ");
    expect(svg).not.toContain("<line ");
  });

  it("keeps a ramp between two floors that share map coordinates", () => {
    const from = { ...point(3, 40, 20), z: 10 };
    const to = { ...point(3, 40, 20), z: 40 };
    path.mockReturnValue([from, point(3, 80, 50), to]);
    expect(draw([step("upper deck", to, { walkFrom: from })], "upper deck"))
      .toMatch(/<polyline [^>]*points="320,120 640,300 320,120"/);
  });
});
