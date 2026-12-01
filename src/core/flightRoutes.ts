import type { Dataset, FlightPoint } from "./types";

interface TravelLeg {
  from: FlightPoint;
  to: FlightPoint;
  kind: "taxi" | "boat" | "zeppelin" | "tram";
  minutes: number;
}

interface StationPath {
  minutes: number;
  lastLeg?: TravelLeg;
  legs?: TravelLeg[];
}

/** Each variation uses the same faction-filtered network. Search once per
 * departure station, including unreachable destinations, and reuse the legs. */
export class FlightRoutes {
  private readonly trees = new Map<number, Map<number, StationPath>>();

  constructor(private readonly dataset: Pick<Dataset, "flightById" | "flightEdges" | "flightTransports">) {}

  path(fromId: number, toId: number): readonly TravelLeg[] | null {
    if (fromId === toId) return null;
    let tree = this.trees.get(fromId);
    if (!tree) {
      tree = this.shortestPaths(fromId);
      this.trees.set(fromId, tree);
    }
    const destination = tree.get(toId);
    if (!destination) return null;
    if (!destination.legs) {
      const legs: TravelLeg[] = [];
      let leg = destination.lastLeg;
      while (leg) {
        legs.push(leg);
        leg = tree.get(leg.from.id)?.lastLeg;
      }
      destination.legs = legs.reverse();
    }
    return destination.legs;
  }

  private shortestPaths(fromId: number): Map<number, StationPath> {
    const best = new Map<number, StationPath>([[fromId, { minutes: 0 }]]);
    const visited = new Set<number>();
    for (;;) {
      let current: number | undefined;
      let currentMinutes = Infinity;
      for (const [id, entry] of best) {
        if (visited.has(id) || entry.minutes >= currentMinutes) continue;
        current = id;
        currentMinutes = entry.minutes;
      }
      if (current == null) return best;
      visited.add(current);
      const from = this.dataset.flightById.get(current);
      if (!from) continue;
      const relax = (toId: number, kind: TravelLeg["kind"], duration: number) => {
        const minutes = currentMinutes + duration;
        if (minutes >= (best.get(toId)?.minutes ?? Infinity)) return;
        const to = this.dataset.flightById.get(toId);
        if (to) best.set(toId, { minutes, lastLeg: { from, to, kind, minutes: duration } });
      };
      // Keep catalog order for equal-cost routes, including taxi before transport.
      for (const edge of this.dataset.flightEdges.get(current) ?? []) {
        relax(edge.to, "taxi", Math.max(1.5, edge.cost / 100));
      }
      for (const edge of this.dataset.flightTransports.get(current) ?? []) {
        relax(edge.to, edge.kind, edge.minutes);
      }
    }
  }
}
