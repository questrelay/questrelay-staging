import { useEffect, useMemo, useState } from "react";
import type { Dataset, Guide, GuideStep, Quest } from "../core/types";
import { formatDuration, formatXp } from "../core/guide";
import { Badge, Button, Card, EmptyState, ProgressBar, Select, Stat } from "./ui";
import { ChevronLeft, ChevronRight, Map as MapIcon, Pause, Play, RotateCcw, SkipForward } from "lucide-react";

interface ReplayItem {
  id: number;
  name: string;
  count: number;
  choice: boolean;
}

interface ReplayReward {
  questId: number;
  questName: string;
  stepId: string;
  stepIndex: number;
  stepKind: GuideStep["kind"];
  xp: number;
  money: number;
  items: ReplayItem[];
}

interface RouteReplayerProps {
  guide: Guide;
  dataset: Dataset;
  onShowMap: (step: GuideStep) => void;
}

const KIND_LABELS: Record<string, string> = {
  accept: "Accept",
  turnin: "Turn in",
  collect: "Collect",
  kill: "Kill",
  travel: "Travel",
  fly: "Fly",
  transport: "Transport",
  hearth: "Hearthstone",
  dungeon: "Dungeon",
  talk: "Talk",
  use: "Use",
  explore: "Explore",
  train: "Train",
  profession: "Profession",
  reputation: "Reputation",
  grind: "Grind",
  note: "Note",
};

function kindLabel(kind: GuideStep["kind"]): string {
  return KIND_LABELS[kind] ?? kind;
}

function formatMoney(copper: number): string {
  const total = Math.round(copper || 0);
  const absolute = Math.abs(total);
  const gold = Math.floor(absolute / 10_000);
  const silver = Math.floor((absolute % 10_000) / 100);
  const rest = absolute % 100;
  const parts: string[] = [];
  if (gold > 0) parts.push(`${gold.toLocaleString()}g`);
  if (silver > 0) parts.push(`${silver}s`);
  if (rest > 0 || parts.length === 0) parts.push(`${rest}c`);
  return `${total < 0 ? "-" : ""}${parts.join(" ")}`;
}

function itemName(dataset: Dataset, id: number): string {
  return dataset.items[String(id)]?.name ?? `Item ${id}`;
}

function questItems(dataset: Dataset, quest: Quest | undefined): ReplayItem[] {
  return (quest?.rewardItems ?? []).map((item) => ({
    id: item.id,
    name: itemName(dataset, item.id),
    count: item.count,
    choice: item.choice,
  }));
}

function itemLabel(item: ReplayItem): string {
  return `${item.name}${item.count > 1 ? ` ×${item.count}` : ""}${item.choice ? " (choice)" : ""}`;
}

function itemSummary(items: ReplayItem[]): string {
  if (!items.length) return "No item rewards";
  const shown = items.slice(0, 2).map(itemLabel);
  return shown.join(", ") + (items.length > 2 ? ` +${items.length - 2}` : "");
}

export function RouteReplayer({ guide, dataset, onShowMap }: RouteReplayerProps) {
  const steps = guide.steps;
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);

  useEffect(() => {
    setIndex(0);
    setPlaying(false);
  }, [guide.id, guide.steps.length]);

  useEffect(() => {
    if (!playing || !steps.length) return;
    if (index >= steps.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(
      () => setIndex((current) => Math.min(steps.length - 1, current + 1)),
      Math.max(40, 900 / speed),
    );
    return () => window.clearTimeout(timer);
  }, [playing, index, speed, steps.length]);

  const { rewards, rewardsByStep, totals, stepTotals, rewardXp } = useMemo(() => {
    const seen = new Set<number>();
    const entries: ReplayReward[] = [];
    const byStep = new Map<number, ReplayReward[]>();
    const turnInIndex = new Map<number, number>();
    guide.steps.forEach((step, stepIndex) => {
      if (step.kind === "turnin" && step.questId && !turnInIndex.has(step.questId)) {
        turnInIndex.set(step.questId, stepIndex);
      }
    });

    const add = (reward: ReplayReward) => {
      if (!reward.questId || seen.has(reward.questId)) return;
      seen.add(reward.questId);
      entries.push(reward);
      const list = byStep.get(reward.stepIndex) ?? [];
      list.push(reward);
      byStep.set(reward.stepIndex, list);
    };

    guide.steps.forEach((step, stepIndex) => {
      if (step.kind === "turnin" && step.questId) {
        const quest = dataset.questById.get(step.questId);
        add({
          questId: step.questId,
          questName: step.questName || quest?.name || `Quest ${step.questId}`,
          stepId: step.id,
          stepIndex,
          stepKind: step.kind,
          xp: step.xp ?? 0,
          money: quest?.rewardMoney ?? 0,
          items: questItems(dataset, quest),
        });
      } else if (step.kind === "dungeon") {
        for (const reward of step.questRewards ?? []) {
          const quest = dataset.questById.get(reward.id);
          const turnInAt = turnInIndex.get(reward.id);
          add({
            questId: reward.id,
            questName: reward.name || quest?.name || `Quest ${reward.id}`,
            stepId: turnInAt != null ? guide.steps[turnInAt].id : step.id,
            stepIndex: turnInAt ?? stepIndex,
            stepKind: turnInAt != null ? "turnin" : step.kind,
            xp: reward.xp ?? 0,
            money: reward.money ?? quest?.rewardMoney ?? 0,
            items: questItems(dataset, quest),
          });
        }
      }
    });

    entries.sort((a, b) => a.stepIndex - b.stepIndex);

    let xp = 0;
    let money = 0;
    let items = 0;
    let quests = 0;
    const cumulative = guide.steps.map((step, stepIndex) => {
      xp += step.xp ?? 0;
      const here = byStep.get(stepIndex) ?? [];
      for (const reward of here) {
        // Negative reward money is a quest cost (attunements/librams), not a loss
        // of reward gold. Keep it visible in the ledger, but do not subtract it
        // from the "quest gold earned" total.
        money += Math.max(0, reward.money);
        const guaranteed = reward.items.filter((item) => !item.choice).reduce((sum, item) => sum + item.count, 0);
        const choice = reward.items.some((item) => item.choice) ? 1 : 0;
        items += guaranteed + choice;
      }
      quests += here.length;
      return { xp: Math.round(xp), money, items, quests };
    });

    return {
      rewards: entries,
      rewardsByStep: byStep,
      totals: cumulative[cumulative.length - 1] ?? { xp: 0, money: 0, items: 0, quests: 0 },
      stepTotals: cumulative,
      rewardXp: entries.reduce((sum, reward) => sum + reward.xp, 0),
    };
  }, [dataset, guide.steps]);

  if (!steps.length) {
    return (
      <Card>
        <EmptyState icon={<MapIcon size={28} />} title="Nothing to replay">
          This guide does not contain any steps.
        </EmptyState>
      </Card>
    );
  }

  const current = steps[Math.max(0, Math.min(index, steps.length - 1))];
  const currentTotals = stepTotals[index] ?? { xp: 0, money: 0, items: 0, quests: 0 };
  const currentRewards = rewardsByStep.get(index) ?? [];
  const nextReward = rewards.find((reward) => reward.stepIndex > index);
  const windowSize = Math.min(12, steps.length);
  const windowStart = Math.max(0, Math.min(index - Math.floor(windowSize / 2), steps.length - windowSize));
  const windowSteps = steps.slice(windowStart, windowStart + windowSize);
  const progress = steps.length > 1 ? index / (steps.length - 1) : 1;

  const seek = (next: number) => {
    setPlaying(false);
    setIndex(Math.max(0, Math.min(steps.length - 1, next)));
  };
  const togglePlay = () => {
    if (index >= steps.length - 1) {
      setIndex(0);
      setPlaying(true);
      return;
    }
    setPlaying((value) => !value);
  };

  return (
    <div className="replay">
      <Card className="replay-controls">
        <div className="replay-buttons">
          <Button variant="primary" onClick={togglePlay} icon={playing ? <Pause size={16} /> : <Play size={16} />} aria-pressed={playing}>
            {playing ? "Pause" : index >= steps.length - 1 ? "Replay" : "Play"}
          </Button>
          <Button variant="ghost" onClick={() => seek(index - 1)} disabled={index <= 0} icon={<ChevronLeft size={16} />}>Prev</Button>
          <Button variant="ghost" onClick={() => seek(index + 1)} disabled={index >= steps.length - 1} icon={<ChevronRight size={16} />}>Next</Button>
          <Button variant="ghost" onClick={() => { setIndex(0); setPlaying(false); }} icon={<RotateCcw size={15} />}>Reset</Button>
          <Button variant="ghost" onClick={() => nextReward && seek(nextReward.stepIndex)} disabled={!nextReward} icon={<SkipForward size={15} />}>Next reward</Button>
          <label className="replay-speed">
            <span>Speed</span>
            <Select value={String(speed)} onChange={(value) => setSpeed(Number(value))}>
              <option value="0.5">0.5×</option>
              <option value="1">1×</option>
              <option value="2">2×</option>
              <option value="4">4×</option>
              <option value="8">8×</option>
              <option value="16">16×</option>
            </Select>
          </label>
        </div>
        <ProgressBar value={progress} label={`Step ${index + 1} of ${steps.length}`} showValue tone="gold" />
        <input
          className="range-input replay-scrub"
          type="range"
          min={0}
          max={Math.max(0, steps.length - 1)}
          value={index}
          onChange={(event) => seek(Number(event.target.value))}
          aria-label="Route step"
          style={{ ["--range-progress" as string]: `${progress * 100}%` }}
        />
      </Card>

      <div className="summary-grid replay-stats">
        <Stat label="Level" value={current.level ?? guide.character.level} hint={`Step ${index + 1} / ${steps.length}`} tone="gold" />
        <Stat label="XP so far" value={formatXp(currentTotals.xp)} hint={`of ${formatXp(totals.xp)}`} tone="blue" />
        <Stat label="Quest gold" value={formatMoney(currentTotals.money)} hint={`of ${formatMoney(totals.money)}`} tone="gold" />
        <Stat label="Quest items" value={currentTotals.items} hint={`of ${totals.items} rewarded`} tone="green" />
        <Stat label="Quests rewarded" value={`${currentTotals.quests}/${rewards.length}`} hint="earned / in route" tone="purple" />
      </div>

      <div className="replay-main">
        <div className="replay-left" role="region" aria-label="Current step and timeline" tabIndex={0}>
          <Card className="replay-current">
            <div className="replay-current-head">
              <div>
                <span className="eyebrow">{kindLabel(current.kind)} · step {index + 1}</span>
                <h2>{current.title}</h2>
                <p className="muted small">{current.detail}</p>
                <span className="muted small">
                  {current.zoneName} · level {current.level ?? guide.character.level}
                  {current.time != null ? ` · at ${formatDuration(current.time)}` : ""}
                </span>
              </div>
              <div className="replay-current-actions">
                {current.optional && <Badge tone="gold">Optional</Badge>}
                {current.xp ? <Badge tone="blue">+{formatXp(current.xp)} XP</Badge> : null}
                <Button variant="ghost" size="sm" onClick={() => onShowMap(current)} icon={<MapIcon size={14} />}>Show on map</Button>
              </div>
            </div>

            {currentRewards.length > 0 && (
              <div className="replay-reward-list">
                {currentRewards.map((reward) => (
                  <div key={`${reward.questId}-${reward.stepIndex}`} className="replay-reward">
                    <div>
                      <strong>{reward.questName}</strong>
                      <span className="muted small">Quest completed</span>
                    </div>
                    <div className="replay-reward-figures">
                      <span>{formatXp(reward.xp)} XP</span>
                      {reward.money !== 0 && <span className={reward.money < 0 ? "replay-cost" : ""}>{formatMoney(reward.money)}</span>}
                      <span className="replay-reward-items">
                        {reward.items.length > 0
                          ? reward.items.map((item) => <Badge key={item.id} tone={item.choice ? "gold" : "neutral"}>{itemLabel(item)}</Badge>)
                          : <span className="muted small">No items</span>}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="replay-timeline">
            <div className="card-head">
              <div><span className="eyebrow">Step window</span><h2>Around step {index + 1}</h2></div>
              <span className="muted small">{steps.length.toLocaleString()} total steps</span>
            </div>
            <div className="replay-step-list">
              {windowSteps.map((step, offset) => {
                const stepIndex = windowStart + offset;
                const stepRewards = rewardsByStep.get(stepIndex) ?? [];
                return (
                  <button
                    key={step.id}
                    type="button"
                    className={`replay-step-row${stepIndex === index ? " active" : ""}${stepIndex < index ? " past" : ""}`}
                    onClick={() => seek(stepIndex)}
                    aria-current={stepIndex === index ? "step" : undefined}
                  >
                    <span className="replay-step-index">{stepIndex + 1}</span>
                    <span className="replay-step-main">
                      <strong>{step.title}</strong>
                      <span className="muted small">{kindLabel(step.kind)} · {step.zoneName}</span>
                    </span>
                    <span className="replay-step-meta">
                      {step.xp ? `${formatXp(step.xp)} XP` : ""}
                      {stepRewards.length > 0 && <span className="replay-reward-mark" title="Quest reward">◆</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>
        </div>

        <Card className="replay-ledger">
          <div className="card-head">
            <div><span className="eyebrow">Reward ledger</span><h2>{rewards.length.toLocaleString()} quests</h2></div>
            <div className="replay-ledger-total">
              <strong>{formatXp(rewardXp)} quest XP</strong>
              <span className="muted small">{formatMoney(totals.money)}</span>
            </div>
          </div>
          <div className="replay-ledger-list" role="region" aria-label="Quest reward entries" tabIndex={0}>
            {rewards.length === 0 && <p className="muted small">No quest turn-ins in this route.</p>}
            {rewards.map((reward) => (
              <button
                key={`${reward.questId}-${reward.stepIndex}`}
                type="button"
                className={`replay-ledger-row${reward.stepIndex === index ? " active" : ""}${reward.stepIndex < index ? " past" : ""}`}
                onClick={() => seek(reward.stepIndex)}
                aria-current={reward.stepIndex === index ? "step" : undefined}
                title={reward.items.map(itemLabel).join(", ") || "No item rewards"}
              >
                <span className="replay-ledger-top">
                  <strong>{reward.questName}</strong>
                  <span className="replay-ledger-figures">
                    <span>{formatXp(reward.xp)} XP</span>
                    {reward.money !== 0 && <span className={reward.money < 0 ? "replay-cost" : ""}>{formatMoney(reward.money)}</span>}
                  </span>
                </span>
                <span className="replay-ledger-items">Step {reward.stepIndex + 1} · {itemSummary(reward.items)}</span>
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
