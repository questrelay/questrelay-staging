import { raceInfo } from "./data";
import { canShopForQuestItem } from "./foreverData";
import type { PlannedObjective } from "./plannerIndex";
import type { CharacterProfile, Dataset, PlanRequest, QuestObjective } from "./types";

/** A bagged trinket can be equipped for the farm. A proxy intended for a
 * different player is not the personal Agent of Nozdormu item. */
export function ownedFarmTool(objective: QuestObjective, stock: ReadonlyMap<number, number> | undefined,
  character: CharacterProfile): number | undefined {
  const gate = objective.farmTool;
  return gate?.items.find(id => (gate.equip && character.equippedTrinkets?.includes(id)) || stock?.has(id));
}

export function prepareFarmObjective(objective: PlannedObjective, dataset: Dataset, request: PlanRequest,
  stock: ReadonlyMap<number, number> | undefined, done: ReadonlySet<number>,
  reputation?: ReadonlyMap<number, number>): PlannedObjective | null {
  const gate = objective.farmTool;
  if (!gate) return objective;
  const { character, preferences } = request;
  const worn = gate.equip && gate.items.find(id => character.equippedTrinkets?.includes(id));
  const owned = worn || ownedFarmTool(objective, stock, character);
  const tool = owned || gate.items[0];
  const name = dataset.items[tool]?.name;
  const instruction = worn ? `Keep ${name} equipped while looting Scourgestones.` : gate.equip
    ? `Equip ${name} before looting Scourgestones.` : `Keep ${name} in your bags while collecting.`;
  const work = { ...objective, instruction: [objective.instruction, instruction].filter(Boolean).join(" ") || undefined };
  if (owned) return work;

  const side = raceInfo(dataset, character.race)?.faction[0];
  const toolPickup = (gate.providers ?? []).flatMap(([id, ...after]) => {
    const npc = dataset.npcs[id];
    if (!side || !npc?.friendly?.includes(side) || !after.some(q => done.has(q)) ||
      (npc.reputationFaction && (reputation?.get(npc.reputationFaction) ?? 0) < 0)) return [];
    return npc.locations.filter(p => !preferences.excludedZones.includes(p.zone))
      .map(p => ({ ...p, source: "interact" as const, sourceId: id }));
  });
  if (toolPickup.length) return { ...work, requiredTool: tool, toolPickup };
  // The character may buy tradeable materials even if unable to loot them.
  if (objective.target != null && canShopForQuestItem(dataset, objective.target, true)) {
    return { ...objective, marketOnly: true, locations: [] };
  }
  return null;
}
