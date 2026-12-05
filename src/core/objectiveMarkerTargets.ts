import { hasLootEvidence, isKillObjective } from "./combat";
import { MARKET_CRAFTS } from "./foreverData";
import type { Dataset, ItemRecord, ItemSource, QuestObjective } from "./types";

type MarkerTarget = { name: string; kill: number; text?: string } | { name: string; item: number; drops: number[] };

function isOrdinaryDrop(source: ItemSource): boolean {
  return source.type === "npc" && !source.skinningSkill && hasLootEvidence(source);
}

/** Once a guide explicitly names a camp, check its NPC names against the
 * exact item's drops. Shopping steps can collect a tool for another objective. */
export function objectiveMarkerItemDrops(items: Dataset["items"]): Record<number, number[]> {
  const byItem: Record<number, number[]> = {};
  for (const item of Object.values(items)) {
    if (MARKET_CRAFTS.has(item.id)) continue;
    const drops = [...new Set(item.sources.filter(isOrdinaryDrop).map(source => source.id))];
    if (drops.length) byItem[item.id] = drops.sort((a, b) => a - b);
  }
  return byItem;
}

function ordinaryDrops(objective: QuestObjective, item: ItemRecord | undefined, kills: Set<number>) {
  // Scripted acquisitions, trades and profession loot need more than a kill.
  if (objective.itemAction || objective.farmTool || objective.requiresNonGrey || objective.manualAction ||
      objective.instanceArea || objective.exchangeInput || objective.summonQuest || objective.supplierQuest ||
      objective.assemblyParts || MARKET_CRAFTS.has(objective.target!)) return;
  const sources = new Map(item?.sources.filter(s => s.type === "npc").map(s => [s.id, s]));
  const zones = new Set<number>();
  const drops = new Set<number>();
  for (const point of objective.locations) {
    if (point.source !== "npc" || !point.sourceId || point.skinningSkill || sources.get(point.sourceId)?.skinningSkill) continue;
    zones.add(point.zone);
    if (hasLootEvidence(point)) {
      drops.add(point.sourceId);
      for (const id of point.sharedLootNpcs ?? []) if (!sources.get(id)?.skinningSkill) drops.add(id);
    }
  }
  // Nearby map pins are deduplicated. The drop table still identifies each
  // eligible creature at those camps, e.g. both Wastewander Bandits and Thieves.
  for (const source of sources.values()) {
    if (kills.has(source.id) && isOrdinaryDrop(source) &&
        source.locations?.some(point => zones.has(point.zone))) drops.add(source.id);
  }
  return [...drops].sort((a, b) => a - b);
}

/** Build from corrected quest types. A drop only gets a diamond if the guide
 * also names its source or includes the creature as a kill objective. */
export function objectiveMarkerTargets({ quests, items }: Pick<Dataset, "quests" | "items">) {
  const kills = new Set<number>();
  for (const quest of quests) {
    for (const objective of quest.objectives) {
      if (objective.target && isKillObjective(objective)) kills.add(objective.target);
    }
  }
  const rows: Record<number, Record<number, MarkerTarget>> = {};
  for (const quest of quests) {
    const entries: Record<number, MarkerTarget> = {};
    for (const objective of quest.objectives) {
      const { i, name, target } = objective;
      if (!target || !name) continue;
      if (isKillObjective(objective)) {
        const text = objective.text?.trim();
        entries[i] = { name, kill: target, ...(text && text !== name && { text }) };
      } else if (objective.type === "item") {
        const item = items[target];
        const drops = ordinaryDrops(objective, item, kills);
        if (drops && (drops.length || item?.sources.some(isOrdinaryDrop))) entries[i] = { name, item: target, drops };
      }
    }
    if (Object.keys(entries).length) rows[quest.id] = entries;
  }
  return rows;
}
