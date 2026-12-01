import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ZoneMap } from "./MapView";
import type { CharacterProfile, GuideStep } from "../core/types";

vi.mock("../state", () => ({
  useApp: () => ({ dataset: { zoneById: new Map([
    [3, { name: "Badlands", map: { file: "map.webp", width: 800, height: 600 } }],
  ]) } }),
}));

function step(id: string, zone: number, x: number, y: number): GuideStep {
  return { id, zone, x, y, kind: "accept", title: id, zoneName: String(zone) };
}

describe("zone map overlay", () => {
  it("plots route pins and player percentages from the top-left of the native map", () => {
    const profile: CharacterProfile = { name: "Tester", race: 1, class: 1, level: 5, xp: 0,
      questsDone: [], questLog: [], professions: [], source: "manual", zone: 3, x: 75, y: 20 };
    const svg = renderToStaticMarkup(createElement(ZoneMap, {
      zoneId: 3, steps: [step("north", 3, 25, 10)], profile, fill: true,
    }));
    expect(svg).toContain('viewBox="0 0 800 600"');
    expect(svg).not.toContain('preserveAspectRatio="none"');
    expect(svg).toContain("translate(200, 60)");
    expect(svg).toContain("translate(600, 120)");
  });

  it("connects consecutive stops on the same visit and paints the focused number above overlapping pins", () => {
    const svg = renderToStaticMarkup(createElement(ZoneMap, {
      zoneId: 3, activeStepId: "first", steps: [
        step("first", 3, 12, 10), step("second", 3, 22, 20), step("other-zone", 4, 5, 5),
        { ...step("board", 3, 65, 35), kind: "fly", arrival: { zone: 4, x: 60, y: 25 } },
        step("return", 3, 12, 10),
      ],
    }));
    expect(svg.match(/<line /g)).toHaveLength(1);
    expect(svg).toMatch(/<line [^>]*x1="96" y1="60" x2="176" y2="120"/);
    expect(svg.match(/text-anchor="middle">\d+<\/text>/g)?.map(text => text.match(/>(\d+)</)?.[1]))
      .toEqual(["2", "3", "4", "1"]);
  });

  it("numbers preview pins by their absolute route position across zone changes", () => {
    const steps = [
      step("left", 3, 10, 10), step("elsewhere", 4, 10, 10), step("returned", 3, 10, 10),
    ];
    const svg = renderToStaticMarkup(createElement(ZoneMap, {
      zoneId: 3, steps, activeStepId: "left", stepOffset: 999, onStepSelect: vi.fn(),
    }));
    expect(svg.match(/text-anchor="middle">(\d+)<\/text>/g)).toEqual([
      'text-anchor="middle">1002</text>', 'text-anchor="middle">1000</text>',
    ]);
    expect(svg).not.toContain("<line ");
    expect(svg).toContain('data-step-id="returned"');
    expect(svg).not.toContain('data-step-id="elsewhere"');
    const radii = [...svg.matchAll(/<circle r="(\d+)"/g)].map(match => Number(match[1]));
    expect(radii).toHaveLength(2);
    expect(Math.min(...radii)).toBeGreaterThanOrEqual(16);
  });

  it("retains local, noninteractive pins unless preview numbering and selection are requested", () => {
    const steps = [step("elsewhere", 4, 10, 10), step("local", 3, 10, 10)];
    const render = (stepOffset?: number) =>
      renderToStaticMarkup(createElement(ZoneMap, { zoneId: 3, steps, stepOffset }));
    expect(render()).toContain('text-anchor="middle">1</text>');
    expect(render(0)).toContain('text-anchor="middle">2</text>');
    expect(render(0)).not.toContain('data-step-id=');
  });
});
