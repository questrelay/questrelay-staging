import { isAuctionPurchase } from "./shoppingTrips";
import type { Guide, GuideStep, ReputationResult } from "./types";

/** Final card order can differ from construction order after shopping or travel optimisation.
 * Credit a source only when every identifiable payout for it precedes the first purchase. */
export function sourcesBeforeAuction(steps: readonly GuideStep[]): Set<string> | undefined {
  const first = steps.findIndex(isAuctionPurchase);
  if (first < 0) return;
  const early = new Set<string>();
  function mark(key: string, index: number) {
    if (index < first) early.add(key);
    else early.delete(key);
  }
  for (const [i, step] of steps.entries()) {
    const reward = step.kind === "turnin" || (step.kind === "reputation" && step.deliveryCount != null);
    if (reward && step.questId != null) {
      mark(`quest/${step.questId}`, i);
      mark(`delivery/${step.questId}`, i);
    }
    if (step.kind === "dungeon") for (const quest of step.questRewards ?? []) {
      mark(`quest/${quest.id}`, i);
      mark(`delivery/${quest.id}`, i);
    }
    if (step.kind === "reputation" && step.reputationFarm && !step.questId && step.x != null && step.y != null) {
      mark(`farm/${step.zone}/${Math.round(step.x)}/${Math.round(step.y)}`, i);
    }
  }
  return early;
}

type GoalStatus = "Met at start" | "Before auctions" | "Reached" | "Projected" | "Not reached";

function goalStatus(goal: ReputationResult, guide: Guide, early: ReadonlySet<string> | undefined): GoalStatus {
  if (!goal.reached) return "Not reached";
  const opening = guide.character.reputations?.find(r => r.id === goal.factionId)?.value ?? goal.startingPoints;
  const metAtStart = opening != null && opening >= goal.targetPoints;
  if (!early) return metAtStart ? "Met at start" : "Reached";
  const floor = supportedAuctionPoints(goal, opening, early);
  if (floor != null) return floor >= goal.targetPoints ? (metAtStart ? "Met at start" : "Before auctions") : "Projected";
  return "Projected";
}

export function supportedAuctionPoints(goal: ReputationResult, opening: number | undefined, early: ReadonlySet<string> | undefined) {
  let floor = goal.auctionIndependentFloor;
  if (floor == null && early && opening != null && goal.sources?.every(s => /^(quest|delivery)\/\d+$/.test(s.key)) &&
      Math.abs(opening + goal.sources.reduce((n, s) => n + s.points, 0) - goal.earned) < 0.00001) {
    // Older saves have net totals only. Ordinary quest rewards have a fixed
    // sign. A net farm or kill amount can hide losses, so leave it unassigned.
    floor = opening + goal.sources.reduce((n, s) => n + (early.has(s.key) ? s.points : Math.min(0, s.points)), 0);
  }
  // With no payout ledger, the original snapshot still proves an opening standing.
  return floor ?? (early && !goal.sources ? opening : undefined);
}

export function auctionStandingOutlook(guide: Guide | null | undefined) {
  const goals = guide?.summary.reputations ?? [];
  const early = goals.length && guide ? sourcesBeforeAuction(guide.steps) : undefined;
  const statuses = new Map<number, GoalStatus>();
  let reached = 0, projected = 0;
  for (const goal of goals) {
    const status = goalStatus(goal, guide!, early);
    statuses.set(goal.factionId, status);
    if (status === "Projected") projected++;
    else if (status !== "Not reached") reached++;
  }
  const total = goals.length;
  const label = projected && !reached ? `${projected}/${total} reputation goals projected` :
    `${reached}/${total} reputation goals reached${projected ? ` · ${projected} projected` : ""}`;
  return { statuses, reached, projected, total, label };
}
