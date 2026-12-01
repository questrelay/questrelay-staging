import type { CharacterProfile, Dataset, MobReputation, ReputationGate, ReputationReward } from "./types";

export function startingReputation(dataset: Dataset, character: CharacterProfile): Map<number, number> {
  const points = new Map<number, number>();
  const race = 1 << (character.race - 1);
  const cls = 1 << (character.class - 1);
  for (const [id, entries] of Object.entries(dataset.meta.reputationBases ?? {})) {
    const entry = entries.find(e => (e.races & race) !== 0 && (!e.classes || (e.classes & cls) !== 0));
    points.set(Number(id), entry?.points ?? 0);
  }
  for (const rep of character.reputations ?? []) points.set(rep.id, rep.value);
  return points;
}

export function passesRepGate(points: Map<number, number>, gate?: ReputationGate, upper = false): boolean {
  if (!gate) return true;
  const current = points.get(gate[0]);
  return current != null && gate[1] != null && (upper ? current < gate[1] : current >= gate[1]);
}

export function factionGain(rewards: ReputationReward[], faction: number): number {
  return rewards.reduce((sum, r) => sum + (r.faction === faction ? r.amount : 0), 0);
}

export function clampReputation(points: number): number {
  return Math.max(-42000, Math.min(42999, points));
}

const CLASSIC_RANK_START = [-42000, -6000, -3000, 0, 3000, 9000, 21000, 42000];

function killAmount(amount: number, mobLevel: number | null, level: number): number {
  const grayLevel = level - 1 - Math.floor(level / 5);
  return amount > 0 && mobLevel != null && mobLevel <= grayLevel ? amount * 0.2 : amount;
}

/** Compare the number of payable kills on either side of the pending action.
 * A farm must run through its remaining later allowance before the next kill
 * banks a reward that the later route could never collect. */
export function expiringKills(mob: MobReputation, faction: number, before: Map<number, number>,
  after: Map<number, number>, level: number, nextLevel: number, side?: string): { now: number; later: number } | undefined {
  const allowance = (points: Map<number, number>, id: number, rank: number, perKill: number) => {
    const cap = CLASSIC_RANK_START[rank + 1];
    if (rank === 7) return Infinity;
    const current = points.get(id);
    return cap === undefined || current == null ? 0 : Math.ceil(Math.max(0, cap - current) / perKill);
  };
  let best: { now: number; later: number } | undefined;
  const consider = (now: number, later: number) => {
    if (now > later && (!best || now - later > best.now - best.later)) best = { now, later };
  };
  for (const award of mob.awards) {
    if (award.side && award.side !== side && award.side !== side?.[0]) continue;
    const amount = killAmount(award.amount, mob.minLevel, level);
    if (amount <= 0) continue;
    const now = allowance(before, award.faction, award.maxRank, amount);
    const later = allowance(after, award.faction, award.maxRank, amount);
    if (award.faction === faction) consider(now, later);
    for (const spill of award.spillover ?? []) {
      if (spill.faction !== faction) continue;
      const payout = Math.trunc(amount * spill.rate);
      if (payout <= 0) continue;
      consider(Math.min(now, allowance(before, faction, spill.maxRank, payout)),
        Math.min(later, allowance(after, faction, spill.maxRank, payout)));
    }
  }
  if (nextLevel > level) {
    // Gray scaling can truncate a spillover or team award all the way to zero.
    const later = killStandings(mob, before, nextLevel, side);
    if ((later.get(faction) ?? before.get(faction) ?? 0) <= (before.get(faction) ?? 0)) return { now: Infinity, later: 0 };
  }
  return best;
}

/** Resolve the ordered Classic slots against pre-award standings. Only changed factions are returned. */
export function killStandings(mob: MobReputation, before: Map<number, number>, level: number, side?: string): Map<number, number> {
  const changed = new Map<number, number>();
  const current = (id: number) => changed.get(id) ?? before.get(id) ?? 0;
  const allowed = (id: number, rank: number) => Number.isInteger(rank) && rank >= 0 && rank <= 7 &&
    (rank === 7 || (before.has(id) && current(id) < CLASSIC_RANK_START[rank + 1]));
  const gain = (id: number, amount: number) => {
    if (amount) changed.set(id, clampReputation(current(id) + amount));
  };
  for (const award of mob.awards) {
    if (award.side && award.side !== side && award.side !== side?.[0]) continue;
    const amount = killAmount(award.amount, mob.minLevel, level);
    if (allowed(award.faction, award.maxRank)) {
      for (const effect of award.spillover ?? []) {
        if (allowed(effect.faction, effect.maxRank)) gain(effect.faction, Math.trunc(amount * effect.rate));
      }
      gain(award.faction, amount);
    }
    if (award.teamParent) gain(award.teamParent, Math.trunc(amount / 2));
  }
  return changed;
}
