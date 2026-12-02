import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { parseProfile } from "./addon";
import { loadDataset } from "./data";
import { sanitizeProfile } from "./guide";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});
const observed = { build: 71139, spellId: 2645, level: 35, active: false, canActivate: true, mana: 150, manaCost: 100, castMs: 1000 };
const imported = (classTravel: unknown, cls = 7, level = 35) => parseProfile(JSON.stringify({ name: "Rider", race: 6, class: cls, level, classTravel }), world);

it("preserves the observed Ghost Wolf cost and improved cast through clipboard and saved variables", () => {
  const profile = imported(observed);
  expect(profile.classTravel).toEqual(observed);
  const saved = 'QuestRelayProfileJSON = ' + JSON.stringify(JSON.stringify({ ...profile, classTravel: observed }));
  expect(parseProfile(saved, world).classTravel).toEqual(observed);
  expect(imported({ ...observed, mana: 0, active: true, canActivate: false }).classTravel?.active).toBe(true);
  expect(sanitizeProfile({ ...profile, source: "manual" }, world).classTravel).toBeUndefined();
});

it("keeps historical profiles and unverified travel snapshots at their previous pace", () => {
  for (const value of [undefined, null, { ...observed, build: 71140 }, { ...observed, spellId: 33388 },
    { ...observed, castMs: -1 }, { ...observed, castMs: 3001 }, { ...observed, level: 34 }, { ...observed, manaCost: 0 },
    { ...observed, mana: 0 }, { ...observed, active: true }, { ...observed, canActivate: false }])
    expect(imported(value).classTravel).toBeUndefined();
  expect(imported(observed, 8).classTravel).toBeUndefined();
  expect(imported({ ...observed, level: 18 }, 7, 18).classTravel).toBeUndefined();
});
