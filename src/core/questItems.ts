import type { Dataset, ReputationGate } from "./types";
import { questMaterialCosts } from "./questInventory";

/** The original data-addon format can describe only item ID/count pairs. */
export type QuestItemRequirements = Record<number, [number, number][]>;

type Standing = [faction: number, points: number];
interface Handin {
  items: [number, number][];
  directNpc?: number;
  money?: number;
  minimum?: Standing[];
  maximum?: Standing[];
}

function knownStanding(gate: ReputationGate): gate is Standing {
  return gate[0] > 0 && gate[1] != null && Number.isInteger(gate[1]);
}

function uniqueStandings(gates: Standing[]): Standing[] {
  return gates.filter(([faction, points], i) => gates.findIndex(g => g[0] === faction && g[1] === points) === i);
}

/** The client offers the quest. The addon must still prove its complete turn-in cost. */
export function completeHandins(dataset: Dataset): Record<number, Handin> {
  const out: Record<number, Handin> = {};
  const repeatables = new Map(dataset.repeatables.map(record => [record.id, record]));
  for (const quest of dataset.quests) {
    if (quest.routeRestriction || quest.unresolvedRequirements?.length || quest.liveTurnIn || quest.turnInHelpers?.length) continue;
    if (!quest.objectives.some(o => o.type === "item")) continue;
    if (!quest.objectives.every(o => o.type === "item"
      ? o.target != null && o.target > 0 && Number.isInteger(o.amount) && o.amount > 0
      : o.type === "reputation" && quest.repObjectives?.some(([faction]) => faction === o.target))) continue;

    const repeatable = repeatables.get(quest.id);
    const minimum = [quest.minRepGate, repeatable?.minRepGate, ...(quest.repObjectives ?? [])].filter(g => g != null);
    const maximum = [quest.maxRepGate, repeatable?.maxRepGate].filter(g => g != null);
    if (!minimum.every(knownStanding) || !maximum.every(knownStanding)) continue;
    const costs = questMaterialCosts(quest, repeatable);
    if (quest.requiredContactItem && !costs.has(quest.requiredContactItem)) costs.set(quest.requiredContactItem, 1);
    out[quest.id] = { items: [...costs], ...(quest.requestItemsNpc && { directNpc: quest.requestItemsNpc }),
      ...(quest.rewardMoney < 0 && { money: -quest.rewardMoney }),
      ...(minimum.length && { minimum: uniqueStandings(minimum) }), ...(maximum.length && { maximum: uniqueStandings(maximum) }) };
  }
  return out;
}

export function questItemRequirements(dataset: Dataset): QuestItemRequirements {
  const out: QuestItemRequirements = {};
  for (const [id, handin] of Object.entries(completeHandins(dataset))) {
    if (!handin.money && !handin.minimum && !handin.maximum) out[Number(id)] = handin.items;
  }
  return out;
}
