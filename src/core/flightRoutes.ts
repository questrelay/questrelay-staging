import type { Dataset, FlightKnowledge, FlightPoint, FlightTransport, TaxiMenu } from "./types";
import { terrainTravelMinutes, worldDistance } from "./data";
import type { PassengerPhase, PassengerTimetable } from "./types";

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
  /** Part of boardingMinutes spent on shore before the vessel arrives. */
  dockWaitMinutes?: number;
  passengerStops?: FlightPoint[];
  timetable?: PassengerTimetable;
  /** Undiscounted copper for this taxi edge. Older catalogs can lack a quote. */
  fareCopper?: number;
  observedFare?: true;
  /** Elapsed airborne time for this complete observed ticket, attached to its first leg. */
  measuredTicketMinutes?: number;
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
  timed: Map<string, Map<number, StationPath[]>>;
}

interface StationPath {
  station: number;
  minutes: number;
  fare: number;
  arrival: "ground" | "taxi" | "passenger";
  previous?: StationPath;
  connection?: Connection;
  boardingMinutes?: number;
  dockWaitMinutes?: number;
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

export function passengerDepartureWaitMinutes(cycleSeconds: number, departureOffsetSeconds: number, phase?: PassengerPhase, atSeconds?: number): number {
  if (!phase || atSeconds == null || atSeconds < phase.validFromSeconds || atSeconds >= phase.validUntilSeconds) return cycleSeconds / 120;
  const sinceDeparture = (atSeconds - phase.cycleStartSeconds - departureOffsetSeconds) % cycleSeconds;
  const remaining = sinceDeparture < 0 ? -sinceDeparture : cycleSeconds - sinceDeparture;
  // Unix epoch floats lose fractions of a microsecond when adding a loop.
  return (remaining < 0.000001 ? cycleSeconds : remaining) / 60;
}

function passengerBoarding(timetable: PassengerTimetable, phase?: PassengerPhase, at?: number) {
  const { cycleSeconds: cycle, dwellSeconds: dwell, arrivalOffsetSeconds: offset } = timetable;
  const boardingMinutes = passengerDepartureWaitMinutes(cycle, offset + dwell, phase, at);
  if (phase && at != null && at >= phase.validFromSeconds && at < phase.validUntilSeconds)
    return { boardingMinutes, dockWaitMinutes: Math.max(0, boardingMinutes - dwell / 60) };
  // A random arrival during the dwell boards immediately and waits out the
  // remaining dwell on deck. Otherwise it waits for the vessel and the full dwell.
  return { boardingMinutes, dockWaitMinutes: (cycle - dwell) ** 2 / (2 * cycle * 60) };
}

export function transitFare(legs: readonly TravelLeg[]): number {
  return legs.reduce((sum, leg) => sum + (leg.kind === "taxi" ? leg.fareCopper ?? Infinity : 0), 0);
}

export function rideMinutes(legs: readonly TravelLeg[]): number {
  let total = 0;
  let measuredTicket = false;
  for (const leg of legs) {
    if (leg.kind !== "taxi" || leg.startsFlight) measuredTicket = false;
    if (leg.measuredTicketMinutes !== undefined) {
      measuredTicket = true;
      total += leg.measuredTicketMinutes;
    } else if (!measuredTicket) {
      total += leg.minutes;
    }
  }
  return total;
}

type FlightNetwork = Pick<Dataset, "flightById" | "flightEdges" | "flightTransports" | "passengerPhases" | "terrain" | "groundMountBonus"> &
  Partial<Pick<Dataset, "zoneById" | "druidFlights" | "throughFlights" | "taxiRideSeconds">>;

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

  constructor(private readonly dataset: FlightNetwork, knowledge?: FlightKnowledge, readonly taxiMenu?: TaxiMenu,
    private readonly frequentFlierRank = taxiMenu?.flierRank) {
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

  get hasPassengerPhases(): boolean { return !!this.dataset.passengerPhases?.size; }

  hasPassengerPhaseAt(seconds: number): boolean {
    if (!this.dataset.passengerPhases) return false;
    for (const phase of this.dataset.passengerPhases.values()) {
      if (seconds >= phase.validFromSeconds && seconds < phase.validUntilSeconds) return true;
    }
    return false;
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
      }, this.taxiMenu, this.frequentFlierRank);
      network.equivalentKnowledge = states;
      if (states.size >= 256) states.clear();
      states.set(key, new WeakRef(network));
    }
    (this.discoveries ??= new Map()).set(id, new WeakRef(network));
    return network;
  }

  path(fromId: number, toId: number, budget = Infinity, priced = Number.isFinite(budget), openingTaxi = false,
    departureSeconds?: number): readonly TravelLeg[] | null {
    if (fromId === toId) return null;
    const opening = openingTaxi && fromId === this.taxiMenu?.from;
    const key = Number(priced) + (opening ? 2 : 0);
    let search = this.searches.get(key);
    if (!search) {
      this.searches.set(key, search = { priced, opening, connections: new Map(), fastest: new Map(), affordable: new Map(), timed: new Map() });
    }
    const clock = departureSeconds != null && this.hasPassengerPhaseAt(departureSeconds) ? departureSeconds : undefined;
    const best = this.stationPaths(fromId, search, false, clock).get(toId)?.[0];
    if (!best) return null;
    const chosen = best.fare <= budget ? best : this.stationPaths(fromId, search, true, clock).get(toId)?.find(p => p.fare <= budget);
    if (!chosen) return null;
    if (!chosen.legs) {
      const segments: TravelLeg[][] = [];
      for (let leg: StationPath | undefined = chosen; leg?.connection; leg = leg.previous) {
        const [head, ...rest] = leg.connection.legs;
        segments.push([{ ...head, boardingMinutes: leg.boardingMinutes, dockWaitMinutes: leg.dockWaitMinutes,
          startsFlight: head.kind === "taxi" }, ...rest]);
      }
      chosen.legs = segments.reverse().flat();
    }
    return chosen.legs;
  }

  /** Search between complete bookable rides. The arrival mode determines
   * the next boarding cost. Within that state, a slower,
   * cheaper arrival is retained when the fastest journey exceeds the wallet. */
  private stationPaths(from: number, search: FlightSearch, alternatives: boolean, departure?: number): Map<number, StationPath[]> {
    const trees = alternatives ? search.affordable : search.fastest;
    const timedKey = departure == null ? undefined : `${from}/${departure}/${alternatives}`;
    const cached = timedKey == null ? trees.get(from) : search.timed.get(timedKey);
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
            connections.push(this.timedTicket([from, leg.to.id], [{ ...leg, fareCopper: fare, observedFare: true }]));
        }
      }
      for (const connection of connections) {
        const leg = connection.legs[0];
        // Every onward landing on this vessel was already offered at its
        // boarding stop. Rounding a timestamp at the intermediate pier must
        // not turn a through sailing into two separate boarding instructions.
        if (leg.timetable && current.connection?.legs[0].timetable?.route === leg.timetable.route) continue;
        const station = connection.legs[connection.legs.length - 1].to.id;
        const arrival = arrivalMode(leg.kind);
        const boarding = leg.timetable && passengerBoarding(leg.timetable, this.dataset.passengerPhases?.get(leg.timetable.route),
          departure == null ? undefined : departure + current.minutes * 60);
        const boardingMinutes = boarding?.boardingMinutes ??
          (arrival !== "ground" && (current.arrival === "ground" || (arrival === "taxi" && current.arrival === "taxi")) ? 1 : 0);
        const learn = leg.kind === "taxi" && this.unavailable.has(leg.from.id) ? LEARN_FLIGHT_MINUTES : 0;
        const minutes = current.minutes + boardingMinutes + learn + connection.minutes;
        const fare = current.fare + connection.fare;
        if (alternatives && !Number.isFinite(fare)) continue;
        let arrivals = states.get(arrival);
        if (!arrivals) states.set(arrival, arrivals = new Map());
        const competing = arrivals.get(station);
        if (competing?.some(p => p.minutes <= minutes && (!alternatives || p.fare <= fare))) continue;
        const next: StationPath = { station, arrival, previous: current, connection, boardingMinutes,
          dockWaitMinutes: boarding?.dockWaitMinutes, minutes, fare };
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
    if (timedKey == null) trees.set(from, results);
    else {
      if (search.timed.size >= 128) search.timed.clear();
      search.timed.set(timedKey, results);
    }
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
    return this.timedTicket(stops, legs);
  }

  private timedTicket(stops: number[], legs: TravelLeg[]): Connection {
    const seconds = this.dataset.taxiRideSeconds?.[stops.join("/")];
    if (seconds !== undefined) {
      const measuredTicketMinutes = seconds / 60 / (this.frequentFlierRank === 1 ? 1.2 : 1);
      legs[0] = { ...legs[0], measuredTicketMinutes };
    }
    return { legs, minutes: rideMinutes(legs), fare: transitFare(legs) };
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
    // The map quotes one ticket per destination. An observed direct ticket
    // replaces the synthetic route to that stop, but its time must never
    // become the duration of an intermediate hop on a different ticket.
    for (const leg of this.outgoing(from)) {
      if (leg.kind !== "taxi" || this.dataset.taxiRideSeconds?.[[from, leg.to.id].join("/")] === undefined) continue;
      tickets.set(leg.to.id, [this.timedTicket([from, leg.to.id], [leg])]);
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
      if (kind === "taxi" && this.frequentFlierRank === 1) minutes /= 1.2;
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
      } else if (edge.timetable) {
        const timetable = edge.timetable;
        let stop = to, minutes = edge.minutes;
        const intermediate: FlightPoint[] = [];
        // Offer each possible landing on this sailing. Reaching an intermediate
        // dock by land never grants an onward ride without a new boarding.
        while (stop.id !== from.id && !intermediate.some(p => p.id === stop.id)) {
          legs.push({ from, to: stop, kind: edge.kind, minutes, timetable,
            ...(intermediate.length && { passengerStops: [...intermediate] }) });
          const onward = this.dataset.flightTransports.get(stop.id)?.find(next =>
            next.kind !== "walk" && next.timetable?.route === timetable.route);
          if (!onward || onward.kind === "walk" || !onward.timetable || onward.to === from.id) break;
          const landing = this.dataset.flightById.get(onward.to);
          if (!landing) break;
          minutes += onward.timetable.dwellSeconds / 60 + onward.minutes;
          intermediate.push(stop);
          stop = landing;
        }
      } else {
        legs.push({ from, to, kind: edge.kind, minutes: edge.minutes });
      }
    }
    return legs;
  }
}
