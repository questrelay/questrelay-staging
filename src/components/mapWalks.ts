import type { Bounds, Dataset, Location } from "../core/types";
import type { MapLeg } from "../core/mapWalks";
import { terrainWorldPoint } from "../core/terrain";
export { hasMapPosition, mapLegs, stepEnd, type MapOrigin } from "../core/mapWalks";

type MapSurface = { width: number; height: number; bounds: Bounds };

export function nearbyWalkingPaths(legs: MapLeg[], index: number, terrain: Dataset["terrain"]) {
  const paths = new Map<MapLeg, Location[] | undefined>();
  // Even guides thousands of steps long only request terrain around the
  // focus. The remainder of the itinerary stays visible as schematic links.
  for (const leg of legs) {
    if (leg.walking && Math.abs(leg.stepIndex - index) <= 2) {
      paths.set(leg, terrain?.path(leg.from, leg.to));
    }
  }
  return paths;
}

export function projectWalk(
  points: Location[], dataset: Dataset, target: MapSurface, targetZone?: number,
): string[] {
  const segments: string[] = [];
  let segment: string[] = [];
  for (const point of points) {
    let x = point.x / 100, y = point.y / 100;
    if (point.zone !== targetZone) {
      const world = terrainWorldPoint(dataset.zoneById.get(point.zone), point);
      if (!world || world.map !== target.bounds.map) {
        if (segment.length > 1) segments.push(segment.join(" "));
        segment = [];
        continue;
      }
      x = (target.bounds.maxY - world.west) / (target.bounds.maxY - target.bounds.minY);
      y = (target.bounds.maxX - world.north) / (target.bounds.maxX - target.bounds.minX);
    }
    segment.push(`${+(x * target.width).toFixed(2)},${+(y * target.height).toFixed(2)}`);
  }
  if (segment.length > 1) segments.push(segment.join(" "));
  return segments;
}
