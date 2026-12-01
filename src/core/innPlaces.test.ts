import { describe, expect, it } from "vitest";
import { innForHearth } from "./innPlaces";
import type { Dataset, Inn } from "./types";

const inns: Inn[] = [
  { id: 295, name: "Farley", zone: 12, x: 44, y: 66 },
  { id: 9356, name: "Shul'kar", zone: 3, x: 2.8, y: 45.9 },
  { id: 6740, name: "Allison", zone: 1519, x: 60, y: 75 },
  { id: 6807, name: "Skindle", zone: 33, x: 27, y: 77 },
];
const data = { inns } as unknown as Dataset;

describe("hearthstone bind matching", () => {
  it("matches the town returned by GetBindLocation", () => {
    expect(innForHearth(data, "Kargath")?.id).toBe(9356);
    expect(innForHearth(data, "Goldshire")?.id).toBe(295);
    expect(innForHearth(data, "Stormwind City")?.id).toBe(6740);
  });

  it("tolerates zone suffixes, punctuation and the innkeeper name", () => {
    expect(innForHearth(data, "Kargath, Badlands")?.id).toBe(9356);
    expect(innForHearth(data, "Innkeeper Farley")?.id).toBe(295);
    expect(innForHearth(data, "  goldshire  ")?.id).toBe(295);
  });

  it("maps client aliases and rejects unknown places", () => {
    expect(innForHearth(data, "Cape of Stranglethorn")?.id).toBe(6807);
    expect(innForHearth(data, "Tanaris")).toBeUndefined();
    expect(innForHearth(data, "")).toBeUndefined();
  });
});
