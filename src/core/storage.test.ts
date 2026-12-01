import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProgress, defaultPreferences, defaultSettings, emptyCharacter } from "./guide";
import { exportBackup, importBackup, loadActiveGuideId, loadCharacterLocations, loadGuides, loadProfile,
  loadProgressMap, loadSettings, resetAll, saveCharacterLocations, saveGuides, storageKeys } from "./storage";
import { guideFromFile, guideToFile } from "./addon";
import type { Guide } from "./types";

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
    const backup = { ...JSON.parse(exportBackup(defaultSettings(), [], null, {}, null)), characterLocations: damagedLocations };
    expect(importBackup(JSON.stringify(backup)).characterLocations).toEqual(salvagedLocations);
  });

  it("restores an empty index when an older or damaged backup has no usable location map", () => {
    for (const characterLocations of [undefined, null, false, [], "Durotar"]) {
      const backup = { ...JSON.parse(exportBackup(defaultSettings(), [], null, {}, null)), characterLocations };
      expect(importBackup(JSON.stringify(backup)).characterLocations).toEqual({});
    }
  });
});

const guide: Guide = {
  format: "questrelay", version: 1, edition: "forever", id: "g1", name: "Elwynn", createdAt: "2026-01-01T00:00:00Z",
  character: emptyCharacter(), preferences: defaultPreferences(2),
  steps: [{ kind: "note", id: "s1", title: "Visit Northshire", zone: 12, zoneName: "Elwynn Forest" }],
  summary: { startLevel: 1, targetLevel: 2, reachedLevel: 2, totalXp: 400, questCount: 1, stepCount: 1,
    estimatedMinutes: 3, zones: [], xpBreakdown: { quests: 400, mobs: 0, exploration: 0, dungeons: 0 },
    professions: [], levelCurve: [], dungeons: 0, classQuests: 0, reputations: [] },
};

describe("version-one library upgrades", () => {
  const source = "priorplanner";
  const prefix = source + ".v1.";
  const saved = {
    guides: [{ ...guide, format: source }], settings: { ...defaultSettings(), onboardingDone: true },
    active: guide.id, progress: { [guide.id]: { ...createProgress(guide), completed: ["s1"] } },
    profile: guide.character, characterLocations: locations, onboarding: true,
  };
  let entries: Map<string, string>;
  function openStore() {
    const store = {
      get length() { return entries.size; },
      key: (index: number) => [...entries.keys()][index] ?? null,
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: vi.fn((key: string, value: string) => { entries.set(key, value); }),
      removeItem: (key: string) => { entries.delete(key); },
    };
    vi.stubGlobal("localStorage", store);
    return store;
  }
  beforeEach(() => {
    entries = new Map(Object.entries(saved).map(([key, value]) => [prefix + key, JSON.stringify(value)]));
    openStore();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("copies the library, progress, settings and identity before removing its original keys", () => {
    entries.set("other.v1.guides", JSON.stringify([{ id: "other", steps: [] }]));
    expect(loadSettings(defaultSettings())).toEqual(saved.settings);
    expect(loadGuides()).toEqual([guide]);
    expect(loadActiveGuideId()).toBe(guide.id);
    expect(loadProgressMap()).toEqual(saved.progress);
    expect(loadProfile()).toEqual(saved.profile);
    expect(loadCharacterLocations()).toEqual(locations);
    expect([...entries.keys()].filter(k => k.startsWith(prefix))).toEqual([]);
    expect(entries.has("other.v1.guides")).toBe(true);
    expect(entries.get(storageKeys().onboarding)).toBe("true");
    expect(JSON.parse(entries.get(storageKeys().guides)!)[0].format).toBe("questrelay");
  });

  it("preserves current guides and adds missing records from an older library", () => {
    const current = { ...guide, id: "current", name: "New entry" };
    entries.set(storageKeys().guides, JSON.stringify([current]));
    entries.set(storageKeys().active, JSON.stringify(current.id));
    expect(loadGuides()).toEqual([current, guide]);
    expect(loadActiveGuideId()).toBe(current.id);
  });

  it("keeps a quota-limited library editable and retries on the next load", () => {
    const store = openStore();
    store.setItem.mockImplementation((key, value) => {
      if (key === storageKeys().guides) throw new Error("Storage quota exceeded");
      entries.set(key, value);
    });
    expect(loadGuides()).toEqual([guide]);
    expect(entries.has(prefix + "guides")).toBe(true);
    expect(entries.has(prefix + "settings")).toBe(true);
    const renamed = { ...guide, name: "Renamed guide" };
    saveGuides([renamed]);
    expect(JSON.parse(entries.get(prefix + "guides")!)[0].name).toBe(renamed.name);
    openStore();
    expect(loadGuides()).toEqual([renamed]);
    expect([...entries.keys()].some(key => key.startsWith(prefix))).toBe(false);
  });

  it("retains the original when a write cannot be verified", () => {
    openStore().setItem.mockImplementation(() => {});
    expect(loadGuides()).toEqual([guide]);
    expect(entries.has(prefix + "guides")).toBe(true);
    expect(entries.size).toBe(Object.keys(saved).length);
  });

  it("leaves ambiguous or malformed namespaces alone", () => {
    entries.set("another.v1.settings", JSON.stringify(saved.settings));
    expect(loadGuides()).toEqual([]);
    entries.delete("another.v1.settings");
    entries.set(prefix + "guides", JSON.stringify([{ ...guide, format: "unrelated" }]));
    openStore();
    expect(loadGuides()).toEqual([]);
    expect(entries.has(prefix + "settings")).toBe(true);
  });

  it("normalizes matching earlier guide and backup files and refuses incomplete or mixed records", () => {
    const imported = guideFromFile(JSON.stringify(saved.guides[0]));
    expect(JSON.parse(guideToFile(imported))).toMatchObject({ format: "questrelay", name: guide.name });
    expect(imported.id).not.toBe(guide.id);
    const backup = { ...saved, exportedAt: guide.createdAt, version: 1, format: source + ".backup" };
    expect(importBackup(JSON.stringify(backup))).toMatchObject({ format: "questrelay.backup", guides: [guide], progress: saved.progress });
    expect(() => importBackup(JSON.stringify({ ...backup, format: "different.backup" }))).toThrow();
    expect(() => importBackup(JSON.stringify({ format: "other.backup", guides: [] }))).toThrow();
    expect(() => guideFromFile(JSON.stringify({ format: "other", steps: [] }))).toThrow();
  });
});
