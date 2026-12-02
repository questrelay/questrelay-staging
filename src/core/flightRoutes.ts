import type { Dataset, FlightKnowledge, FlightPoint, FlightTransport } from "./types";
import { terrainTravelMinutes, worldDistance } from "./data";

/** Legacy taxi APIs supply localized names. A name only identifies a station
 * when it matches exactly one entry in the character's faction network. */
export function normalizeFlightKnowledge(raw: unknown, points: FlightPoint[], factionMask: number): FlightKnowledge | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const observed = raw as { known?: unknown; unavailable?: unknown; unavailableFrom?: unknown };
  const eligible = points.filter(point => point.id > 0 && ((point.factionMask ?? 3) & factionMask) !== 0);
  const resolve = (value: unknown) => {
    if (typeof value === "number") return eligible.find(p => p.id === value)?.id;
    if (typeof value !== "string" || !value.trim()) return undefined;
    const name = value.trim().toLowerCase();
    const matches = eligible.filter(p => p.name.toLowerCase() === name || p.name.split(",")[0].trim().toLowerCase() === name);
    return matches.length === 1 ? matches[0].id : undefined;
  };
  const ids = (values: unknown): Set<number> => {
    const result = new Set<number>();
    if (!Array.isArray(values)) return result;
    for (const value of values) {
      const id = resolve(value);
      if (id !== undefined) result.add(id);
    }
    return result;
  };
  const known = ids(observed.known);
  const unavailable = ids(observed.unavailable);
  for (const id of known) unavailable.delete(id);
  if (!known.size && !unavailable.size) return undefined;
  const result: FlightKnowledge = { known: [...known].sort((a, b) => a - b), unavailable: [...unavailable].sort((a, b) => a - b) };
  if (Array.isArray(observed.unavailableFrom)) {
    for (const pair of observed.unavailableFrom) {
      if (!Array.isArray(pair)) continue;
      const from = resolve(pair[0]), to = resolve(pair[1]);
      if (from && to && from !== to && known.has(from) && known.has(to)) (result.unavailableFrom ??= []).push([from, to]);
    }
  }
  return result;
}

interface TravelLeg {
  from: FlightPoint;
  to: FlightPoint;
  kind: "taxi" | FlightTransport["kind"];
  minutes: number;
  usesGroundMount?: boolean;
}

interface StationPath {
  minutes: number;
  lastLeg?: TravelLeg;
  legs?: TravelLeg[];
}

type FlightNetwork = Pick<Dataset, "flightById" | "flightEdges" | "flightTransports" | "terrain" | "groundMountBonus"> &
  Partial<Pick<Dataset, "zoneById">>;

/** Each variation uses the same faction-filtered network. Search once per
 * departure station, including unreachable destinations, and reuse the legs. */
export class FlightRoutes {
  private readonly trees = new Map<number, Map<number, StationPath>>();
  private discoveries?: Map<number, WeakRef<FlightRoutes>>;
  readonly unavailable: ReadonlySet<number>;
  private readonly known?: ReadonlySet<number>;
  private readonly blocked = new Map<number, Set<number>>();

  constructor(private readonly dataset: FlightNetwork, knowledge?: FlightKnowledge) {
    this.known = knowledge && new Set(knowledge.known);
    this.unavailable = new Set(knowledge?.unavailable?.filter(id => !this.known?.has(id)));
    for (const [from, to] of knowledge?.unavailableFrom ?? []) {
      const stops = this.blocked.get(from) ?? new Set<number>();
      stops.add(to);
      this.blocked.set(from, stops);
    }
  }

  canBook(from: number, to: number): boolean {
    return !this.unavailable.has(to) && !this.blocked.get(from)?.has(to);
  }

  get restricted(): boolean { return this.unavailable.size > 0 || this.blocked.size > 0; }

  unobserved(id: number): boolean {
    return this.known != null && !this.known.has(id) && !this.unavailable.has(id);
  }

  /** New route state for a physical visit. Other search branches retain their own graph. */
  discover(id: number): FlightRoutes {
    if (!this.unavailable.has(id)) return this;
    const cached = this.discoveries?.get(id)?.deref();
    if (cached) return cached;
    const network = new FlightRoutes(this.dataset, {
      known: [...(this.known ?? []), id],
      unavailable: [...this.unavailable].filter(other => other !== id),
      unavailableFrom: [...this.blocked].flatMap(([from, stops]) => [...stops].map((to): [number, number] => [from, to])),
    });
    // Reuse branches that discover the same stop without retaining speculative networks.
    (this.discoveries ??= new Map()).set(id, new WeakRef(network));
    return network;
  }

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
      const relax = (toId: number, kind: TravelLeg["kind"], duration: number, usesGroundMount = false) => {
        const minutes = currentMinutes + duration;
        if (minutes >= (best.get(toId)?.minutes ?? Infinity)) return;
        const to = this.dataset.flightById.get(toId);
        if (to) best.set(toId, { minutes, lastLeg: { from, to, kind, minutes: duration, ...(usesGroundMount && { usesGroundMount }) } });
      };
      // Keep catalog order for equal-cost routes, including taxi before transport.
      for (const edge of this.dataset.flightEdges.get(current) ?? []) {
        if (!this.canBook(current, edge.to)) continue;
        let minutes = edge.rideMinutes;
        if (minutes == null || !Number.isFinite(minutes) || minutes <= 0) {
          // Older catalogs lack the taxi path. Estimate from station positions
          // when available; a fare does not measure flight duration.
          const to = this.dataset.flightById.get(edge.to);
          const zones = this.dataset.zoneById;
          const yards = zones && to ? worldDistance({ zoneById: zones }, from, to) : undefined;
          minutes = Math.max(1.5, (yards ?? 0) / (30 * 60));
        }
        relax(edge.to, "taxi", minutes);
      }
      for (const edge of this.dataset.flightTransports.get(current) ?? []) {
        if (edge.kind === "walk") {
          const to = this.dataset.flightById.get(edge.to);
          const yards = to && this.dataset.terrain?.distance(from, to);
          if (to && yards !== undefined && Number.isFinite(yards)) {
            const duration = terrainTravelMinutes(this.dataset, from, to, yards);
            relax(edge.to, "walk", duration, duration < yards / 420);
          }
        } else {
          relax(edge.to, edge.kind, edge.minutes);
        }
      }
    }
  }
}
