import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "./guide";
import { exportBackup, importBackup, loadCharacterLocations, resetAll, saveCharacterLocations, storageKeys } from "./storage";

const locations = {
  '["mara","forever"]': { zoneName: "Durotar", updatedAt: "2026-06-04T19:32:00Z" },
  '["mara",""]': { zoneName: "Ironforge" },
};

const damagedLocations = {
  ...locations,
  '["fen","forever"]': { zoneName: "  The Barrens ", updatedAt: 17 },
  '["kai",""]': { zoneName: "Moonglade", updatedAt: "invalid" },
  '["tara","forever"]': { zoneName: 14 },
  '["miri",""]': { zoneName: "  " },
  '["cal",""]': { zoneName: " UNKNOWN " },
  '["nid",""]': null,
  '["",""]': { zoneName: "Ghost zone" },
  '["mara",4]': { zoneName: "Ghost zone" },
  ["__proto__"]: { zoneName: "Ghost zone" },
};

const salvagedLocations = {
  ...locations,
  '["fen","forever"]': { zoneName: "The Barrens" },
  '["kai",""]': { zoneName: "Moonglade" },
};

describe("saved character locations", () => {
  beforeEach(() => {
    const entries = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("persists each character's reported location and clears it on reset", () => {
    saveCharacterLocations(locations);
    expect(loadCharacterLocations()).toEqual(locations);
    resetAll();
    expect(loadCharacterLocations()).toEqual({});
  });

  it("loads usable entries from damaged local data", () => {
    localStorage.setItem(storageKeys().characterLocations, JSON.stringify(damagedLocations));
    expect(loadCharacterLocations()).toEqual(salvagedLocations);
  });

  it("round-trips the saved locations through a backup", () => {
    const text = exportBackup(defaultSettings(), [], null, {}, null, locations);
    expect(importBackup(text).characterLocations).toEqual(locations);
  });

  it("salvages usable locations from a backup", () => {
    const backup = { format: "wayfarer.backup", guides: [], characterLocations: damagedLocations };
    expect(importBackup(JSON.stringify(backup)).characterLocations).toEqual(salvagedLocations);
  });

  it("restores an empty index when an older or damaged backup has no usable location map", () => {
    for (const characterLocations of [undefined, null, false, [], "Durotar"]) {
      const backup = { format: "wayfarer.backup", guides: [], characterLocations };
      expect(importBackup(JSON.stringify(backup)).characterLocations).toEqual({});
    }
  });
});
