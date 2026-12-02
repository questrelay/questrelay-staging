import type { CharacterProfile, Dataset, Quest } from "./types";

export const APPRENTICE_RIDING = 33388;
export const JOURNEYMAN_RIDING = 33391;

export function openingSpells(world: Dataset, player: CharacterProfile, completed: ReadonlySet<number>) {
  const spells = new Set(player.knownSpells);
  // A mount in an account-wide collection does not establish character training.
  if (spells.has(JOURNEYMAN_RIDING) || player.professions.some(p => p.id === 762 && p.skill >= 75) ||
      [...completed].some(id => {
        const q = world.questById.get(id);
        return q?.ridingTrainerFactions || q?.requiredSpell === APPRENTICE_RIDING;
      }))
    spells.add(APPRENTICE_RIDING);
  return spells;
}

export function apprenticeFee(factions: number[], side: string | undefined, reputation: ReadonlyMap<number, number>) {
  const faction = factions.length === 2 && side === "Horde" ? factions[1] : factions[0];
  return (reputation.get(faction) ?? 0) >= 9000 ? 900000 : 1000000;
}

export function ridingReward(quest: Quest): number | undefined {
  if (quest.ridingTrainerFactions || [1661, 4490, 94971].includes(quest.id)) return APPRENTICE_RIDING;
  if ([7631, 7647].includes(quest.id)) return JOURNEYMAN_RIDING;
}
