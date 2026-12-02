import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function turnIn(id: number, race: number, cls: number, umbrella: number, standing: number, ready = true) {
  const quest = world.questById.get(id)!;
  const p = quest.end!.locations[0];
  const data = { ...world, quests: [quest], questById: new Map([[id, quest]]), dungeons: [], repeatables: [], mobReputation: [] };
  const factions = [...new Set([umbrella, ...quest.reputationRewards.map(r => r.faction)])];
  const character = { ...emptyCharacter(race, cls, quest.level), zone: p.zone, x: p.x, y: p.y,
    questsDone: [...quest.preAny, ...quest.preAll], questLog: ready ? [{ questId: id, title: quest.name, readyForTurnIn: true }] : [],
    bagItems: { ...Object.fromEntries(quest.objectives.filter(o => o.type === "item").map(o => [o.target!, o.amount])),
      ...(quest.requiredParcel && { [quest.requiredParcel]: 1 }) },
    reputations: factions.map(faction => ({ id: faction, name: String(faction),
      value: faction === umbrella ? standing : 9000, standing: faction === umbrella && standing >= 21000 ? 7 : 6,
      min: faction === umbrella && standing >= 21000 ? 21000 : 9000, max: faction === umbrella && standing >= 21000 ? 42000 : 21000 })) };
  return planRoute(data, { character, preferences: { ...defaultPreferences(quest.level + 1),
    reputationGoals: factions.map(factionId => ({ factionId, target: "exalted" as const })) } });
}

it("keeps Old Fire-Eye's two city rewards and their respective shares on the Undead paladin route", async () => {
  const guide = await turnIn(95140, 5, 2, 67, 20990);
  expect(guide.steps.filter(s => s.kind === "turnin").map(s => s.questId)).toEqual([95140]);
  expect(Object.fromEntries(guide.summary.reputations.map(r => [r.factionId, r.earned])))
    .toMatchObject({ 67: 21046.25, 68: 9168.75, 76: 9112.5, 81: 9056.25, 530: 9056.25, 2787: 9150 });
  const capped = await turnIn(95140, 5, 2, 67, 21000);
  expect(capped.summary.reputations.find(r => r.factionId === 67)?.earned).toBe(21000);
  expect(capped.summary.reputations.find(r => r.factionId === 68)?.earned).toBe(9168.75);
  for (const [race, cls] of [[5, 1], [1, 2]]) {
    const wrong = await turnIn(95140, race, cls, 67, 20990, false);
    expect(wrong.steps.some(s => s.questId === 95140)).toBe(false);
  }
});

it("adds the allied city shares to the Alliance Loch Modan quest without duplicating Ironforge", async () => {
  const guide = await turnIn(199, 3, 1, 469, 21000);
  expect(guide.steps.some(s => s.kind === "turnin" && s.questId === 199)).toBe(true);
  expect(Object.fromEntries(guide.summary.reputations.map(r => [r.factionId, r.earned])))
    .toMatchObject({ 47: 9100, 54: 9025, 69: 9025, 72: 9025, 469: 21000 });
  const notAlliance = await turnIn(199, 6, 1, 469, 21000, false);
  expect(notAlliance.steps.some(s => s.questId === 199)).toBe(false);
});
