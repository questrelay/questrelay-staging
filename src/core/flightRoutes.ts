import type { Dataset, FlightKnowledge, FlightPoint, FlightTransport, TaxiMenu } from "./types";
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
  startsFlight?: boolean;
  boardingMinutes?: number;
  /** Undiscounted copper for this taxi edge. Older catalogs can lack a quote. */
  fareCopper?: number;
  observedFare?: true;
  /** First edge of a through ticket whose stops were recorded on a Forever taxi map. */
  recordedItinerary?: true;
}

interface Connection {
  legs: TravelLeg[];
  minutes: number;
  fare: number;
}

interface FlightSearch {
  priced: boolean;
  opening?: boolean;
  connections: Map<number, Connection[]>;
  fastest: Map<number, Map<number, StationPath[]>>;
  affordable: Map<number, Map<number, StationPath[]>>;
}

interface StationPath {
  station: number;
  minutes: number;
  fare: number;
  arrival: "ground" | "taxi" | "passenger";
  previous?: StationPath;
  connection?: Connection;
  boardingMinutes?: number;
  legs?: TravelLeg[];
}

/** Adjacent staffed services retain the planner's shared transfer allowance.
 * A new taxi ticket after landing requires another flight-master interaction. */
function arrivalMode(kind: TravelLeg["kind"]): StationPath["arrival"] {
  if (kind === "taxi") return "taxi";
  if (kind === "boat" || kind === "zeppelin" || kind === "skycutter" || kind === "tram" || kind === "druid flight") return "passenger";
  return "ground";
}

export const LEARN_FLIGHT_MINUTES = 0.25;

export function transitFare(legs: readonly TravelLeg[]): number {
  return legs.reduce((sum, leg) => sum + (leg.kind === "taxi" ? leg.fareCopper ?? Infinity : 0), 0);
}

type FlightNetwork = Pick<Dataset, "flightById" | "flightEdges" | "flightTransports" | "terrain" | "groundMountBonus"> &
  Partial<Pick<Dataset, "zoneById" | "druidFlights" | "throughFlights">>;

/** Each variation uses the same faction-filtered network. Search once per
 * departure station, including unreachable destinations, and reuse the legs. */
export class FlightRoutes {
  private readonly searches = new Map<number, FlightSearch>();
  private readonly neighbors = new Map<number, TravelLeg[]>();
  private readonly forcedConnections = new Map<string, boolean>();
  private discoveries?: Map<number, WeakRef<FlightRoutes>>;
  private equivalentKnowledge?: Map<string, WeakRef<FlightRoutes>>;
  readonly unavailable: ReadonlySet<number>;
  private readonly known?: ReadonlySet<number>;
  private readonly blocked = new Map<number, Set<number>>();
  private readonly availableFrom: [number, number][];

  constructor(private readonly dataset: FlightNetwork, knowledge?: FlightKnowledge, readonly taxiMenu?: TaxiMenu) {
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

  /** Without a recorded itinerary, price a destination click only when every
   * usable taxi route from the boarding master goes through the planned edges. */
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
        for (const edge of this.outgoing(id)) {
          const to = edge.to.id;
          if (edge.kind !== "taxi" || (id === omitted.from.id && to === omitted.to.id) || visited.has(to) ||
              !this.canBook(start, to)) continue;
          if (to === end) {
            this.forcedConnections.set(key, false);
            return false;
          }
          visited.add(to);
          queue.push(to);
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

  /** A physical visit learns this stop without changing the earlier flight knowledge. */
  discover(id: number): FlightRoutes {
    if (!this.unavailable.has(id)) return this;
    const cached = this.discoveries?.get(id)?.deref();
    if (cached) return cached;
    // Within one character's original capture, visiting A then B yields the
    // same offers as B then A. Removing stops preserves their original order.
    const remaining = [...this.unavailable].filter(other => other !== id);
    const key = remaining.join(",");
    const states = this.equivalentKnowledge ??= new Map();
    let network = states.get(key)?.deref();
    if (!network) {
      network = new FlightRoutes(this.dataset, {
        known: [...(this.known ?? []), id],
        unavailable: remaining,
        availableFrom: this.availableFrom,
        unavailableFrom: [...this.blocked].flatMap(([from, stops]) => [...stops].map((to): [number, number] => [from, to])),
      }, this.taxiMenu);
      network.equivalentKnowledge = states;
      if (states.size >= 256) states.clear();
      states.set(key, new WeakRef(network));
    }
    (this.discoveries ??= new Map()).set(id, new WeakRef(network));
    return network;
  }

  path(fromId: number, toId: number, budget = Infinity, priced = Number.isFinite(budget), openingTaxi = false): readonly TravelLeg[] | null {
    if (fromId === toId) return null;
    const opening = openingTaxi && fromId === this.taxiMenu?.from;
    const key = Number(priced) + (opening ? 2 : 0);
    let search = this.searches.get(key);
    if (!search) {
      this.searches.set(key, search = { priced, opening, connections: new Map(), fastest: new Map(), affordable: new Map() });
    }
    const best = this.stationPaths(fromId, search, false).get(toId)?.[0];
    if (!best) return null;
    const chosen = best.fare <= budget ? best : this.stationPaths(fromId, search, true).get(toId)?.find(p => p.fare <= budget);
    if (!chosen) return null;
    if (!chosen.legs) {
      const segments: TravelLeg[][] = [];
      for (let leg: StationPath | undefined = chosen; leg?.connection; leg = leg.previous) {
        const [head, ...rest] = leg.connection.legs;
        segments.push([{ ...head, boardingMinutes: leg.boardingMinutes, startsFlight: head.kind === "taxi" }, ...rest]);
      }
      chosen.legs = segments.reverse().flat();
    }
    return chosen.legs;
  }

  /** Search between complete bookable rides. The arrival mode determines
   * the next boarding cost. Within that state, a slower,
   * cheaper arrival is retained when the fastest journey exceeds the wallet. */
  private stationPaths(from: number, search: FlightSearch, alternatives: boolean): Map<number, StationPath[]> {
    const trees = alternatives ? search.affordable : search.fastest;
    const cached = trees.get(from);
    if (cached) return cached;
    const start: StationPath = { station: from, arrival: "ground", minutes: 0, fare: 0 };
    const states = new Map<StationPath["arrival"], Map<number, StationPath[]>>([["ground", new Map([[from, [start]]])]]);
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      if (!states.get(current.arrival)!.get(current.station)!.includes(current)) continue;
      let connections = this.bookableConnections(current.station, search);
      if (current === start && search.opening) {
        // A native one-hop offer prices that whole click only. Rebuilding its
        // connection prevents the adjustment leaking into onward or through fares.
        const offers = new Map(this.taxiMenu!.fares);
        connections = connections.filter(c => c.legs[0].kind !== "taxi" || !offers.has(c.legs.at(-1)!.to.id));
        for (const leg of this.outgoing(from)) {
          const fare = offers.get(leg.to.id);
          if (leg.kind === "taxi" && fare !== undefined && this.canBook(from, leg.to.id))
            connections.push({ legs: [{ ...leg, fareCopper: fare, observedFare: true }], minutes: leg.minutes, fare });
        }
      }
      for (const connection of connections) {
        const leg = connection.legs[0];
        const station = connection.legs[connection.legs.length - 1].to.id;
        const arrival = arrivalMode(leg.kind);
        const boardingMinutes = arrival !== "ground" && (current.arrival === "ground" || (arrival === "taxi" && current.arrival === "taxi")) ? 1 : 0;
        const learn = leg.kind === "taxi" && this.unavailable.has(leg.from.id) ? LEARN_FLIGHT_MINUTES : 0;
        const minutes = current.minutes + boardingMinutes + learn + connection.minutes;
        const fare = current.fare + connection.fare;
        if (alternatives && !Number.isFinite(fare)) continue;
        let arrivals = states.get(arrival);
        if (!arrivals) states.set(arrival, arrivals = new Map());
        const competing = arrivals.get(station);
        if (competing?.some(p => p.minutes <= minutes && (!alternatives || p.fare <= fare))) continue;
        const next: StationPath = { station, arrival, previous: current, connection, boardingMinutes, minutes, fare };
        const retained = alternatives && competing ? competing.filter(p => p.minutes < minutes || p.fare < fare) : [];
        retained.push(next);
        arrivals.set(station, retained);
        queue.push(next);
      }
    }
    const results = new Map<number, StationPath[]>();
    for (const arrivals of states.values()) {
      for (const [station, paths] of arrivals) {
        const list = results.get(station);
        if (list) list.push(...paths);
        else results.set(station, paths);
      }
    }
    for (const paths of results.values()) paths.sort((a, b) => a.minutes - b.minutes || a.fare - b.fare);
    trees.set(from, results);
    return results;
  }

  /** A native taxi map records the full sequence selected by one destination click.
   * Recheck each hop against this character's network and sum the base fares.
   * A discount seen by another player does not carry over. */
  private recordedTicket(stops: number[]): Connection | undefined {
    const legs: TravelLeg[] = [];
    for (let i = 1; i < stops.length; i++) {
      const to = stops[i];
      if (!this.canBook(stops[0], to)) return;
      const edge = this.outgoing(stops[i - 1]).find(leg => leg.kind === "taxi" && leg.to.id === to);
      if (!edge) return;
      legs.push(i === 1 ? { ...edge, recordedItinerary: true } : edge);
    }
    return { legs, minutes: legs.reduce((sum, leg) => sum + leg.minutes, 0), fare: transitFare(legs) };
  }

  /** A priced through ticket needs a recorded or unambiguous itinerary. A player
   * can still choose a different route by buying separate tickets at a transfer. */
  private bookableConnections(from: number, search: FlightSearch): Connection[] {
    const { priced, connections } = search;
    const cached = connections.get(from);
    if (cached) return cached;
    const publicRides: Connection[] = [], tickets = new Map<number, Connection[]>();
    const queue: Connection[] = [{ legs: [], minutes: 0, fare: 0 }];
    for (let i = 0; i < queue.length; i++) {
      const ticket = queue[i];
      const at = ticket.legs.at(-1)?.to.id ?? from;
      if (at !== from && !tickets.get(at)?.includes(ticket)) continue;
      for (const leg of this.outgoing(at)) {
        if (leg.kind !== "taxi") {
          if (at === from) publicRides.push({ legs: [leg], minutes: leg.minutes, fare: 0 });
          continue;
        }
        if (leg.to.id === from || !this.canBook(from, leg.to.id)) continue;
        const minutes = ticket.minutes + leg.minutes;
        const fare = ticket.fare + (leg.fareCopper ?? Infinity);
        const options = tickets.get(leg.to.id) ?? [];
        if (options.some(p => p.minutes <= minutes && (!priced || p.fare <= fare))) continue;
        const legs = [...ticket.legs, leg];
        if (priced && !this.forcedItinerary(legs, 0, legs.length - 1)) continue;
        const next = { minutes, fare, legs };
        tickets.set(leg.to.id, [...options.filter(p => priced && (p.minutes < minutes || p.fare < fare)), next]);
        queue.push(next);
      }
    }
    for (const stops of this.dataset.throughFlights?.get(from) ?? []) {
      const ticket = this.recordedTicket(stops);
      if (ticket) tickets.set(stops[stops.length - 1], [ticket]);
    }
    const result = [...tickets.values()].flat().concat(publicRides);
    connections.set(from, result);
    return result;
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
