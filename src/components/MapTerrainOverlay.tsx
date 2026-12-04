import { TILE_YARDS, type MapViewport } from "../core/mapViewport";
import type { ZoneMap } from "../core/types";
import coverage from "../data/map-terrain.json";

// Blend from quarter to half of a native 256px tile, while several tiles fit across the map.
const TERRAIN_FADE_START_PIXELS = 64;
const TERRAIN_FADE_END_PIXELS = 128;
const GROUP_YARDS = TILE_YARDS * coverage.tilesPerSide;
const worlds: Record<string, number[][]> = coverage.worlds;
const root = `${import.meta.env.BASE_URL}data/forever/minimap`;

interface TerrainProps {
  surface: Pick<ZoneMap, "id" | "width" | "height" | "bounds">;
  view: MapViewport;
  zoom: number;
  /** The parent translates atlas panels horizontally in the global viewBox. */
  offsetX?: number;
  /** Rendered width of the full SVG drawing in CSS pixels. */
  screenWidth?: number;
}

export function MapTerrainOverlay({ surface, view, zoom, offsetX = 0, screenWidth }: TerrainProps) {
  // The two underground capitals show the interior on their painted maps.
  if (zoom <= 1 || !surface.bounds || [947, 1455, 1458].includes(surface.id)) return null;
  const { width, height, bounds } = surface;
  const groups = worlds[bounds.map];
  const across = bounds.maxY - bounds.minY;
  const down = bounds.maxX - bounds.minX;
  if (!groups || across <= 0 || down <= 0) return null;
  const left = Math.max(0, view.x - offsetX);
  const right = Math.min(width, view.x + view.w - offsetX);
  const top = Math.max(0, view.y);
  const bottom = Math.min(height, view.y + view.h);
  if (left >= right || top >= bottom) return null;

  const scale = screenWidth && screenWidth > 0 ? screenWidth / view.w : zoom;
  const tilePixels = TILE_YARDS * width / across * scale;
  const blend = (tilePixels - TERRAIN_FADE_START_PIXELS) / (TERRAIN_FADE_END_PIXELS - TERRAIN_FADE_START_PIXELS);
  // Ease in from the overview when a small city's native tiles are already large.
  const opacity = Math.min(1, blend, (zoom - 1) * 4);
  if (opacity <= 0) return null;

  const groupWidth = GROUP_YARDS * width / across;
  const groupHeight = GROUP_YARDS * height / down;
  // On the client's 64x64 tile grid, world (north=0, west=0) is at (32,32).
  const originX = (bounds.maxY - 32 * TILE_YARDS) * width / across;
  const originY = (bounds.maxX - 32 * TILE_YARDS) * height / down;
  const images = [];
  for (const [gx, gy] of groups) {
    const x = originX + gx * groupWidth;
    const y = originY + gy * groupHeight;
    if (x >= right || x + groupWidth <= left || y >= bottom || y + groupHeight <= top) continue;
    images.push(<image key={`${gx}-${gy}`} href={`${root}/${bounds.map}/${gx}-${gy}.webp`}
      x={x} y={y} width={groupWidth} height={groupHeight} preserveAspectRatio="none" />);
  }
  if (!images.length) return null;
  return <svg className="map-terrain-overlay" width={width} height={height}
    overflow="hidden" pointerEvents="none" aria-hidden="true" opacity={opacity}>{images}</svg>;
}
