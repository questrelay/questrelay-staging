import type { CharacterProfile, Dataset, MobReputation, ReputationGate, ReputationReward } from "./types";
import { grayMobLevel, raceMaskIncludes } from "./data";

export function startingReputation(dataset: Dataset, character: CharacterProfile): Map<number, number> {
  const points = new Map<number, number>();
  const cls = 1 << (character.class - 1);
  for (const [id, entries] of Object.entries(dataset.meta.reputationBases ?? {})) {
    const entry = entries.find(e => raceMaskIncludes(e.races, character.race) && (!e.classes || (e.classes & cls) !== 0));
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

type QuestStanding = { character: Pick<CharacterProfile, "race" | "diplomatRank">; reputation: ReadonlyMap<number, number> };

export function questRewardAmount(reward: ReputationReward, rank = 0): number {
  if (!reward.diplomat || reward.amount <= 0 || !Number.isInteger(rank) || rank < 1 || rank > 5) return reward.amount;
  if (rank === 5 && reward.diplomatRank5Amount != null) return reward.diplomatRank5Amount;
  return reward.amount * (50 + rank) / 50;
}

export function questRewardApplies(reward: ReputationReward, state: QuestStanding): boolean {
  return (!reward.races || raceMaskIncludes(reward.races, state.character.race)) &&
    (reward.standingBelow == null || (state.reputation.get(reward.faction) ?? Infinity) < reward.standingBelow);
}

export function factionGain(rewards: ReputationReward[], faction: number, state?: QuestStanding): number {
  return rewards.reduce((sum, r) => sum + (r.faction === faction && (!state || questRewardApplies(r, state))
    ? questRewardAmount(r, state?.character.diplomatRank) : 0), 0);
}

export function clampReputation(points: number): number {
  return Math.max(-42000, Math.min(42999, points));
}

export const CLASSIC_RANK_START: readonly number[] = [-42000, -6000, -3000, 0, 3000, 9000, 21000, 42000];

function killAmount(amount: number, mobLevel: number | null, level: number): number {
  return amount > 0 && mobLevel != null && mobLevel <= grayMobLevel(level) ? amount * 0.2 : amount;
}

function spilloverAmount(base: number, rate: number, fractional?: boolean): number {
  // Forever kill logs for these marked payouts show +2 and +3 for a 5 × 50%
  // award. Keep the expected amount across kills, including gray-level scaling.
  const amount = base * rate;
  return fractional ? amount : Math.trunc(amount);
}

/** Number of identical payouts through the next standing boundary. Recheck all
 * award slots afterwards, including spillover gated by another faction's rank. */
export function killBatchLimit(mob: MobReputation, before: Map<number, number>, after: Map<number, number>, wholeKills = true): number {
  let limit = Infinity;
  const checkGate = (id: number, rank: number) => {
    const boundary = CLASSIC_RANK_START[rank + 1];
    if (boundary == null || !after.has(id)) return;
    const current = before.get(id) ?? 0;
    const delta = after.get(id)! - current;
    if (delta > 0 && current < boundary) limit = Math.min(limit, (boundary - current) / delta);
    if (delta < 0 && current >= boundary) {
      const until = (current - boundary) / -delta;
      limit = Math.min(limit, wholeKills ? Math.floor(until) + 1 : until);
    }
  };
  for (const award of mob.awards) {
    if (award.classicStandingCap != null && award.amount > 0) {
      const current = before.get(award.faction) ?? 0;
      const delta = (after.get(award.faction) ?? current) - current;
      if (delta > 0 && current < award.classicStandingCap) {
        const fullPayouts = (award.classicStandingCap - current) / delta;
        // Reprice the last, partial direct payout. Other towns still get their full share.
        limit = Math.min(limit, wholeKills ? Math.floor(fullPayouts) : fullPayouts);
      }
    } else checkGate(award.faction, award.maxRank);
    for (const spill of award.spillover ?? []) checkGate(spill.faction, spill.maxRank);
  }
  for (const [id, points] of after) {
    const current = before.get(id) ?? 0;
    const delta = points - current;
    if (delta > 0) limit = Math.min(limit, (42999 - current) / delta);
    if (delta < 0) limit = Math.min(limit, (-42000 - current) / delta);
  }
  return wholeKills ? Math.ceil(limit) : limit;
}

/** Compare the number of payable kills on either side of the pending action.
 * A farm must run through its remaining later allowance before the next kill
 * banks a reward that the later route could never collect. */
export function expiringKills(mob: MobReputation, faction: number, before: Map<number, number>,
  after: Map<number, number>, level: number, nextLevel: number, side?: string): { now: number; later: number } | undefined {
  const allowance = (points: Map<number, number>, id: number, rank: number, perKill: number, exactCap?: number) => {
    const cap = exactCap ?? CLASSIC_RANK_START[rank + 1];
    if (rank === 7 && exactCap == null) return Infinity;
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
    const directAllowance = (points: Map<number, number>) =>
      allowance(points, award.faction, award.maxRank, amount, award.classicStandingCap);
    if (award.faction === faction) {
      consider(directAllowance(before), directAllowance(after));
    }
    for (const spill of award.spillover ?? []) {
      if (spill.faction !== faction) continue;
      const payout = spilloverAmount(amount, spill.rate, spill.fractional);
      if (payout <= 0) continue;
      const payable = (points: Map<number, number>) => {
        const recipient = allowance(points, faction, spill.maxRank, payout);
        return spill.continuesAfterCap ? recipient : Math.min(recipient, directAllowance(points));
      };
      consider(payable(before), payable(after));
    }
  }
  if (mob.minLevel != null && mob.minLevel > grayMobLevel(level) && mob.minLevel <= grayMobLevel(nextLevel)) {
    // Gray scaling can truncate a spillover or team award all the way to zero.
    const current = before.get(faction) ?? 0;
    const later = killStandings(mob, before, nextLevel, side).get(faction) ?? current;
    if (later <= current && (killStandings(mob, before, level, side).get(faction) ?? current) > current) {
      return { now: Infinity, later: 0 };
    }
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
    let directAmount = allowed(award.faction, award.maxRank) ? amount : 0;
    if (award.classicStandingCap != null && amount > 0) {
      const remaining = award.classicStandingCap - current(award.faction);
      directAmount = before.has(award.faction) ? Math.max(0, Math.min(amount, remaining)) : 0;
    }
    let sharedWithParent = false;
    for (const effect of award.spillover ?? []) {
      if ((directAmount !== 0 || effect.continuesAfterCap) && allowed(effect.faction, effect.maxRank)) {
        gain(effect.faction, spilloverAmount(amount, effect.rate, effect.fractional));
        if (effect.faction === award.teamParent) sharedWithParent = true;
      }
    }
    gain(award.faction, directAmount);
    if (award.teamParent && !sharedWithParent) gain(award.teamParent, Math.trunc(amount / 2));
  }
  return changed;
}
