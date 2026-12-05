import data from "./foreverTraining.json";

export interface TrainingLocation {
  zone: number;
  x: number;
  y: number;
  z?: number;
  factionMask?: number;
  id?: number;
  reputationFaction?: number;
  name?: string;
}

export interface TrainingTrainer extends TrainingLocation {
  id: number;
  name: string;
  factionMask: number;
  directions?: string;
  /** Spell IDs actually offered at this instructor on a Forever native trainer menu. */
  spells?: number[];
}

export interface TrainingClass {
  id: number;
  name: string;
  trainers: TrainingTrainer[];
  lessons: { spellId: number; name: string; rank: number; level: number }[];
}

export interface TrainingTier {
  cap: number;
  requiredSkill: number;
  minLevel: number;
  kind: "trainer" | "book" | "quest" | "dungeon";
  dungeonId?: number;
  trainers: TrainingTrainer[];
  itemId?: number;
  itemName?: string;
  questContacts?: { npcId: number; questId: number }[];
  questIds?: number[];
  detail?: string;
}

export interface TrainingAction {
  kind: "craft" | "gather" | "skin" | "fish";
  name: string;
  spellId?: number;
  minSkill: number;
  greySkill: number;
  yellowSkill?: number;
  minLevel?: number;
  materials: { id: number; name: string; count: number }[];
  tools?: string[];
  trainers?: number[];
  recipeItem?: { id: number; name: string; vendors?: TrainingTrainer[]; questId?: number; auction?: boolean };
  locations?: TrainingLocation[];
}

export interface TrainingProfession {
  id: number;
  name: string;
  primary: boolean;
  trainers: TrainingTrainer[];
  tiers: TrainingTier[];
  actions: TrainingAction[];
}

export const trainingCatalog = data as { classes: TrainingClass[]; professions: TrainingProfession[] };
