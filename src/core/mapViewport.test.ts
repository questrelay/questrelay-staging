import { describe, expect, it } from "vitest";
import { panMapViewport, zoomMapViewport } from "./mapViewport";

const baseW = 2024;
const baseH = 700;
const full = { x: 0, y: 0, w: baseW, h: baseH };

describe("map viewport", () => {
  it("zooms around the centre of the viewport", () => {
    const view = zoomMapViewport(full, baseW, baseH, 2);
    expect(view.w).toBeCloseTo(1012, 3);
    expect(view.h).toBeCloseTo(350, 3);
    expect(view.x).toBeCloseTo(506, 3);
    expect(view.y).toBeCloseTo(175, 3);
  });

  it("keeps the point under the cursor fixed at the map edge", () => {
    const view = zoomMapViewport(full, baseW, baseH, 2, 1, 1);
    expect(view.x).toBeCloseTo(1012, 3);
    expect(view.y).toBeCloseTo(350, 3);
  });

  it("caps zoom at four times and refuses to zoom out past 100%", () => {
    let view = full;
    for (let i = 0; i < 20; i += 1) view = zoomMapViewport(view, baseW, baseH, 2);
    expect(view.w).toBeCloseTo(baseW / 4, 3);
    expect(zoomMapViewport(full, baseW, baseH, 0.5)).toBe(full);
  });

  it("pans in screen pixels and clamps to the map", () => {
    const zoomed = zoomMapViewport(full, baseW, baseH, 2);
    const panned = panMapViewport(zoomed, baseW, baseH, 100, 50, 1012, 350);
    expect(panned.x).toBeCloseTo(406, 3);
    expect(panned.y).toBeCloseTo(125, 3);
    expect(panned.w).toBe(zoomed.w);
    expect(panMapViewport(zoomed, baseW, baseH, 5000, 5000, 1012, 350).x).toBe(0);
    expect(panMapViewport(zoomed, baseW, baseH, -5000, -5000, 1012, 350).x).toBeCloseTo(1012, 3);
  });
});
