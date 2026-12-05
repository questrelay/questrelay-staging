import { expect, it } from "vitest";
import { FlightRoutes, rideMinutes, transitFare } from "./flightRoutes";
import type { Dataset, TaxiMenu } from "./types";

const network = {
  flightById: new Map([1, 2, 3, 4].map(id => [id, { id, name: String(id), zone: id, x: 50, y: 50 }])),
  flightEdges: new Map([[1, [{ to: 2, cost: 100, rideMinutes: 4 }]],
    [2, [{ to: 1, cost: 110, rideMinutes: 7 }, { to: 3, cost: 200, rideMinutes: 4 }]],
    [3, [{ to: 4, cost: 50, rideMinutes: 1 }]]]),
  flightTransports: new Map(),
  throughFlights: new Map([[1, [[1, 2, 3]]]]),
  taxiRideSeconds: { "1/2": 120, "1/2/3": 180 },
} satisfies Partial<Dataset>;

it("times only the exact ticket and keeps fare, direction, intermediate access and boarding separate", () => {
  const routes = new FlightRoutes(network);
  const through = routes.path(1, 3, 300)!;
  expect(through.map(l => l.to.id)).toEqual([2, 3]);
  expect(rideMinutes(through)).toBe(3);
  expect(transitFare(through)).toBe(300);
  expect(through.map(l => l.boardingMinutes ?? 0)).toEqual([1, 0]);
  expect(rideMinutes(routes.path(1, 2)!)).toBe(2);
  expect(rideMinutes(routes.path(2, 1)!)).toBe(7);
  const unmeasured = new FlightRoutes({ ...network, taxiRideSeconds: { "1/2": 210 } });
  expect(rideMinutes(unmeasured.path(1, 3)!)).toBe(8);
  expect(new FlightRoutes(network, { known: [1, 3, 4], unavailable: [2] }).path(1, 3)).toBeNull();
  // Extending a timed through ticket is a different booking. Landing and
  // buying a second ticket instead takes three recorded minutes plus one.
  const onward = routes.path(1, 4)!;
  expect(onward.map(l => l.startsFlight ?? false)).toEqual([true, false, true]);
  expect(rideMinutes(onward)).toBe(4);
});

it("applies Frequent Flier to an actual taxi ride, preserving the live fare and other allowances", () => {
  const menu: TaxiMenu = { build: 71139, playerGuid: "Player-1-ab", from: 1, master: 123,
    standing: 5, flierRank: 1, fares: [[2, 70]] };
  const flights = new FlightRoutes(network, undefined, menu);
  const quoted = flights.path(1, 2, 70, true, true)!;
  expect(rideMinutes(quoted)).toBeCloseTo(2 / 1.2);
  expect(quoted[0]).toMatchObject({ fareCopper: 70, observedFare: true, boardingMinutes: 1 });
  expect(rideMinutes(flights.path(2, 3)!)).toBeCloseTo(4 / 1.2);
  const snapshot = new FlightRoutes(network, { known: [1, 3], unavailable: [2] }, undefined, 1);
  expect(rideMinutes(snapshot.discover(2).path(1, 3)!)).toBeCloseTo(3 / 1.2);
});
