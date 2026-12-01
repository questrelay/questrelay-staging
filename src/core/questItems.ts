import type { Dataset } from "./types";
import { questMaterialCosts } from "./questInventory";

/** Quest id -> required item id/count pairs, for quests that can be turned in immediately. */
export type QuestItemRequirements = Record<number, [number, number][]>;

/**
 * Item requirements the addon can check before offering an off-route quest.
 * Only item-only quests are included: a quest that also needs kills must not be
 * auto-accepted just because its item part is ready.
 */
export function questItemRequirements(dataset: Dataset): QuestItemRequirements {
  const out: QuestItemRequirements = {};
  for (const quest of dataset.quests) {
    const items = quest.objectives.filter((objective) => objective.type === "item" && objective.target != null);
    if (!items.length) continue;
    if (!quest.objectives.every((objective) => objective.type === "item" || objective.type === "reputation")) continue;
    out[quest.id] = [...questMaterialCosts(quest)];
  }
  for (const repeatable of dataset.repeatables) {
    if (!repeatable.requiredItems.length) continue;
    const quest = dataset.questById.get(repeatable.id);
    out[repeatable.id] = quest ? [...questMaterialCosts(quest, repeatable)] :
      repeatable.requiredItems.map((item) => [item.id, Math.max(1, item.amount)]);
  }
  return out;
}
