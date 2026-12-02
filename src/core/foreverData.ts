import type { Dataset, EntityRef, ItemRecord, Quest, QuestObjective } from "./types";
import { GENERATED_QUEST_OVERRIDES } from "./foreverQuestOverrides.generated";

// Tradeable recipe outputs used by quest hand-ins.
// The item IDs and professions match ForeverArtisan's SeedRecipes and the
// AtlasLootClassic_Crafting recipe lists. A spell-name match alone can also
// describe a quest item, so it cannot establish this purchase alternative.
export const MARKET_CRAFTS: ReadonlyMap<number, string> = new Map([
  [2841, "Mining"], // Bronze Bar, made with Smelt Bronze (2659)
  [3575, "Mining"], // Iron Bar, made with Smelt Iron (3307)
  [12359, "Mining"], // Thorium Bar, made with Smelt Thorium (16153)
  [12655, "Enchanting"], // Enchanted Thorium Bar, produced by Enchanted Thorium (17180)
  [2868, "Blacksmithing"], // Patterned Bronze Bracers
  [3823, "Alchemy"],       // Lesser Invisibility Potion
  [3829, "Alchemy"],       // Frost Oil
  [4389, "Engineering"],   // Gyrochronatom
  [15994, "Engineering"],  // Thorium Widget
  [13459, "Alchemy"],     // Greater Shadow Protection Potion
  [10008, "Tailoring"],    // White Bandit Mask
  [5739, "Leatherworking"], // Barbaric Harness
  [3855, "Blacksmithing"], // Massive Iron Axe
]);

// Unbound hand-in supplies with verified Forever item identities. Disenchanting
// and vendor goods can be bought at auction even without a create-item spell.
const MARKET_SUPPLIES = new Set([
  13724, // Enriched Manna Biscuit is tradable even below the vendor standing.
  11135, 17028, 4600, 4470, 4471, 12360, 14344, 12238, 13422,
  // Unbound leathers and scales. The ability to buy them is independent of training.
  2318, 2319, 4234, 4304, 8165, 8170, 12607, 15408, 15416, 17012,
  // These drops require an item to loot personally, but are unbound and can be traded.
  12430, 12431, 12432, 12433, 12434, 12435, 12436, 20384,
]);

export function canShopForQuestItem(dataset: Dataset, itemId: number, hasSource: boolean): boolean {
  const item = dataset.items[itemId];
  return !item?.auctionRestricted && (MARKET_CRAFTS.has(itemId) || MARKET_SUPPLIES.has(itemId) || (!hasSource && Boolean(item?.crafted)));
}

// Engineers create these units with an item. A recorded sighting is not
// a place a player can return to for the parts they drop.
export const ENGINEERING_SUMMONS: ReadonlySet<number> = new Set([
  2673, // Target Dummy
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
  // Horde hands the note to Shara Blazen in Tarren Mill. Alliance returns to Southshore.
  // https://foreverdb.net/quest/95534-strahnbrad-mystery
  95534: {
    alliance: { end: { type: "npc", id: 2378, name: "Kundric Zanden", zone: 267, area: 267, x: 48.7, y: 59.1,
      locations: [{ zone: 267, area: 267, x: 48.7, y: 59.1 }] } },
  },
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

// These credits are attached to creature IDs in the source, but the quest
// text explicitly asks the player to talk, listen, or use an item on the NPC.
const DIALOGUE_CREDITS: Record<number, number[]> = {
  2278: [7172], 2744: [7783], 2784: [7572], 2801: [7572], 2843: [7853], 3141: [7783], 3441: [8479],
  3702: [8879], 4001: [9021], 4185: [1749], 4224: [9563], 4342: [9021], 5126: [10918],
  5727: [3216], 5742: [1855], 6981: [3442], 91294: [246389, 246393, 246394, 246378],
  92514: [251902, 254089], 92595: [251902], 92679: [252800, 252448], 93065: [253844],
  93159: [251684], 93461: [251903, 254089], 93836: [252476], 94369: [252476],
  94568: [252476], 96392: [264936], 96626: [1430], 96629: [1699], 96634: [6286],
  96646: [251905], 96655: [3191], 96658: [265944],
};
const ITEM_USE_CREDITS: Record<number, [item: string, targets: number[]]> = {
  1783: ["Symbol of Life", [6177]], 1786: ["Symbol of Life", [6172]],
  4022: ["Black Dragonflight Molt", [9459]],
  5163: ["Umi's Mechanical Yeti", [10978, 7583, 10977]], 5441: ["Foreman's Blackjack", [10556]],
  5561: ["Kodo Kombobulator", [4700]], 6124: ["Curative Animal Salve", [12298]],
  6129: ["Curative Animal Salve", [12296]], 9051: ["Devilsaur Barb", [6498]],
  94438: ["Symbol of Life", [257663]], 94489: ["a healing spell", [258134]],
};

function correctInteraction(quest: Quest, objective: QuestObjective): QuestObjective {
  if (quest.id === 97979 && objective.type === "spell") {
    if (objective.target === 1259799) return { ...objective, type: "use", name: "Elune's Light" };
    if (objective.target === 20580) return { ...objective, type: "use", name: "Shadowmeld" };
  }
  if (objective.target == null || (objective.type !== "creature" && objective.type !== "killcredit")) return objective;
  if (quest.id === 273 && objective.target === 15885 && quest.end?.name === "Huldar") {
    return { ...objective, type: "talk", name: quest.end.name, target: quest.end.id, locations: quest.end.locations };
  }
  if (quest.id === 6185 && objective.target === 11878) return { ...objective, type: "trigger", name: "the Blightcaller's location" };
  if (quest.id === 94489 && objective.target === 258130) return { ...objective, type: "trigger", name: "Nightfang Den to find Jorel Windsinger" };
  if (DIALOGUE_CREDITS[quest.id]?.includes(objective.target)) {
    return { ...objective, type: "talk", ...(quest.id === 2843 && quest.objectivesText ? { instruction: quest.objectivesText } : {}) };
  }
  const use = ITEM_USE_CREDITS[quest.id];
  if (use?.[1].includes(objective.target)) return { ...objective, type: "use", name: `${use[0]} on ${objective.name}` };
  return objective;
}

/** Apply the faction-independent corrections to the dataset used by the UI. */
export function applyCommonQuestOverrides(dataset: Dataset): Dataset {
  let changed = false;
  const quests = dataset.quests.map((quest) => {
    // The old contact overrides include every sighting of the moving actor.
    // The reviewed contacts locate each escort pickup and Ada's post-duel hand-in.
    const reviewedContacts = (quest.orderedObjectives && [93125, 93585, 94861, 94927, 94963, 94992, 96067, 97331].includes(quest.id)) ||
      (quest.id === 95771 && quest.start?.instruction) ||
      ([95250, 96987].includes(quest.id) && quest.start?.type === "npc" && quest.start.instruction) ||
      (quest.id === 95786 && quest.requiredParcel === 270340);
    const override = reviewedContacts ? undefined : QUEST_OVERRIDES[quest.id];
    let next = override?.common ? { ...quest, ...override.common } : quest;
    // A recorded quest window identifies where a player actually spoke to
    // the actor. Older contact overrides may point at a nearby generic spawn.
    if (override?.common?.start && (quest.starterEncounter || quest.start?.locations.some(p => p.source === "quest-window")))
      next = { ...next, start: quest.start };
    if (override?.common?.end && quest.end?.locations.some(p => p.source === "quest-window"))
      next = { ...next, end: quest.end };
    // The old Ashenvale and Duskwood contacts put a patrol or mission
    // commander in the giver slot. The client links the token or mission item.
    if ((quest.id === 79090 || quest.id === 79098 || (quest.id >= 81730 && quest.id <= 81747)) && quest.start?.type === "item")
      next = { ...next, start: quest.start };
    // The reviewed Forever record locates Nerlokh on the Shen'dralas side of
    // the border. Older contact overrides also included his Desolace projection.
    if (quest.id === 93045 && quest.end?.zone === 16651) next = { ...next, end: quest.end };
    // Both Slake That Thirst and the recovery quest give this quest-starting item.
    // https://www.wowhead.com/classic/item=8524/model-4711-ftz-power-source
    if (quest.id === 654 && quest.name === "Tanaris Field Sampling" && quest.sourceItem !== 8524) {
      next = { ...next, start: null, sourceItem: 8524 };
    } else if (quest.id === 841 && quest.name === "Another Power Source?" && quest.exclusive.includes(654)) {
      next = { ...next, exclusive: next.exclusive.filter(id => id !== 654), replacesStarterFor: 654 };
    }
    // These deliveries require a particular document from a sealed writ. The
    // source puts it in sourceItem and lists only the merchandise in objectives.
    if (quest.name?.startsWith("Craftsman's Writ - ") && quest.sourceItem != null &&
      quest.sourceItem >= 22600 && quest.sourceItem <= 22624) {
      next = { ...next, requiredWrit: quest.sourceItem };
    } else if (quest.name?.startsWith("Craftsman's Writ: ")) {
      const document = quest.objectives.find(o => o.type === "item" && o.name === quest.name);
      if (document?.target) next = { ...next, requiredWrit: document.target };
    }
    if (DIALOGUE_CREDITS[quest.id] || ITEM_USE_CREDITS[quest.id] || quest.id === 273 || quest.id === 6185 || quest.id === 97979) {
      const objectives = next.objectives.map(objective => correctInteraction(next, objective));
      if (objectives.some((objective, i) => objective !== next.objectives[i])) next = { ...next, objectives };
    }
    if (next !== quest) changed = true;
    return next;
  });
  if (!changed) return dataset;
  return {
    ...dataset,
    quests,
    questById: new Map(quests.map((quest) => [quest.id, quest])),
    items: { ...dataset.items, ...EXTRA_ITEMS },
  };
}
