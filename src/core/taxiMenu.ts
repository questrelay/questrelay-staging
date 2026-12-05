import { worldDistance } from "./data";
import type { CharacterProfile, Dataset, TaxiMenu } from "./types";

/** A prior native price can outlive its window only for the same build, player,
 * master and standing. The addon rechecks the character's Frequent Flier rank. */
export function verifiedTaxiMenu(dataset: Dataset, character: Partial<CharacterProfile>): TaxiMenu | undefined {
  const menu = character.taxiMenu;
  if (character.source !== "addon" || character.onTaxi || !menu || menu.build !== 71139 || !character.playerGuid ||
      !/^Player-\d+-[a-f\d]+$/i.test(character.playerGuid) || menu.playerGuid !== character.playerGuid ||
      (menu.flierRank !== 0 && menu.flierRank !== 1) || !Number.isInteger(menu.standing) || menu.standing < 4 || menu.standing > 8 ||
      (character.frequentFlierRank !== undefined && character.frequentFlierRank !== menu.flierRank) ||
      !Array.isArray(menu.fares) || !Number.isSafeInteger(menu.master) || !Number.isSafeInteger(menu.from)) return;
  const master = dataset.npcs[menu.master], start = dataset.flightById.get(menu.from);
  if (!start || !master?.reputationFaction || !Array.isArray(character.reputations)) return;
  const rep = character.reputations.find(r => r?.id === master.reputationFaction);
  if (!rep || rep.atWar || rep.standing !== menu.standing ||
      !master.locations.some(p => (worldDistance(dataset, start, p) ?? Infinity) < 80)) return;
  const direct = new Set(dataset.flightEdges.get(start.id)?.filter(e => !e.access).map(e => e.to));
  const fares = new Map<number, number>();
  for (const row of menu.fares) {
    if (!Array.isArray(row) || row.length !== 2) continue;
    const [to, copper] = row;
    if (!direct.has(to) || !Number.isSafeInteger(copper) || copper < 0 || copper >= 2147483648) continue;
    if (fares.has(to)) return;
    fares.set(to, copper);
  }
  if (fares.size) return { build: menu.build, playerGuid: menu.playerGuid, from: menu.from, master: menu.master,
    standing: menu.standing, flierRank: menu.flierRank, fares: [...fares] };
}
