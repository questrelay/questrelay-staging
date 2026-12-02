import type { Bounds, Dataset, Location } from "../core/types";
import type { MapLeg } from "../core/mapWalks";
import { terrainWorldPoint } from "../core/terrain";
export { hasMapPosition, mapLegs, stepEnd, type MapOrigin } from "../core/mapWalks";

type MapSurface = { width: number; height: number; bounds: Bounds };

export function projectPoint(point: Location, dataset: Dataset, target: MapSurface, targetZone?: number): [number, number] | undefined {
  if (point.zone === targetZone) return [point.x / 100 * target.width, point.y / 100 * target.height];
  const world = terrainWorldPoint(dataset.zoneById.get(point.zone), point);
  if (!world || world.map !== target.bounds.map) return;
  return [
    (target.bounds.maxY - world.west) / (target.bounds.maxY - target.bounds.minY) * target.width,
    (target.bounds.maxX - world.north) / (target.bounds.maxX - target.bounds.minX) * target.height,
  ];
}

export function nearbyWalkingPaths(legs: MapLeg[], index: number, terrain: Dataset["terrain"]) {
  const paths = new Map<MapLeg, Location[] | undefined>();
  // Even guides thousands of steps long only request terrain around the
  // focus. The remainder of the itinerary stays visible as schematic links.
  for (const leg of legs) {
    if (leg.walking && index >= leg.stepIndex - 2 && index <= (leg.followingStepIndex ?? leg.stepIndex) + 2) {
      paths.set(leg, terrain?.path(leg.from, leg.to));
    }
  }
  return paths;
}

export function activeWalkingLeg(leg: MapLeg, index: number) {
  return leg.stepIndex === index || leg.followingStepIndex === index;
}

export function projectWalk(
  points: Location[], dataset: Dataset, target: MapSurface, targetZone?: number,
): string[] {
  const segments: string[] = [];
  let segment: string[] = [];
  for (const point of points) {
    const projected = projectPoint(point, dataset, target, targetZone);
    if (!projected) {
      if (segment.length > 1) segments.push(segment.join(" "));
      segment = [];
      continue;
    }
    segment.push(`${+projected[0].toFixed(2)},${+projected[1].toFixed(2)}`);
  }
  if (segment.length > 1) segments.push(segment.join(" "));
  return segments;
}
