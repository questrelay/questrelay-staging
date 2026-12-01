import { afterEach, expect, it, vi } from "vitest";
import { createProgress, defaultPreferences, defaultSettings, emptyCharacter } from "./guide";
import * as storage from "./storage";
import type { Guide } from "./types";

function guide(id: string, count: number): Guide {
  return {
    format: "questrelay", version: 1, edition: "forever", id, name: "Éclaireur 星", createdAt: "2026-07-01T00:00:00Z",
    character: emptyCharacter(), preferences: defaultPreferences(60),
    steps: Array.from({ length: count }, (_, i) => ({ id: `step-${i}`, kind: "collect", zone: 33,
      zoneName: "Stranglethorn Vale", title: "Collect Singing Blue Crystal ×10", detail: "Venture Company Mining" })),
    summary: { startLevel: 1, targetLevel: 60, reachedLevel: 60, totalXp: 400, questCount: 1, stepCount: count,
      estimatedMinutes: 5, zones: [], xpBreakdown: { quests: 400, mobs: 0, exploration: 0, dungeons: 0 },
      professions: [], levelCurve: [], dungeons: 0, classQuests: 0, reputations: [] },
  };
}

function browserStorage(limit = 60_000) {
  const entries = new Map<string, string>();
  let blocked = "";
  const open = () => vi.stubGlobal("localStorage", {
    get length() { return entries.size; },
    key: (index: number) => [...entries.keys()][index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    removeItem: (key: string) => entries.delete(key),
    setItem(key: string, value: string) {
      const used = [...entries].reduce((bytes, [k, raw]) => bytes + (k === key ? 0 : raw.length), 0);
      if (used + value.length > limit || key === blocked) throw new DOMException("Storage full", "QuotaExceededError");
      entries.set(key, value);
    },
  });
  open();
  return { entries, open, block: (key: string) => { blocked = key; } };
}

afterEach(() => vi.unstubAllGlobals());

it("retains long routes and Unicode names across a reload when their JSON exceeds the available space", () => {
  const browser = browserStorage();
  const large = guide("long", 2_000);
  expect(JSON.stringify(large).length).toBeGreaterThan(250_000);
  storage.saveGuides([large]);
  browser.open();
  expect(storage.loadGuides()).toEqual([large]);
  const backup = storage.exportBackup(defaultSettings(), storage.loadGuides(), large.id, {}, null);
  expect(storage.importBackup(backup).guides).toEqual([large]);
});

it("rolls back a backup restore when a later field cannot be saved", () => {
  const browser = browserStorage();
  const first = guide("first", 3), next = guide("next", 5);
  const backup = (g: Guide) => storage.importBackup(storage.exportBackup(defaultSettings(), [g], g.id,
    { [g.id]: createProgress(g) }, null));
  storage.persistBackup(backup(first));
  const previous = new Map(browser.entries);
  browser.block(storage.storageKeys().progress);
  expect(() => storage.persistBackup(backup(next))).toThrow();
  browser.open();
  expect(browser.entries).toEqual(previous);
  expect(storage.loadGuides()).toEqual([first]);
});

it("merges an older JSON guide into an existing compressed library after a reload", () => {
  const browser = browserStorage();
  const large = guide("long", 2_000), old = guide("old", 2);
  storage.saveGuides([large]);
  browser.entries.set("priorplanner.v1.guides", JSON.stringify([{ ...old, format: "priorplanner" }]));
  browser.open();
  expect(storage.loadGuides()).toEqual([large, old]);
  expect(browser.entries.has("priorplanner.v1.guides")).toBe(false);
});
