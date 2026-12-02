import type { Dataset, FlightKnowledge, FlightPoint, FlightTransport } from "./types";
import { terrainTravelMinutes, worldDistance } from "./data";

/** Legacy taxi APIs supply localized names. A name only identifies a station
 * when it matches exactly one entry in the character's faction network. */
export function normalizeFlightKnowledge(raw: unknown, points: FlightPoint[], factionMask: number): FlightKnowledge | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const observed = raw as Record<string, unknown>;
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
  for (const field of ["unavailableFrom", "availableFrom"] as const) {
    const pairs = observed[field];
    if (!Array.isArray(pairs)) continue;
    for (const pair of pairs) {
      if (!Array.isArray(pair)) continue;
      const from = resolve(pair[0]), to = resolve(pair[1]);
      if (from && to && from !== to && known.has(from) && known.has(to)) (result[field] ??= []).push([from, to]);
    }
  }
  return result;
}

interface TravelLeg {
  from: FlightPoint;
  to: FlightPoint;
  kind: "taxi" | "druid flight" | FlightTransport["kind"];
  minutes: number;
  usesGroundMount?: boolean;
  /** Undiscounted copper for this taxi edge. Older catalogs can lack a quote. */
  fareCopper?: number;
}

interface StationPath {
  minutes: number;
  fare: number;
  lastLeg?: TravelLeg;
  legs?: TravelLeg[];
}

interface FareOption {
  station: number;
  minutes: number;
  fare: number;
  legs: TravelLeg[];
}

export function transitFare(legs: readonly TravelLeg[]): number {
  return legs.reduce((sum, leg) => sum + (leg.kind === "taxi" ? leg.fareCopper ?? Infinity : 0), 0);
}

type FlightNetwork = Pick<Dataset, "flightById" | "flightEdges" | "flightTransports" | "terrain" | "groundMountBonus"> &
  Partial<Pick<Dataset, "zoneById" | "druidFlights">>;

/** Each variation uses the same faction-filtered network. Search once per
 * departure station, including unreachable destinations, and reuse the legs. */
export class FlightRoutes {
  private readonly trees = new Map<number, Map<number, StationPath>>();
  private readonly neighbors = new Map<number, TravelLeg[]>();
  private readonly alternatives = new Map<number, Map<number, FareOption[]>>();
  private readonly forcedConnections = new Map<string, boolean>();
  private discoveries?: Map<number, WeakRef<FlightRoutes>>;
  readonly unavailable: ReadonlySet<number>;
  private readonly known?: ReadonlySet<number>;
  private readonly blocked = new Map<number, Set<number>>();
  private readonly availableFrom: [number, number][];

  constructor(private readonly dataset: FlightNetwork, knowledge?: FlightKnowledge) {
    this.known = knowledge && new Set(knowledge.known);
    this.availableFrom = knowledge?.availableFrom ?? [];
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

  /** A taxi-map click specifies only the destination. Only quote the sum for
   * a through ticket when the flight network forces those same intermediate stops. */
  forcedItinerary(legs: readonly TravelLeg[], first: number, last: number): boolean {
    if (first === last) return true;
    const start = legs[first].from.id, end = legs[last].to.id;
    const key = [start, ...legs.slice(first, last + 1).map(l => l.to.id)].join("/");
    const cached = this.forcedConnections.get(key);
    if (cached !== undefined) return cached;
    // Any other simple itinerary must omit at least one planned edge.
    for (let i = first; i <= last; i++) {
      const omitted = legs[i];
      const queue = [start], visited = new Set(queue);
      for (let j = 0; j < queue.length; j++) {
        const id = queue[j];
        for (const edge of this.dataset.flightEdges.get(id) ?? []) {
          if ((id === omitted.from.id && edge.to === omitted.to.id) || visited.has(edge.to)) continue;
          if (edge.to === end) {
            this.forcedConnections.set(key, false);
            return false;
          }
          visited.add(edge.to);
          queue.push(edge.to);
        }
      }
    }
    this.forcedConnections.set(key, true);
    return true;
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
      availableFrom: this.availableFrom,
      unavailableFrom: [...this.blocked].flatMap(([from, stops]) => [...stops].map((to): [number, number] => [from, to])),
    });
    // Reuse branches that discover the same stop without retaining speculative networks.
    (this.discoveries ??= new Map()).set(id, new WeakRef(network));
    return network;
  }

  path(fromId: number, toId: number, budget = Infinity): readonly TravelLeg[] | null {
    if (fromId === toId) return null;
    let tree = this.trees.get(fromId);
    if (!tree) {
      tree = this.shortestPaths(fromId);
      this.trees.set(fromId, tree);
    }
    const destination = tree.get(toId);
    if (!destination) return null;
    if (destination.fare > budget) {
      let options = this.alternatives.get(fromId);
      if (!options) {
        options = this.affordablePaths(fromId);
        this.alternatives.set(fromId, options);
      }
      return options.get(toId)?.find(option => option.fare <= budget)?.legs ?? null;
    }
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
    const best = new Map<number, StationPath>([[fromId, { minutes: 0, fare: 0 }]]);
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
      const fare = best.get(current)!.fare;
      for (const leg of this.outgoing(current)) {
        const minutes = currentMinutes + leg.minutes;
        if (minutes >= (best.get(leg.to.id)?.minutes ?? Infinity)) continue;
        best.set(leg.to.id, { minutes, fare: fare + (leg.kind === "taxi" ? leg.fareCopper ?? Infinity : 0), lastLeg: leg });
      }
    }
  }

  /** Keep a slower arrival if it saves money for the rest of the trip. Builds
   * only when the ordinary fastest itinerary exceeds an observed balance. */
  private affordablePaths(fromId: number): Map<number, FareOption[]> {
    const start: FareOption = { station: fromId, fare: 0, minutes: 0, legs: [] };
    const options = new Map<number, FareOption[]>([[fromId, [start]]]);
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      if (!options.get(current.station)!.includes(current)) continue;
      for (const leg of this.outgoing(current.station)) {
        const fare = current.fare + (leg.kind === "taxi" ? leg.fareCopper ?? Infinity : 0);
        if (!Number.isFinite(fare)) continue;
        const minutes = current.minutes + leg.minutes;
        const previous = options.get(leg.to.id) ?? [];
        if (previous.some(p => p.fare <= fare && p.minutes <= minutes)) continue;
        const next = { station: leg.to.id, minutes, fare, legs: [...current.legs, leg] };
        options.set(leg.to.id, [...previous.filter(p => p.fare < fare || p.minutes < minutes), next]);
        queue.push(next);
      }
    }
    for (const paths of options.values()) paths.sort((a, b) => a.minutes - b.minutes || a.fare - b.fare);
    return options;
  }

  private outgoing(id: number): readonly TravelLeg[] {
    const cached = this.neighbors.get(id);
    if (cached) return cached;
    const legs: TravelLeg[] = [];
    this.neighbors.set(id, legs);
    const from = this.dataset.flightById.get(id);
    if (!from) return legs;
    for (const edge of this.dataset.flightEdges.get(id) ?? []) {
      const to = this.dataset.flightById.get(edge.to);
      if (!to || to.id === id) continue;
      let kind: TravelLeg["kind"] = "taxi";
      if (edge.access && !(this.canBook(id, to.id) && this.availableFrom.some(([a, b]) => a === id && b === to.id))) {
        if (edge.access !== "druid" || !this.dataset.druidFlights) continue;
        kind = "druid flight";
      }
      if (kind === "taxi" && !this.canBook(id, to.id)) continue;
      let minutes = edge.rideMinutes;
      if (minutes == null || !Number.isFinite(minutes) || minutes <= 0) {
        const zones = this.dataset.zoneById;
        const yards = zones && worldDistance({ zoneById: zones }, from, to);
        minutes = Math.max(1.5, (yards ?? 0) / (30 * 60));
      }
      const fareCopper = Number.isSafeInteger(edge.cost) && edge.cost >= 0 ? edge.cost : undefined;
      legs.push({ from, to, kind, minutes, fareCopper });
    }
    for (const edge of this.dataset.flightTransports.get(id) ?? []) {
      const to = this.dataset.flightById.get(edge.to);
      if (!to) continue;
      if (edge.kind === "walk") {
        const yards = this.dataset.terrain?.distance(from, to);
        if (yards === undefined || !Number.isFinite(yards)) continue;
        const minutes = terrainTravelMinutes(this.dataset, from, to, yards);
        legs.push({ from, to, kind: edge.kind, minutes, ...(minutes < yards / 420 && { usesGroundMount: true }) });
      } else {
        legs.push({ from, to, kind: edge.kind, minutes: edge.minutes });
      }
    }
    return legs;
  }
}
