import { startingReputation } from "./reputationSources";
import { hasMapPosition } from "./mapWalks";
import type { Dataset, Guide, RepeatableQuest, ReputationContribution, ReputationResult } from "./types";

interface Amount extends ReputationContribution { estimated?: boolean }
interface ComparisonStanding {
  goal: ReputationResult;
  sources: Map<string, Amount>;
  legacy: boolean;
  unknown: Set<string>;
}
export interface SourceChange extends Amount {
  delta: number;
}
export interface StandingChange {
  factionId: number;
  name: string;
  saved?: ReputationResult;
  next?: ReputationResult;
  delta: number | null;
  changes: SourceChange[];
}

const round = (value: number) => Math.round(value * 1e6) / 1e6;

function addAmount(row: ComparisonStanding, key: string, name: string, points: number, estimated = false) {
  const old = row.sources.get(key);
  row.sources.set(key, { key, name, points: points + (old?.points ?? 0), estimated: estimated || old?.estimated });
}

/** Older saves contain final standings and steps, but only some cards stored the actual payout. */
export function comparisonStandings(dataset: Dataset, guide: Guide): Map<number, ComparisonStanding> {
  const rows = new Map<number, ComparisonStanding>();
  const opening = startingReputation(dataset, guide.character);
  for (const goal of guide.summary.reputations ?? []) {
    const legacy = !Array.isArray(goal.sources);
    const row = { goal, sources: new Map<string, Amount>(), legacy, unknown: new Set<string>() };
    rows.set(goal.factionId, row);
    addAmount(row, "start", "Starting reputation", goal.startingPoints ?? opening.get(goal.factionId) ?? 0,
      legacy && !guide.character.reputations?.some(rep => rep.id === goal.factionId));
    for (const source of goal.sources ?? []) addAmount(row, source.key, source.name, source.points);
  }
  if (![...rows.values()].some(row => row.legacy)) return rows;
  const deliveries = new Map<string, RepeatableQuest[]>();
  for (const record of dataset.repeatables) {
    const list = deliveries.get(record.name);
    if (list) list.push(record);
    else deliveries.set(record.name, [record]);
  }
  const turnInSources = new Map(dataset.repeatables.filter(record => !record.carriedAlternative).map(record => [record.id, record]));
  for (const step of guide.steps) {
    const turnIn = step.kind === "turnin" && step.questId != null ? dataset.questById.get(step.questId) : undefined;
    const deliveryTitle = step.kind === "reputation" && step.title.startsWith("Turn in ") ? step.title.slice(8) : undefined;
    const repeated = deliveryTitle?.match(/ ×([\d,]+)$/);
    const named = deliveryTitle ? deliveries.get(deliveryTitle.slice(0, repeated?.index ?? deliveryTitle.length))
      ?.filter(r => !repeated || r.schedule === "repeatable") : undefined;
    if (named && named.length > 1) {
      // Older cards for e.g. Free Knot! shared a title across the one-time and repeatable quests.
      for (const r of named) {
        for (const reward of r.rewards) {
          const row = rows.get(reward.faction);
          if (row?.legacy) row.unknown.add(`${r.schedule === "once" ? "quest" : "delivery"}/${r.id}`);
        }
      }
      continue;
    }
    const record = turnIn ? turnInSources.get(turnIn.id) : named?.[0];
    const quest = turnIn ?? record;
    if (quest) {
      const key = `${record && record.schedule !== "once" ? "delivery" : "quest"}/${quest.id}`;
      const count = repeated ? Number(repeated[1].replaceAll(",", "")) : 1;
      for (const reward of record?.rewards ?? turnIn?.reputationRewards ?? []) {
        const row = rows.get(reward.faction);
        if (!row?.legacy) continue;
        const paid = step.reputationFarm?.faction === reward.faction ? step.reputationFarm.gain : undefined;
        addAmount(row, key, quest.name, paid ?? count * reward.amount, paid == null);
      }
    } else if (step.kind === "reputation" && step.reputationFarm && !deliveryTitle && hasMapPosition(step)) {
      const x = Math.round(step.x), y = Math.round(step.y);
      const key = `farm/${step.zone}/${x}/${y}`;
      for (const [id, row] of rows) {
        if (!row.legacy) continue;
        if (id === step.reputationFarm.faction) addAmount(row, key, `${step.zoneName} (${x}, ${y})`, step.reputationFarm.gain);
        else row.unknown.add(key); // Secondary farm payouts were only described in prose.
      }
    }
  }
  return rows;
}

function sourceChanges(saved: ComparisonStanding, next: ComparisonStanding, delta: number) {
  const changes: SourceChange[] = [];
  let accounted = 0;
  for (const key of new Set([...saved.sources.keys(), ...next.sources.keys()])) {
    if (saved.unknown.has(key) || next.unknown.has(key)) continue;
    // Older guides didn't separate mandatory-kill payouts from other sources.
    if ((saved.legacy || next.legacy) && key.startsWith("kill/")) continue;
    const a = saved.sources.get(key), b = next.sources.get(key);
    const difference = round((b?.points ?? 0) - (a?.points ?? 0));
    if (!difference) continue;
    changes.push({ ...(b ?? a!), delta: difference, estimated: a?.estimated || b?.estimated });
    accounted += difference;
  }
  changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.name.localeCompare(b.name));
  const remainder = round(delta - accounted);
  if (remainder) changes.push({ key: "unrecorded", name: "Unattributed reputation", points: remainder, delta: remainder });
  return changes;
}

export function compareStandings(saved: Map<number, ComparisonStanding>, next: Map<number, ComparisonStanding>): StandingChange[] {
  const rows: StandingChange[] = [];
  for (const factionId of new Set([...next.keys(), ...saved.keys()])) {
    const a = saved.get(factionId), b = next.get(factionId);
    const delta = a && b ? round(b.goal.earned - a.goal.earned) : null;
    rows.push({ factionId, name: (b ?? a!).goal.name, saved: a?.goal, next: b?.goal, delta,
      changes: a && b && delta != null ? sourceChanges(a, b, delta) : [] });
  }
  return rows.sort((a, b) => Number(a.delta === null) - Number(b.delta === null)
    || (a.delta ?? 0) - (b.delta ?? 0) || a.name.localeCompare(b.name));
}
