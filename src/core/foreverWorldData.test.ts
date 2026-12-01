import { readdir } from "node:fs/promises";
import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { characterIcon } from "./characterIcons";
import { factionAvailable, hasRace, loadDataset, raceClassAllowed, startZoneFor } from "./data";
import { sanitizeProfile } from "./guide";
import { startingReputation } from "./reputationSources";
import type { Dataset } from "./types";

let world: Dataset;

beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); }
  finally { vi.unstubAllGlobals(); }
});

it("ships an icon for every playable race and class in the character editor", async () => {
  const files = await readdir(new URL("../../public/character-icons/", import.meta.url));
  const urls = files.map(name => `${import.meta.env.BASE_URL}character-icons/${name}`);
  for (const race of world.meta.races) expect(urls, race.name).toContain(characterIcon("race", race.id));
  for (const cls of world.meta.classes) expect(urls, cls.name).toContain(characterIcon("class", cls.id));
});

it("offers actual bind contacts at Goldshire, Kharanos and Dalaran", () => {
  const ids = new Set(world.inns.map(inn => inn.id));
  for (const keeper of [295, 1247, 28687, 32413]) expect(ids.has(keeper)).toBe(true);
  for (const assistant of [6778, 6806, 28686, 32411]) expect(ids.has(assistant)).toBe(false);
  expect(world.inns.filter(inn => !world.npcs[inn.id] || !world.zoneById.has(inn.zone))).toEqual([]);
});

it("reports the size of the catalogs distributed with the planner", () => {
  expect(world.meta.counts.npcs).toBe(Object.keys(world.npcs).length);
  expect(world.meta.counts.objects).toBe(Object.keys(world.objects).length);
});

it("offers the client-supported race and class combinations", () => {
  for (const [race, cls] of [[2, 8], [3, 7], [5, 2], [7, 5], [8, 5], [8, 9], [95, 8], [96, 7]])
    expect(raceClassAllowed(world, race, cls)).toBe(true);
  for (const [race, cls] of [[4, 2], [5, 3], [6, 4], [6, 5], [7, 3], [95, 7], [96, 8]])
    expect(raceClassAllowed(world, race, cls)).toBe(false);
});

it.each([[95, 8, 92481, 72, 3100], [96, 7, 92484, 76, 2000]])(
  "preserves Skyborne race %i on import, including quest and faction eligibility",
  (race, cls, quest, home, base) => {
    const player = sanitizeProfile({ race, class: cls }, world);
    const enemy = home === 72 ? 76 : 72;
    expect(player.race).toBe(race);
    expect(startZoneFor(world, race)).toBe(16593);
    expect(hasRace(world.questById.get(quest)!, race)).toBe(true);
    expect(hasRace(world.questById.get(quest)!, race === 95 ? 96 : 95)).toBe(false);
    expect(hasRace(world.questById.get(92474)!, 1)).toBe(false);
    expect(factionAvailable(world.factionById.get(home)!, race)).toBe(true);
    expect(factionAvailable(world.factionById.get(enemy)!, race)).toBe(false);
    const standings = startingReputation(world, player);
    expect(standings.get(home)).toBe(base);
    expect(standings.get(enemy)).toBe(-42000);
  },
);
