import { describe, expect, it } from "vitest";
import { expiringKills, killBatchLimit, killStandings } from "./reputationSources";
import type { MobReputation } from "./types";

// Six recorded Venture Co. Geologist kills gave +5 Booty Bay each and +15 Ratchet
// overall (three +2 and three +3). https://efficient.games/wowf/npcs/id1096
function geologist(fractional: boolean): MobReputation {
  return {
    creatureId: 1096, name: "Venture Co. Geologist", minLevel: 35, locations: [], outdoor: true,
    awards: [{ faction: 21, amount: 5, maxRank: 5, source: "forever",
      spillover: [{ faction: 470, rate: 0.5, maxRank: 4, fractional }] }],
  };
}

describe("observed Steamwheedle kill spillover", () => {
  it("models the recorded total over six kills and retains Classic rounding for unverified spillover", () => {
    for (const [fractional, expected] of [[true, 15], [false, 12]] as const) {
      let points = new Map([[21, 0], [470, 0]]);
      for (let n = 0; n < 6; n++) points = killStandings(geologist(fractional), points, 36);
      expect(points.get(21)).toBe(30);
      expect(points.get(470)).toBe(expected);
    }
  });

  it("uses the gray base reward when estimating spillover and preserves rank gates", () => {
    const mob = geologist(true);
    const before = new Map([[21, 4505], [470, 8995]]);
    expect(killStandings(mob, before, 47)).toEqual(new Map([[21, 4506], [470, 8995.5]]));
    expect(expiringKills(mob, 470, before, before, 36, 47)).toBeUndefined();
    expect(expiringKills(mob, 470, before, new Map([[21, 4505], [470, 8998]]), 36, 36)).toEqual({now: 2, later: 1});
    expect(killStandings(mob, new Map([[21, 4505], [470, 9000]]), 47).has(470)).toBe(false);
    expect(killStandings(mob, new Map([[21, 21000], [470, 8995]]), 47).size).toBe(0);
  });
});

describe("Classic Southsea standing limits", () => {
  const pirate: MobReputation = {
    creatureId: 7857, name: "Southsea Dock Worker", minLevel: 44, locations: [], outdoor: true,
    awards: [{ faction: 369, amount: 5, maxRank: 4, classicStandingCap: 20999, spillover: [
      { faction: 169, rate: 0.5, maxRank: 5, fractional: true },
      { faction: 470, rate: 0.5, maxRank: 7, fractional: true, continuesAfterCap: true },
      { faction: 2827, rate: 0.5, maxRank: 7, fractional: true },
    ] }],
  };

  it("keeps the Powderfuse share when a kill crosses into Honored with Gadgetzan", () => {
    const points = new Map([[369, 8995], [2827, 15000]]);
    const first = killStandings(pirate, points, 47);
    expect(first.get(2827)).toBe(15002.5);
    expect(first.get(369)).toBe(9000);
    expect(killBatchLimit(pirate, points, first)).toBe(2400);
    const second = killStandings(pirate, first, 47);
    expect(second.get(2827)).toBe(15005);
    expect(second.get(369)).toBe(9005);
    expect(killStandings(pirate, new Map([[2827, 15000]]), 47).has(2827)).toBe(false);
  });

  it("still checks the recipient's own standing on each kill", () => {
    const points = new Map([[369, 9000], [169, 20999]]);
    const first = killStandings(pirate, points, 47);
    expect(first.get(169)).toBe(21001.5);
    expect(killBatchLimit(pirate, points, first)).toBe(1);
    expect(killStandings(pirate, first, 47).has(169)).toBe(false);
    expect(expiringKills(pirate, 169, points, first, 47, 47)).toEqual({ now: 1, later: 0 });
  });

  it("keeps the last direct point separate in a batch and pays the full other-town share on that kill", () => {
    const before = new Map([[369, 20988], [470, 28000], [2827, 0]]);
    const first = killStandings(pirate, before, 47);
    expect(first).toEqual(new Map([[369, 20993], [470, 28002.5], [2827, 2.5]]));
    expect(killBatchLimit(pirate, before, first)).toBe(2);
    const nearCap = new Map([[369, 20998], [470, 28005], [2827, 5]]);
    const advancing = killStandings(pirate, nearCap, 47);
    expect(advancing).toEqual(new Map([[369, 20999], [470, 28007.5], [2827, 7.5]]));
    expect(killStandings(pirate, advancing, 47)).toEqual(new Map([[470, 28010]]));
    expect(killStandings(pirate, advancing, 60)).toEqual(new Map([[470, 28008]]));
    expect(killStandings(pirate, new Map([[369, 21100], [470, 41999]]), 47)).toEqual(new Map([[470, 42001.5]]));
  });

  it("prices the remaining Powderfuse kills before and after a Gadgetzan hand-in", () => {
    const before = new Map([[369, 8995], [2827, 15000]]);
    const honored = new Map(before).set(369, 9000);
    expect(expiringKills(pirate, 2827, before, honored, 47, 47)).toEqual({ now: 2401, later: 2400 });
    const nearCap = new Map(honored).set(369, 20998);
    const capped = new Map(honored).set(369, 20999);
    expect(expiringKills(pirate, 2827, nearCap, capped, 47, 47)).toEqual({ now: 1, later: 0 });
    expect(expiringKills(pirate, 2827, capped, new Map(capped).set(369, 21250), 47, 47)).toBeUndefined();
  });

  it("does not treat independently payable spillover as expiring when the direct town caps", () => {
    const before = new Map([[369, 20998], [470, 30000]]);
    const later = new Map([[369, 21250], [470, 30000]]);
    expect(expiringKills(pirate, 369, before, later, 47, 47)).toEqual({ now: 1, later: 0 });
    expect(expiringKills(pirate, 470, before, later, 47, 47)).toBeUndefined();
    expect(expiringKills(pirate, 369, later, later, 47, 60)).toBeUndefined();
  });
});
