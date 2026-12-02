import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset, xpForLevel } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let data: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { data = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it.each([
  [7064, 51, 11900], // Maraudon, Princess Theradras already slain.
  [7064, 56, 9520], // Five levels above the quest.
  [7064, 51, 11900, 9000], // One hand-in now reaches level 52 without additional kills.
  [734, 42, 0], // The Badlands introduction pays no XP.
])("credits quest %i at player level %i with %i XP", async (id, level, expected, remaining = 0) => {
  const quest = data.questById.get(id)!;
  const world = { ...data, quests: [quest], questById: new Map([[id, quest]]), children: new Map(),
    repeatables: [], mobReputation: [], dungeons: [], dungeonById: new Map() };
  const character = { ...emptyCharacter(6, 1, level), zone: quest.end!.zone!, x: quest.end!.x!, y: quest.end!.y!,
    xp: remaining ? xpForLevel(data.meta, level) - remaining : 0,
    questLog: [{ questId: id, title: quest.name, readyForTurnIn: true }] };
  const guide = await planRoute(world, { character, preferences: defaultPreferences(level + 1) }, { background: true });
  const handin = guide.steps.find(s => s.kind === "turnin" && s.questId === id);
  expect(handin?.npcId).toBe(quest.end!.id);
  expect(handin?.xp ?? 0).toBe(expected);
  if (remaining) {
    expect(guide.summary.reachedLevel).toBe(level + 1);
    expect(guide.summary.xpBreakdown.mobs).toBe(0);
  }
});
