import { beforeAll, describe, expect, it, vi } from "vitest";
import { dropsOneAtATime, lootIdleMinutes } from "./lootTiming";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

describe("respawn waits for random quest loot", () => {
  it("charges the chance of exhausting a camp while looking for a single drop", () => {
    // One 2-mob wave misses 1/4 of the time. The expected number of waits is 1/3.
    expect(lootIdleMinutes(1, 0.5, false, 2, 310, 10)).toBeCloseTo(5 / 3, 10);
    expect(lootIdleMinutes(1, 0.3, false, 2, 310, 10)).toBeCloseTo(5 * 0.49 / 0.51, 10);
    // Walking one minute farther to four otherwise identical mobs pays for itself.
    expect(1 + lootIdleMinutes(1, 0.5, false, 4, 310, 10)).toBeLessThan(5 / 3);
  });

  it("counts partial progress across waves for verified single-unit rolls", () => {
    expect(lootIdleMinutes(2, 0.5, true, 2, 310, 10)).toBeCloseTo(11 / 9 * 5, 10);
    expect(lootIdleMinutes(10, 0.5, true, 1, 300, 10)).toBeCloseTo(19 * 5);
    expect(lootIdleMinutes(2, 0.999999, true, 2, 310, 10)).toBeGreaterThan(0);
    expect(lootIdleMinutes(100, 0.5, true, 5, 30, 10)).toBe(0);
  });

  it("keeps an optimistic first-drop bound for unknown stack sizes without treating yields as probabilities", () => {
    expect(lootIdleMinutes(2, 0.5, false, 2, 310, 10)).toBe(5);
    expect(lootIdleMinutes(4, 2, false, 2, 310, 10)).toBe(0);
    expect(lootIdleMinutes(3, 1, true, 2, 310, 10)).toBe(5);
  });

  it("credits mandatory kills while allowing an unsuccessful last wave to incur another wait", () => {
    expect(lootIdleMinutes(1, .5, true, 2, 310, 10, 3)).toBeCloseTo(5 * (1 + 1 / 12), 10);
    expect(lootIdleMinutes(2, .5, true, 2, 310, 10, 3)).toBeCloseTo(5 * (1 + .25 * 11 / 9 + .5 / 3), 10);
  });
});

describe("Forever farming routes", () => {
  let world: Dataset;
  beforeAll(async () => {
    vi.stubGlobal("fetch", fetchForeverFixture);
    try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
  });

  it("rates both Boxes of Assorted Parts as random sources of a Bronze Tube", () => {
    for (const id of [19019, 19020]) {
      expect(world.items[4371].sources.find(s => s.type === "object" && s.id === id)?.chance).toBeCloseTo(.94 / 3);
      expect(world.items[4363].sources.find(s => s.type === "object" && s.id === id)?.chance).toBe(.3);
    }
  });

  it("keeps stackable cloth outside the single-unit model even with a fractional yield", () => {
    const silk = world.items[4306].sources.find(s => s.type === "npc" && s.id === 754)!;
    expect(silk.chance).toBeGreaterThan(0);
    expect(silk.chance).toBeLessThan(1);
    // The Rebel Watchman row can award one or two cloth in a successful roll.
    expect(dropsOneAtATime(4306, 754)).toBe(false);
    expect(dropsOneAtATime(5203, 3566)).toBe(true);
  });

  it.each([
    { id: 861, npc: "Flatland Prowler", race: 6, zone: 215, x: 48.56, y: 28.22, toX: 51.92, toY: 31.26 },
    { id: 423, npc: "Moonrage Glutton", race: 5, zone: 130, x: 46.63, y: 28.36, toX: 42.15, toY: 29.40 },
  ])("walks to the denser $npc camp when the character starts at the smaller camp", async c => {
    const quest = world.questById.get(c.id)!;
    // Carry only this quest; preserve the shipped drops, two camps, terrain and contacts.
    const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]), dungeons: [],
      dungeonById: new Map(), mobReputation: [], repeatables: [] };
    const guide = await planRoute(data, { character: { ...emptyCharacter(c.race, 1, quest.level), source: "addon",
      zone: c.zone, x: c.x, y: c.y, questsDone: quest.preAll, bagItems: c.id === 423 ? { 3157: 3 } : {},
      questLog: [{ questId: quest.id, title: quest.name, readyForTurnIn: false }] },
      preferences: defaultPreferences(quest.level + 1) }, { background: true });
    expect(guide.steps.find(s => s.kind === "collect" && s.questId === quest.id)).toMatchObject({
      x: c.toX, y: c.toY, detail: expect.stringContaining(c.npc),
    });
  });
});
