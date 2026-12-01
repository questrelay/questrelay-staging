import { expect, it, vi } from "vitest";
import { FlightRoutes } from "./flightRoutes";
import type { Dataset } from "./types";

it("reuses a departure tree for new and unreachable destinations and keeps catalog order for ties", () => {
  const network: Pick<Dataset, "flightById" | "flightEdges" | "flightTransports"> = {
    flightById: new Map([1, 2, 3, 4, 5].map(id => [id, { id, name: String(id), zone: id, x: 50, y: 50 }])),
    flightEdges: new Map([[1, [{ to: 3, cost: 200 }, { to: 2, cost: 200 }]]]),
    flightTransports: new Map([
      [3, [{ from: 3, to: 4, kind: "boat", minutes: 3 }]],
      [2, [{ from: 2, to: 4, kind: "zeppelin", minutes: 3 }]],
    ]),
  };
  const reads = vi.spyOn(network.flightEdges, "get");
  const flights = new FlightRoutes(network);
  expect(flights.path(1, 4)?.map(leg => [leg.to.id, leg.kind])).toEqual([[3, "taxi"], [4, "boat"]]);
  expect(flights.path(1, 2)?.map(leg => leg.to.id)).toEqual([2]);
  expect(flights.path(1, 5)).toBeNull();
  expect(reads).toHaveBeenCalledTimes(4);
  expect(flights.path(4, 1)).toBeNull();
});
