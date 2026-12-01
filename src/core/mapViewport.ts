export interface MapViewport {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MAX_MAP_ZOOM = 4;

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
  maxZoom = MAX_MAP_ZOOM,
): MapViewport {
  const w = clamp(view.w / factor, baseW / maxZoom, baseW);
  if (Math.abs(w - view.w) < 0.01) return view;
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
