import { remainingXpToCap } from "./data";
import type { Dataset, GuideStep, Quest } from "./types";

export interface ReplayItem {
  id: number;
  name: string;
  count: number;
  choice: boolean;
}

interface ReplayReward {
  questId: number;
  questName: string;
  stepIndex: number;
  count: number;
  xp: number;
  money: number;
  items: ReplayItem[];
}

type DungeonReward = NonNullable<GuideStep["questRewards"]>[number];

function deliveryCount(step: GuideStep, quest?: Quest): number {
  if (step.kind === "turnin") return 1;
  if (step.kind !== "reputation") return 0;
  if (step.deliveryCount != null) return Number.isSafeInteger(step.deliveryCount) && step.deliveryCount > 0 ? step.deliveryCount : 0;
  // Before deliveryCount the generator wrote the quantity in this exact title.
  const name = step.questName || quest?.name;
  if (!name) return 0;
  const prefix = `Turn in ${name}`;
  if (step.title === prefix) return 1;
  if (!step.title.startsWith(prefix)) return 0;
  const match = /^ ×([1-9]\d*)$/.exec(step.title.slice(prefix.length));
  const count = match ? Number(match[1]) : 0;
  return Number.isSafeInteger(count) ? count : 0;
}

export function replayRewards(recordedSteps: GuideStep[], dataset: Dataset, start?: { level: number; xp?: number }) {
  // A saved plan retains its initial XP bar, even after the live character levels.
  // Earlier generators credited the full award at 60 and on the level-up itself.
  let remaining = start ? remainingXpToCap(dataset.meta, start.level, start.xp ?? 0) : Infinity;
  const allowance: number[] = [];
  const steps = recordedSteps.map(step => {
    if ((step.level ?? start?.level ?? 0) >= 60) remaining = 0;
    allowance.push(remaining);
    const xp = step.xp == null ? undefined : Math.min(step.xp, remaining);
    let detail = step.detail;
    if (step.kind === "turnin" && detail) {
      const reward = /^Reward: (\d[\d,]*) XP(?: · (.*))?$/.exec(detail);
      if (reward && (remaining === 0 || Number(reward[1].replaceAll(",", "")) > remaining)) detail = reward[2] || undefined;
    }
    remaining -= xp ?? 0;
    return xp === step.xp && detail === step.detail ? step : { ...step, xp, detail };
  });
  // Current guides can list the same payout inside a dungeon and at its turn-in.
  // Older guides sometimes have only the dungeon summary. Match occurrences so
  // separate runs of a repeatable can each earn their own reward.
  const dungeonCards = new Map<number, { at: number; reward: DungeonReward; paired: boolean }[]>();
  steps.forEach((step, i) => {
    if (step.kind !== "dungeon") return;
    for (const reward of step.questRewards ?? []) {
      if (!reward.id) continue;
      const cards = dungeonCards.get(reward.id) ?? [];
      if (cards.at(-1)?.at !== i) cards.push({ at: i, reward, paired: false });
      dungeonCards.set(reward.id, cards);
    }
  });
  const summaries = new Map<number, DungeonReward>();
  const canRepeat = new Set(dataset.repeatables.filter(r => r.schedule !== "once").map(r => r.id));
  steps.forEach((step, i) => {
    if (step.kind !== "turnin" || !step.questId) return;
    const cards = dungeonCards.get(step.questId);
    if (!cards) return;
    // An earlier repeatable delivery cannot claim the payout from a future run.
    const match = cards.filter(card => !card.paired && card.at <= i).at(-1)
      ?? (canRepeat.has(step.questId) ? undefined : cards.find(card => !card.paired));
    if (match) {
      match.paired = true;
      summaries.set(i, match.reward);
    }
  });
  const legacy = new Map<number, DungeonReward[]>();
  for (const [id, cards] of dungeonCards) {
    const unpaired = cards.filter(card => !card.paired);
    // A one-time quest cannot pay twice even if two old cards mention it.
    if (!canRepeat.has(id) && cards.some(card => card.paired)) continue;
    const payable = canRepeat.has(id) ? unpaired : unpaired.slice(0, 1);
    for (const { at, reward } of payable) {
      const here = legacy.get(at) ?? [];
      here.push(reward);
      legacy.set(at, here);
    }
  }

  const rewards: ReplayReward[] = [], rewardsByStep = new Map<number, ReplayReward[]>();
  const add = (id: number, stepIndex: number, count: number, xp: number, money?: number, name?: string) => {
    const quest = dataset.questById.get(id);
    const items = (quest?.rewardItems ?? []).map(item => ({ ...item, name: dataset.items[item.id]?.name ?? `Item ${item.id}` }));
    const earnedXp = Math.min(xp, allowance[stepIndex]);
    allowance[stepIndex] -= earnedXp;
    const reward = { questId: id, questName: name || quest?.name || `Quest ${id}`, stepIndex, count,
      xp: earnedXp, money: (money ?? quest?.rewardMoney ?? 0) * count, items };
    rewards.push(reward);
    const here = rewardsByStep.get(stepIndex) ?? [];
    here.push(reward);
    rewardsByStep.set(stepIndex, here);
  };
  steps.forEach((step, i) => {
    if (step.kind === "dungeon") {
      for (const reward of legacy.get(i) ?? []) {
        add(reward.id, i, 1, reward.xp ?? 0, reward.money, reward.name);
      }
    } else if (step.questId) {
      const count = deliveryCount(step, dataset.questById.get(step.questId));
      if (count) {
        const fallback = summaries.get(i);
        add(step.questId, i, count, step.xp ?? fallback?.xp ?? 0, step.handInCopper ?? fallback?.money, step.questName || fallback?.name);
      }
    }
  });

  const totals = { xp: 0, money: 0, fees: 0, flights: 0, vendors: 0, training: 0, knownCosts: 0,
    unpricedFlights: 0, unpricedPurchases: 0, itemsMin: 0, itemsMax: 0, handins: 0 };
  let rewardXp = 0;
  const stepTotals = steps.map((step, i) => {
    totals.xp += step.xp ?? 0;
    if (step.kind === "fly") {
      if (step.fareCopper == null) totals.unpricedFlights++;
      else totals.flights += step.fareCopper;
    }
    if (step.vendorCopper != null) totals.vendors += step.vendorCopper;
    else if (/^Buy\b/i.test(step.title)) totals.unpricedPurchases++;
    totals.training += step.ridingFee ?? 0;
    for (const reward of rewardsByStep.get(i) ?? []) {
      totals.money += Math.max(0, reward.money);
      totals.fees += Math.max(0, -reward.money);
      totals.handins += reward.count;
      rewardXp += reward.xp;
      const guaranteed = reward.items.filter(item => !item.choice).reduce((sum, item) => sum + item.count, 0);
      const choices = reward.items.filter(item => item.choice).map(item => item.count);
      totals.itemsMin += reward.count * (guaranteed + (choices.length ? Math.min(...choices) : 0));
      totals.itemsMax += reward.count * (guaranteed + (choices.length ? Math.max(...choices) : 0));
    }
    totals.knownCosts = totals.fees + totals.flights + totals.vendors + totals.training;
    return { ...totals, xp: Math.round(totals.xp) };
  });
  return { steps, rewards, rewardsByStep, totals, stepTotals, rewardXp };
}
