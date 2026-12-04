import type { Bounds, Zone } from "./types";

export interface MapViewport {
  x: number;
  y: number;
  w: number;
  h: number;
}

// MapUtils One Map (1.10.0): each wheel notch multiplies the scale by 1.22.
export const MAP_ZOOM_STEP = 1.22;
export const ZONE_ZOOM_FLOOR = 6;
export const CONTINENT_ZOOM_FLOOR = 12;

// At the installed terrain fade threshold a 533⅓-yard tile occupies 800 px.
// MapUtils leaves another 15% of magnification beyond that threshold.
export const TILE_YARDS = 1600 / 3;
const MAPUTILS_FULL_TERRAIN_PIXELS = 800;
const MAX_TILE_PIXELS = MAPUTILS_FULL_TERRAIN_PIXELS * 1.15;

export function zoneZoomLimit(worldWidthYards: number, fittedWidthPixels: number): number {
  if (!Number.isFinite(worldWidthYards) || !(fittedWidthPixels > 0)) return ZONE_ZOOM_FLOOR;
  return Math.max(ZONE_ZOOM_FLOOR, MAX_TILE_PIXELS * worldWidthYards / (TILE_YARDS * fittedWidthPixels));
}

interface AtlasPanel {
  id: number;
  offset: number;
  width: number;
  height: number;
  bounds: Bounds;
}

function insidePolygon(points: readonly [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** x and y are coordinates on the full atlas artwork, including panel offsets. */
export function atlasZoomLimit(
  panels: readonly AtlasPanel[],
  zones: readonly Pick<Zone, "map">[],
  atlasWidth: number,
  atlasHeight: number,
  fittedWidthPixels: number,
  x: number,
  y: number,
): number {
  const panel = panels.find(p => x >= p.offset && x <= p.offset + p.width && y >= 0 && y <= p.height) ?? panels[0];
  if (!panel || panel.width <= 0 || panel.height <= 0 || atlasWidth <= 0 || atlasHeight <= 0) return CONTINENT_ZOOM_FLOOR;
  const panelFit = Math.min(atlasWidth / panel.width, atlasHeight / panel.height);
  const worldWidth = panel.bounds.maxY - panel.bounds.minY;
  const worldHeight = panel.bounds.maxX - panel.bounds.minX;
  const detail = zoneZoomLimit(worldWidth, fittedWidthPixels * panel.width / atlasWidth);
  if (zones.some(({ map }) => map?.id === panel.id)) return Math.max(panelFit * ZONE_ZOOM_FLOOR, detail);

  let limit = panelFit * CONTINENT_ZOOM_FLOOR;
  if (worldWidth <= 0 || worldHeight <= 0) return limit;
  const panelX = x - panel.offset;
  const worldY = panel.bounds.maxY - panelX / panel.width * worldWidth;
  const worldX = panel.bounds.maxX - y / panel.height * worldHeight;
  for (const { map } of zones) {
    if (!map || map.parent !== panel.id || map.bounds.map !== panel.bounds.map) continue;
    const { minX, maxX, minY, maxY } = map.bounds;
    if (worldX < minX || worldX > maxX || worldY < minY || worldY > maxY) continue;
    if (map.shape?.length && !map.shape.some(p => insidePolygon(p, panelX, y))) continue;
    const zoneWidth = panel.width * (maxY - minY) / worldWidth;
    const zoneHeight = panel.height * (maxX - minX) / worldHeight;
    if (zoneWidth <= 0 || zoneHeight <= 0) continue;
    const zoneFit = Math.min(atlasWidth / zoneWidth, atlasHeight / zoneHeight);
    limit = Math.max(limit, zoneFit * ZONE_ZOOM_FLOOR, detail);
  }
  return limit;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Zoom about a point in the viewport (0..1 on each axis). The point under the
 * cursor stays put, which is what makes wheel zoom feel like the WoW map.
 */
export function zoomMapViewport(
  view: MapViewport,
  baseW: number,
  baseH: number,
  factor: number,
  px = 0.5,
  py = 0.5,
  maxZoom = ZONE_ZOOM_FLOOR,
): MapViewport {
  if (!(factor > 0)) return view;
  // Moving the cursor or panning can select a shallower limit. Preserve the
  // current level on zoom-in and allow each zoom-out step to reduce it normally.
  const minWidth = Math.min(view.w, baseW / Math.max(1, maxZoom));
  const w = clamp(view.w / factor, minWidth, baseW);
  if (w === view.w) return view;
  const h = w * (baseH / baseW);
  const focusX = view.x + px * view.w;
  const focusY = view.y + py * view.h;
  return {
    x: clamp(focusX - px * w, 0, Math.max(0, baseW - w)),
    y: clamp(focusY - py * h, 0, Math.max(0, baseH - h)),
    w,
    h,
  };
}

/** Pan by a screen-pixel delta, clamped to the map bounds. */
export function panMapViewport(
  view: MapViewport,
  baseW: number,
  baseH: number,
  dxPixels: number,
  dyPixels: number,
  rectW: number,
  rectH: number,
): MapViewport {
  return {
    x: clamp(view.x - dxPixels * (view.w / Math.max(1, rectW)), 0, Math.max(0, baseW - view.w)),
    y: clamp(view.y - dyPixels * (view.h / Math.max(1, rectH)), 0, Math.max(0, baseH - view.h)),
    w: view.w,
    h: view.h,
  };
}
