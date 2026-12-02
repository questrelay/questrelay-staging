import { afterEach, expect, it, vi } from "vitest";
import { advanceStep, createProgress, currentStep, defaultPreferences, defaultSettings, emptyCharacter, latestSnapshot, nextSteps, olderThanGuideProgress, progressFraction } from "./guide";
import * as storage from "./storage";
import { changeLibrary } from "./libraryTransactions";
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

it("initializes a guide with its character's level and XP when another character is synced", () => {
  const saved = guide("mining", 3);
  saved.character = { ...emptyCharacter(6, 1, 47), name: "Newby", realm: "Forever", xp: 8450 };
  saved.summary.startLevel = 47;
  const newer = { ...saved.character, level: 48, xp: 217 };
  for (const other of [null, { ...newer, name: "Other" }, { ...newer, realm: "Classic" }]) {
    expect(createProgress(saved, other)).toMatchObject({ level: 47, xp: 8450 });
  }
  expect(createProgress(saved, { ...newer, realm: "FOREVER" })).toMatchObject({ level: 48, xp: 217 });
});

it("resumes at the same unfinished step on the dashboard, in the preview and when advancing", () => {
  const saved = guide("mining", 5);
  const progress = { ...createProgress(saved), completed: ["step-0", "step-1", "obsolete", "step-1"] };
  for (const currentStepId of ["removed-step", null]) {
    const restored = { ...progress, currentStepId };
    expect(currentStep(saved, restored)?.id).toBe("step-2");
    expect(nextSteps(saved, restored, 1).map(s => s.id)).toEqual(["step-3"]);
    expect(advanceStep(restored, saved).currentStepId).toBe("step-3");
    expect(progressFraction(saved, restored)).toBe(2 / 5);
  }
  const complete = { ...progress, currentStepId: null, completed: saved.steps.map(s => s.id) };
  expect(advanceStep(complete, saved, -1).currentStepId).toBe("step-4");
});

it("dates a sync by its game capture even after a manual step edit, with level and XP as the fallback", () => {
  const saved = guide("mine", 2);
  const capture = "2026-12-01T12:00:00Z";
  const current = { ...saved.character, source: "addon" as const, level: 49, xp: 1000, updatedAt: capture };
  const progress = { ...createProgress(saved), level: 49, xp: 1000, profileCapturedAt: capture, updatedAt: "2026-12-10T12:00:00Z" };
  saved.character = { ...current, name: "Newby" };
  for (const patch of [{ level: 48, xp: 60000 }, { level: 49, xp: 100 }]) {
    const old = { ...current, ...patch, updatedAt: undefined };
    expect(latestSnapshot(current, old)).toBe(current);
    expect(olderThanGuideProgress(saved, progress, old)).toBe(true);
    expect(createProgress(saved, { ...old, name: "Newby" })).toMatchObject({ level: 49, xp: 1000 });
  }
  for (const updatedAt of ["2026-12-01T13:00:00Z", undefined]) {
    const levelUp = { ...current, level: 50, xp: 20, updatedAt };
    expect(latestSnapshot(current, levelUp)).toBe(levelUp);
    expect(olderThanGuideProgress(saved, progress, levelUp)).toBe(false);
  }
  const manual = { ...current, source: "manual" as const, level: 47, xp: 0 };
  expect(latestSnapshot(current, manual)).toBe(manual);
  expect(olderThanGuideProgress(saved, progress, manual)).toBe(false);
});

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

it("keeps the prior addon character and its guide progress together if a sync exceeds storage quota", () => {
  const browser = browserStorage();
  const saved = guide("mine", 2);
  const previous = createProgress(saved);
  storage.saveProfile(saved.character, { mine: previous });
  browser.block(storage.storageKeys().progress);
  expect(() => storage.saveProfile({ ...saved.character, level: 49 }, { mine: { ...previous, level: 49 } })).toThrow();
  expect(storage.loadProfile()).toEqual(saved.character);
  expect(storage.loadProgressMap()).toEqual({ mine: previous });
});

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

function installOrderedLocks() {
  let queue: Promise<unknown> = Promise.resolve();
  vi.stubGlobal("navigator", { locks: { request<T>(_name: string, task: () => T) {
    const result = queue.then(task);
    queue = result.catch(() => undefined);
    return result;
  } } });
}

it("commits queued progress against stored values and leaves compressed guide bytes untouched", async () => {
  const browser = browserStorage();
  installOrderedLocks();
  const large = guide("large", 2_000);
  storage.persistGuideLibrary([large], large.id, { large: createProgress(large) });
  const key = storage.storageKeys().guides, packed = browser.entries.get(key);
  expect(packed).toMatch(/^deflate1:/);
  browser.block(key);
  const mark = (id: string) => changeLibrary(null, current => ({
    ...current, progress: { ...current.progress, large: { ...current.progress.large,
      completed: [...current.progress.large.completed, id] } },
  }));
  await Promise.all([mark("step-0"), mark("step-1")]);
  expect(storage.loadProgressMap().large.completed).toEqual(["step-0", "step-1"]);
  expect(browser.entries.get(key)).toBe(packed);
});

it("leaves an unreadable stored guide intact when a pending mutation reads the library", async () => {
  const browser = browserStorage();
  installOrderedLocks();
  browser.entries.set(storage.storageKeys().guides, "truncated");
  const edit = vi.fn(() => ({ guides: [], active: null, progress: {} }));
  await expect(changeLibrary(null, edit)).rejects.toThrow();
  expect(edit).not.toHaveBeenCalled();
  expect(browser.entries.get(storage.storageKeys().guides)).toBe("truncated");
});

it("recovers after a rejected multi-field write before applying the next tab's edit", async () => {
  const browser = browserStorage();
  installOrderedLocks();
  const first = guide("first", 4), second = guide("second", 3);
  storage.persistGuideLibrary([first], first.id, { first: createProgress(first) });
  browser.block(storage.storageKeys().active);
  const saving = changeLibrary(null, current => ({
    ...current, guides: [second, ...current.guides], active: second.id,
  }));
  const progress = changeLibrary(null, current => ({ ...current, progress: {
    first: { ...current.progress.first, completed: ["step-1"] },
  } }));
  await expect(saving).rejects.toThrow();
  expect((await progress).accepted).toBe(true);
  expect(storage.loadGuides()).toEqual([first]);
  expect(storage.loadActiveGuideId()).toBe(first.id);
  expect(storage.loadProgressMap().first.completed).toEqual(["step-1"]);
});
