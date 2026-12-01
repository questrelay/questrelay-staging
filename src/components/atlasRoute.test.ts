import { describe, expect, it } from "vitest";
import { atlasRoute } from "./MapView";

const panel = (id: number) => new Map([[12, 0], [40, 0], [44, 0], [14, 1]]).get(id);

describe("atlas route", () => {
  it("keeps first-visit pin numbers while drawing revisits and finishing back at the start", () => {
    const route = atlasRoute([1519, 40, 12, 44, 12, 40, 12].map((zone, i) => ({ zone, level: 10 + i })), panel);
    expect([...route.pins.keys()]).toEqual([12, 40, 44]);
    expect(route.pins.get(12)).toEqual({ number: 1, level: 10 });
    expect(route.connections.map(line => [line.from, line.to, line.level])).toEqual([[12, 40, 11], [12, 44, 13]]);
    expect(route.start).toBe(12);
    expect(route.finish).toBe(12);
  });

  it("includes landings and final walks and breaks the line at ocean crossings and unmapped regions", () => {
    const location = (zone: number) => ({ zone, x: 50, y: 50 });
    const route = atlasRoute([
      { zone: 12 }, { zone: 999 }, { zone: 40 },
      { zone: 40, arrival: location(14) },
      { zone: 14, arrival: location(12), journeyDestination: location(44), level: 15 },
    ], panel);
    expect([...route.pins.keys()]).toEqual([12, 40, 14, 44]);
    expect(route.connections).toEqual([{ from: 12, to: 44, level: 15 }]);
    expect(route.finish).toBe(44);
    expect(atlasRoute([{ zone: 12 }, { zone: 999 }], panel).finish).toBeUndefined();
  });

  it("keeps both visits without tracing an unknown transfer across the atlas", () => {
    const route = atlasRoute([{ zone: 12 }, { zone: 40, manualTransfer: true }, { zone: 44 }], panel);
    expect([...route.pins.keys()]).toEqual([12, 40, 44]);
    expect(route.connections.map(link => [link.from, link.to])).toEqual([[40, 44]]);
  });
});
