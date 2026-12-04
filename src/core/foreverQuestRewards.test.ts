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

it("pays the Darkmoon voucher in tickets from the currency tab", () => {
  expect(data.questById.get(7905)).toMatchObject({
    rewardItems: [],
    rewardCurrencies: [{ id: 515, name: "Darkmoon Prize Ticket", count: 5 }],
  });
});

it("preserves the reviewed base rewards for optional, encounter and retired quests", () => {
  for (const [id, xp] of [[912, 230], [5122, 0], [5125, 21900], [7562, 625], [7621, 0], [7641, 650],
    [7645, 650], [7666, 0], [7703, 22200], [7785, 0]]) expect(data.questById.get(id)?.xp, String(id)).toBe(xp);
  expect(data.questById.get(7962)?.reputationRewards).toEqual([{ faction: 72, amount: 150 }]);
  expect(data.questById.get(9123)?.reputationRewards).toEqual([{ faction: 529, amount: 200 }]);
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
