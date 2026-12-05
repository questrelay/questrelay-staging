import { describe, expect, it } from "vitest";
import { trainingCatalog } from "./trainingCatalog";
import { isPrimaryProfession } from "./professions";

const profession = (id: number) => trainingCatalog.professions.find(p => p.id === id)!;

describe("Forever training evidence", () => {
  it("offers each playable class a friendly mapped trainer for both sides", () => {
    expect(trainingCatalog.classes.map(c => c.id)).toEqual([1, 2, 3, 4, 5, 7, 8, 9, 11]);
    for (const cls of trainingCatalog.classes) {
      expect(cls.lessons.some(s => s.level > 1)).toBe(true);
      for (const mask of [1, 2]) expect(cls.trainers.some(t => t.factionMask & mask)).toBe(true);
    }
    const mage = trainingCatalog.classes.find(c => c.id === 8)!;
    expect(mage.lessons).toContainEqual(expect.objectContaining({spellId: 116, name: "Frostbolt", level: 4}));
    expect(mage.trainers.find(t => t.id === 328)?.spells).toContain(116);
  });

  it("distinguishes cap training, books and quests across the twelve observed professions", () => {
    expect(trainingCatalog.professions).toHaveLength(12);
    for (const p of trainingCatalog.professions) {
      expect(isPrimaryProfession(p.id), p.name).toBe(p.primary);
      expect(p.tiers.map(t => t.cap)).toEqual([75, 150, 225, 300]);
    }
    expect(profession(185).tiers[2]).toMatchObject({kind: "book", itemId: 16072, itemName: "Expert Cookbook"});
    expect(profession(129).tiers[3].questIds).toEqual([6622, 6624]);
    expect(profession(129).tiers[3].questContacts).toEqual([{questId: 6622, npcId: 12920}, {questId: 6624, npcId: 12939}]);
    expect(profession(356).tiers[3].questIds).toEqual([6607]);
    expect(profession(333).tiers[3]).toMatchObject({kind: "dungeon", trainers: []});
  });

  it("retains reviewed trainers and uses repeatable practice recipes", () => {
    expect(profession(171).tiers[3].trainers.find(t => t.id === 7948)?.factionMask).toBe(1);
    expect(profession(333).tiers[2].trainers.map(t => t.name)).toEqual(expect.arrayContaining(["Melanie Sable", "Vanessa Sellers"]));
    expect(profession(333).tiers[2].trainers.find(t => t.id === 259287)?.factionMask).toBe(1);
    expect(profession(197).actions.some(a => a.spellId === 18560)).toBe(false); // Mooncloth
    expect(profession(171).actions.some(a => a.spellId === 11479)).toBe(false); // Iron to Gold
  });

  it("preserves Forever recipe ingredients, usable skill bands and verified sources", () => {
    const potion = profession(129).actions.find(a => a.spellId === 1244431)!;
    expect(potion.materials.map(m => [m.id,m.count]).sort((a,b) => a[0]-b[0])).toEqual([[2447,1],[2678,1],[3371,1]]);
    expect(potion.trainers).toContain(2327);
    const manual = profession(129).actions.find(a => a.recipeItem?.id === 16113)?.recipeItem;
    expect(manual?.vendors?.map(v => v.id)).toEqual(expect.arrayContaining([2805, 13476]));
    const enchant = profession(333).actions.find(a => a.spellId === 7418)!;
    expect(enchant.materials).toContainEqual(expect.objectContaining({id: 247786, count: 1}));
    for (const p of trainingCatalog.professions) {
      expect(p.actions.length, p.name).toBeGreaterThan(0);
      for (let skill = 1; skill < 300; skill++) {
        expect(p.actions.some(a => a.minSkill <= skill && skill < a.greySkill), p.name + "/" + skill).toBe(true);
      }
      for (const tier of p.tiers.filter(t => t.kind !== "dungeon")) {
        for (const mask of [1, 2]) expect(tier.trainers.some(t => t.factionMask & mask), p.name + "/" + tier.cap).toBe(true);
      }
      for (const a of p.actions) {
        expect(a.greySkill, a.name).toBeGreaterThan(a.minSkill);
        if (a.kind === "craft") expect(a.materials.length, a.name).toBeGreaterThan(0);
        else expect(a.locations?.length, a.name).toBeGreaterThan(0);
      }
    }
  });

  it("locates fishing, skinnable creatures and gathering resources for skill milestones", () => {
    for (const id of [182, 186, 393, 356]) {
      const actions = profession(id).actions.filter(a => a.kind !== "craft");
      for (let rank = 1; rank < 300; rank++) {
        expect(actions.some(a => a.minSkill <= rank && rank < a.greySkill && a.locations?.length), id + "/" + rank).toBe(true);
      }
    }
  });

  it("keeps nearby gathering practice through the documented Forever skill band", () => {
    expect(profession(182).actions.find(a => a.name === "Blindweed")).toMatchObject({
      minSkill: 235, greySkill: 300, locations: expect.arrayContaining([expect.objectContaining({ zone: 8 })]),
    });
    expect(profession(186).actions.find(a => a.name === "Tin Vein")).toMatchObject({ minSkill: 65, greySkill: 130 });
    const bank = profession(356).actions.find(a => a.kind === "fish" && a.minSkill === 1);
    expect(bank?.locations).toEqual(expect.arrayContaining([
      expect.objectContaining({ zone: 1, factionMask: 1 }),
      expect.objectContaining({ zone: 85, factionMask: 2 }),
    ]));
  });
});
