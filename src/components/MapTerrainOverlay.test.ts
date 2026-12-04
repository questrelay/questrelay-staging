import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MapTerrainOverlay } from "./MapTerrainOverlay";

const span = 8 * 1600 / 3;
// World origin is the NW corner of image 8-8. The fixture spans two images
// on both axes, with east and south represented by decreasing world coords.
const surface = { id: 1434, width: 1000, height: 1000,
  bounds: { map: 0, maxX: 0, minX: -span, maxY: 0, minY: -span } };
const props = { surface, view: { x: 400, y: 600, w: 200, h: 200 }, zoom: 5, screenWidth: 1280 };
const render = (override: Partial<typeof props> & {offsetX?: number} = {}) =>
  renderToStaticMarkup(createElement(MapTerrainOverlay, { ...props, ...override }));

describe("native outdoor map imagery", () => {
  it("draws only visible groups at their projected world coordinates", () => {
    const svg = render();
    expect(svg.match(/<image /g)).toHaveLength(2);
    expect(svg).toMatch(/0\/8-9\.webp" x="0" y="500" width="500" height="500"/);
    expect(svg).toMatch(/0\/9-9\.webp" x="500" y="500" width="500" height="500"/);
    expect(svg).toContain('opacity="1"');
  });

  it("keeps the surface coordinates local to each translated atlas panel", () => {
    expect(render({ offsetX: 1020, view: { ...props.view, x: 1420 } })).toBe(render());
    expect(render({ offsetX: 1020 })).toBe("");
  });

  it("shows outdoor terrain at scales that fit several thousand yards on screen", () => {
    // In this viewport a tile spans 5/8 of the rendered width.
    const atTileSize = (pixels: number) => render({ screenWidth: pixels * 8 / 5 });
    expect(atTileSize(64)).toBe("");
    expect(atTileSize(96)).toContain('opacity="0.5"');
    expect(atTileSize(128)).toContain('opacity="1"');
  });

  it("keeps the overview, interiors and unmapped locations on the painted map", () => {
    expect(render({ zoom: 1 })).toBe("");
    expect(render({ surface: { ...surface, id: 1455 } })).toBe("");
    expect(render({ surface: { ...surface, id: 1458 } })).toBe("");
    expect(render({ surface: { ...surface, bounds: { ...surface.bounds, map: 30 } } })).toBe("");
    expect(render({ surface: { ...surface, bounds: {
      map: 0, maxX: 32000, minX: 32000 - span, maxY: 32000, minY: 32000 - span,
    } } })).toBe("");
  });
});
