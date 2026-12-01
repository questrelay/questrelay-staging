import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { canLootNpc } from "./combat";
import { parseProfile } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import { openingBagItems, questLogReady } from "./questInventory";
import type { Dataset } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("preserves documented farms outside the first twelve item sources", () => {
  // Silk Cloth from Lost One Seers and Troll Tribal Necklaces from Vilebranch Headhunters.
  for (const [itemId, npcId, zone] of [[4306, 761, 8], [9259, 2641, 47]]) {
    const source = world.items[itemId].sources.find(s => s.type === "npc" && s.id === npcId);
    expect(source?.chance).toBeGreaterThan(0);
    expect(source?.locations?.some(p => p.zone === zone)).toBe(true);
    expect(world.npcs[npcId]?.name).toBeTruthy();
  }
});

it.each([0, 14])("farms Caught! from attackable mobs on each side with %i of 15 Silk Cloth held", async held => {
  const quest = world.questById.get(4449)!;
  const data = { ...world, quests: [quest], questById: new Map([[quest.id, quest]]),
    dungeons: [], repeatables: [], mobReputation: [] };
  const camp = world.items[4306].sources.find(s => s.type === "npc" && s.id === 754)!.locations![0];
  for (const race of [1, 2]) {
    const guide = await planRoute(data, {
      character: { ...camp, name: "Tester", source: "addon", race, class: 1, level: 46, xp: 0, professions: [],
        questsDone: [], questLog: [{ title: quest.name, questId: quest.id, objectives: [
          { text: `${held}/15 Silk Cloth`, done: false }, { text: "8/8 Dark Iron Geologist slain", done: true },
        ] }] },
      preferences: { ...defaultPreferences(46), targetLevel: 47, dungeons: [], mandatoryDungeons: [], reputationGoals: [] },
    });
    const collection = guide.steps.find(step => step.kind === "collect" && step.questId === quest.id);
    expect(collection).toBeDefined();
    expect(guide.steps.filter(step => step.kind === "kill" && step.questId === quest.id)).toEqual([]);
    const source = world.items[4306].sources.find(s => s.type === "npc" && collection?.detail?.startsWith(`Loot from ${world.npcs[s.id]?.name} ·`));
    expect(source).toBeDefined();
    expect(canLootNpc(world, source!.id, 46, "solo", quest.level, race)).toBe(true);
    // A Horde player can finish one cloth here. Farming all fifteen on the lone guard incurs repeated waits.
    expect(source!.id === 754).toBe(race === 2 && held === 14);
  }
});

it("retains neutral wildlife, At War trading factions, and an opposing city's guards", () => {
  for (const race of [1, 2, 95, 96]) {
    expect(canLootNpc(world, 454, 60, "solo", 60, race)).toBe(true); // Young Goretusk
    expect(canLootNpc(world, 4624, 60, "solo", 60, race)).toBe(true); // Booty Bay Bruiser
    expect(canLootNpc(world, 754, 60, "solo", 60, race)).toBe(race === 2 || race === 96);
  }
  const hostile = { id: 72, name: "Stormwind", standing: 1, value: -12000, min: -42000, max: -6000 };
  expect(canLootNpc(world, 754, 60, "solo", 60, 1, [hostile])).toBe(true);
});

it("keeps objects in their own ID space and resolves the names of mapped containers", () => {
  const container = world.items[20807].sources.find(s => s.type === "item" && s.id === 20805);
  expect(container).toBeDefined();
  expect(container?.locations ?? []).toHaveLength(0);
  expect(world.objects[2843]?.name).toBe("Battered Chest");
});

it("keeps quest-bound and pickup-bound items out of auction procurement", () => {
  expect(world.items[11562].auctionRestricted).toBe(true); // Crystal Restore
  expect(world.items[22047].auctionRestricted).toBe(true); // Top Piece of Lord Valthalak's Amulet
  expect(world.items[3829].auctionRestricted).toBeFalsy(); // Frost Oil
});

it("does not invent Silk Cloth from a finished geologist counter when the item row is absent", () => {
  const entry = { questId: 4449, title: "Caught!", objectives: [{ text: "Dark Iron Geologist slain: 8/8", done: true }] };
  expect(questLogReady(entry, world.questById.get(4449))).toBe(false);
  const profile = { ...emptyCharacter(), questLog: [{ ...entry, readyForTurnIn: false }] };
  expect(openingBagItems(profile, world).has(4306)).toBe(false);
});

it("imports only positive integer spell IDs from a recipe observation", () => {
  const profile = parseProfile(JSON.stringify({ knownSpells: [1229432, 1229432, -1, 0, "1230171", null, 1230171] }), world);
  expect(profile.knownSpells).toEqual([1229432, 1230171]);
  expect(parseProfile("{}", world).knownSpells).toBeUndefined();
});
