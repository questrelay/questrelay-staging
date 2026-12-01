import { expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { hasClass, hasRace, loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";

it("keeps the mine with Dughan and sends a ready paladin to Ada after her surrender", async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const data = await loadDataset();
    const quest = data.questById.get(95771)!;
    expect(quest.unresolvedRequirements).toBeUndefined();
    expect(quest.objectives).toEqual([]);
    expect(quest.routeRestriction).toMatch(/surrender/i);
    expect(quest.start?.instruction).toMatch(/Brother Romulus.*Charred Note.*Ada/i);
    expect(quest.start?.id).toBe(205153);
    expect(quest.end).toMatchObject({ id: 205153, zone: 10, x: 4.37, y: 28.49 });
    expect(quest.rewardItems).toEqual([{ id: 270298, count: 1, choice: false }]);
    expect(data.items[270298]).toMatchObject({ name: "Unholy Icon", auctionRestricted: true });
    expect(hasClass(quest, 2)).toBe(true);
    expect(hasClass(quest, 1)).toBe(false);
    expect(hasRace(quest, 5)).toBe(false);
    expect(data.questById.get(62)?.objectives[0]).toMatchObject({ type: "trigger", text: "Scout through the Fargodeep Mine" });

    const world = { ...data, quests: [quest], questById: new Map([[quest.id, quest]]), children: new Map(),
      dungeons: [], repeatables: [], mobReputation: [] };
    const character = { ...emptyCharacter(1, 2, 10), source: "addon" as const, zone: 10, x: 4.37, y: 28.49 };
    const preferences = { ...defaultPreferences(10), targetLevel: 11, includeClassQuests: true, dungeons: [], mandatoryDungeons: [] };
    for (const ready of [undefined, false, true]) {
      const questLog = ready === undefined ? [] : [{ questId: quest.id, title: quest.name, objectives: [], readyForTurnIn: ready }];
      const guide = await planRoute(world, { character: { ...character, questLog }, preferences });
      const steps = decodeGuide(encodeGuide(guide)).steps.filter(step => step.questId === quest.id);
      if (ready) {
        expect(steps.map(s => s.kind)).toEqual(["turnin"]);
        expect(steps[0]).toMatchObject({ npcId: 205153, zone: 10, x: 4.37, y: 28.49 });
      } else {
        expect(steps).toEqual([]);
      }
    }
  } finally { vi.unstubAllGlobals(); }
});
