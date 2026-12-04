import { describe, expect, it } from "vitest";
import { atlasZoomLimit, panMapViewport, zoneZoomLimit, zoomMapViewport } from "./mapViewport";
import type { ZoneMap } from "./types";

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

  it("matches MapUtils' fitted zone floor and outdoor tile magnification", () => {
    expect(zoneZoomLimit(3200, 600)).toBeCloseTo(9.2);
    expect(zoneZoomLimit(3200, 300)).toBeCloseTo(18.4);
    expect(zoneZoomLimit(400, 800)).toBe(6);
    expect(zoneZoomLimit(3200, 0)).toBe(6);
  });

  it("uses the continent ceiling over the sea and the fitted zone ceiling over a small child zone", () => {
    const bounds = { map: 0, minX: 0, maxX: 10000, minY: 0, maxY: 10000 };
    const continent = { id: 1415, offset: 0, width: 1000, height: 1000, bounds };
    const child: ZoneMap = { id: 100, parent: 1415, file: "", width: 1000, height: 1000,
      bounds: { map: 0, minX: 4000, maxX: 5000, minY: 4000, maxY: 5000 },
      shape: [[[500, 500], [600, 500], [500, 600]]] };
    const limitAt = (x: number, y: number) => atlasZoomLimit([continent], [{ map: child }], 1000, 1000, 500, x, y);
    expect(limitAt(250, 250)).toBe(12);
    expect(limitAt(525, 525)).toBeCloseTo(60);
    expect(limitAt(590, 590)).toBe(12);
    const standalone = { ...continent, id: child.id, bounds: child.bounds };
    expect(atlasZoomLimit([standalone], [{ map: child }], 1000, 1000, 500, 500, 500)).toBe(6);
  });

  it("stops at the supplied cap without jumping when the pointer moves into a shallower map", () => {
    const deep = zoomMapViewport(full, baseW, baseH, 100, .25, .75, 12);
    expect(deep.w).toBeCloseTo(baseW / 12);
    expect(deep.x + .25 * deep.w).toBeCloseTo(.25 * baseW);
    expect(deep.y + .75 * deep.h).toBeCloseTo(.75 * baseH);
    expect(zoomMapViewport(deep, baseW, baseH, 2, .5, .5, 6)).toEqual(deep);
    expect(zoomMapViewport(deep, baseW, baseH, 1 / 1.22, .5, .5, 6).w).toBeCloseTo(deep.w * 1.22);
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
