import { expect, it } from "vitest";
import type { FlightData, FlightTransport } from "./types";
import { FlightRoutes, passengerDepartureWaitMinutes } from "./flightRoutes";
import raw from "../../public/data/forever/flight.json?raw";

const data: FlightData = JSON.parse(raw);
const powderfuse = -1174059, steamwheedle = -1174070;
const menethil = -1170116, southshore = -1170148, auberdine = -1170133;

function network(edges: FlightTransport[] = data.transports) {
  const flightTransports = new Map<number, FlightTransport[]>();
  for (const edge of edges) flightTransports.set(edge.from, [...flightTransports.get(edge.from) ?? [], edge]);
  return { flightById: new Map(data.points.map(p => [p.id, p])), flightTransports, flightEdges: new Map() };
}

it("uses the recorded directional sailing time and accounts for boarding a docked ship in the phase average", () => {
  const routes = new FlightRoutes(network());
  const outbound = routes.path(steamwheedle, powderfuse)![0];
  const inbound = routes.path(powderfuse, steamwheedle)![0];
  expect(outbound.minutes * 60).toBeCloseTo(77.9705, 3);
  expect(inbound.minutes * 60).toBeCloseTo(73.442, 3);
  expect(outbound.boardingMinutes! * 60).toBeCloseTo(271.4125 / 2, 4);
  expect(outbound.dockWaitMinutes! * 60).toBeCloseTo((271.4125 - 60) ** 2 / (2 * 271.4125), 4);
});

it("stays aboard the Bravery through Southshore and pays exactly one intermediate dwell", () => {
  const legs = new FlightRoutes(network()).path(menethil, auberdine)!;
  expect(legs).toHaveLength(1);
  expect(legs[0].passengerStops?.map(s => s.id)).toEqual([southshore]);
  expect(legs[0].minutes * 60).toBeCloseTo(142.265 + 60.011 + 83.520, 4);
  expect(legs[0].boardingMinutes! * 60).toBeCloseTo(486.226 / 2, 4);
  const epoch = 1_796_200_000;
  const phased = new FlightRoutes({ ...network(), passengerPhases: new Map([[5, {
    cycleStartSeconds: epoch % 486.226, validFromSeconds: epoch, validUntilSeconds: epoch + 900,
  }]]) });
  const through = phased.path(southshore, menethil, Infinity, false, false, epoch)!;
  expect(through).toHaveLength(1);
  expect(through[0].passengerStops?.map(s => s.id)).toEqual([auberdine]);
});

it("compares the phase at the pier with an alternative, also after a transfer and when the observation expires", () => {
  const approach = menethil;
  const edges = data.transports.filter(e => e.from === powderfuse && e.to === steamwheedle);
  edges.push({ from: powderfuse, to: steamwheedle, kind: "portal", minutes: 2 },
    { from: approach, to: powderfuse, kind: "portal", minutes: 0.5 });
  const base = 10000, phases = new Map([[14, { cycleStartSeconds: base, validFromSeconds: base, validUntilSeconds: base + 300 }]]);
  const routes = new FlightRoutes({ ...network(edges), passengerPhases: phases });
  const trip = (from: number, offset: number) => routes.path(from, steamwheedle, Infinity, false, false, base + offset)!;
  const docked = trip(powderfuse, 55)[0];
  expect(docked.kind).toBe("boat");
  expect(docked.boardingMinutes! * 60).toBeCloseTo(5);
  expect(docked.dockWaitMinutes).toBe(0);
  expect(trip(powderfuse, 60)[0].kind).toBe("portal");
  expect(trip(approach, 25)[1].kind).toBe("boat");
  expect(trip(approach, 35)[1].kind).toBe("portal");
  expect(trip(powderfuse, 271.4125 + 55)[0].kind).toBe("portal");
});

it("treats departure boundaries consistently across loops and includes dwell for a waiting passenger", () => {
  const cycle = 271.4125, base = 1_796_200_000;
  const phase = { cycleStartSeconds: base, validFromSeconds: base - 30, validUntilSeconds: base + 800 };
  expect(passengerDepartureWaitMinutes(cycle, 60, phase, base - 10) * 60).toBeCloseTo(70, 5);
  for (const loop of [0, 1, 2]) {
    const departure = base + loop * cycle + 60;
    expect(passengerDepartureWaitMinutes(cycle, 60, phase, departure) * 60).toBeCloseTo(cycle, 5);
    expect(passengerDepartureWaitMinutes(cycle, 60, phase, departure - 1) * 60).toBeCloseTo(1, 5);
    expect(passengerDepartureWaitMinutes(cycle, 60, phase, departure + 1) * 60).toBeCloseTo(cycle - 1, 5);
  }
});
