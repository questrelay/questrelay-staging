import type { Dataset, EntityRef, ItemRecord, Quest } from "./types";
import { GENERATED_QUEST_OVERRIDES } from "./foreverQuestOverrides.generated";

// Tradeable recipe outputs used by the Badlands hand-ins and A Broken Trap.
// The item IDs and professions match ForeverArtisan's SeedRecipes and the
// AtlasLootClassic_Crafting recipe lists. A spell-name match alone can also
// describe a quest item, so it cannot establish this purchase alternative.
export const MARKET_CRAFTS: ReadonlyMap<number, string> = new Map([
  [2868, "Blacksmithing"], // Patterned Bronze Bracers
  [3823, "Alchemy"],       // Lesser Invisibility Potion
  [3829, "Alchemy"],       // Frost Oil
  [4389, "Engineering"],   // Gyrochronatom
  [15994, "Engineering"],  // Thorium Widget
]);

// Engineers create these units with an item. A recorded sighting is not
// a place a player can return to for the parts they drop.
export const ENGINEERING_SUMMONS: ReadonlySet<number> = new Set([
  2674, // Advanced Target Dummy
  2676, // Compact Harvest Reaper
]);

export interface QuestOverride {
  common?: Partial<Quest>;
  alliance?: Partial<Quest>;
  horde?: Partial<Quest>;
}

function npc(id: number, name: string, x: number, y: number): EntityRef {
  return {
    type: "npc",
    id,
    name,
    zone: 3,
    area: 3,
    x,
    y,
    locations: [{ zone: 3, area: 3, x, y, count: 1 }],
  };
}

function npcLocations(id: number, name: string, points: [number, number][]): EntityRef {
  const locations = points.map(([x, y]) => ({ zone: 3, area: 3, x, y, count: 1 }));
  return {
    type: "npc",
    id,
    name,
    zone: 3,
    area: 3,
    x: points[0][0],
    y: points[0][1],
    locations,
  };
}

// Malevolent Mirage is a roaming elite with many possible spawn points. The
// planner picks the spawn nearest the player's route position.
const MALEVOLENT_MIRAGE_LOCATIONS: [number, number][] = [
  [14.5, 77.9], [14.7, 72.7], [14.7, 77.2], [14.9, 74.4], [15.6, 75.2],
  [15.8, 74.3], [16.5, 78.5], [25.7, 72.2], [27.6, 73.1], [29.7, 74.2],
  [30.0, 75.1], [30.6, 73.0], [30.8, 72.3], [30.9, 75.0], [31.0, 75.8],
  [31.3, 74.4], [31.6, 73.7], [31.9, 69.7], [32.1, 74.9], [32.3, 76.8],
  [32.4, 70.5], [32.7, 75.6], [32.9, 73.7], [33.1, 48.5], [33.2, 73.1],
  [33.9, 44.4], [34.0, 45.5], [34.7, 44.2], [35.6, 44.9], [36.0, 43.8],
  [36.8, 42.5], [37.0, 40.6], [38.0, 48.8], [38.2, 46.0], [38.2, 46.6],
  [65.2, 36.7], [66.2, 38.0],
];

// New Forever quests that start from an item and have no start/end in the
// client-derived quest file. Keep known corrections here.
const MALEVOLENT_MIRAGE = npcLocations(269756, "Malevolent Mirage", MALEVOLENT_MIRAGE_LOCATIONS);
const MUS_HALE = npc(269647, "Mus'hale", 4.1, 45.6);
const DORGARON = npc(269577, "Dorgaron", 54.6, 12.9);

export const QUEST_OVERRIDES: Record<number, QuestOverride> = {
  ...GENERATED_QUEST_OVERRIDES,
  97821: {
    common: {
      sourceItem: 278744,
      start: MALEVOLENT_MIRAGE,
      rewardMoney: 4500,
      rewardItems: [{ id: 277844, count: 1, choice: false }],
    },
    alliance: { end: DORGARON },
    horde: { end: MUS_HALE },
  },
};

export const EXTRA_ITEMS: Record<string, ItemRecord> = {
  "278744": {
    id: 278744,
    name: "Mirage Mirror",
    itemLevel: 40,
    requiredLevel: 35,
    sources: [
      {
        type: "npc",
        id: 269756,
        chance: 1,
        locations: MALEVOLENT_MIRAGE_LOCATIONS.map(([x, y]) => ({ zone: 3, area: 3, x, y, count: 1 })),
      },
    ],
  },
  "277844": {
    id: 277844,
    name: "Mirage Mirror",
    itemLevel: 40,
    requiredLevel: 35,
    sources: [],
  },
};

/** Apply the faction-independent corrections to the dataset used by the UI. */
export function applyCommonQuestOverrides(dataset: Dataset): Dataset {
  let changed = false;
  const quests = dataset.quests.map((quest) => {
    const override = QUEST_OVERRIDES[quest.id];
    if (!override?.common) return quest;
    changed = true;
    return { ...quest, ...override.common };
  });
  if (!changed) return dataset;
  return {
    ...dataset,
    quests,
    questById: new Map(quests.map((quest) => [quest.id, quest])),
    items: { ...dataset.items, ...EXTRA_ITEMS },
  };
}
