import { useEffect, useMemo, useState } from "react";
import type { Dataset, Guide, GuideStep } from "../core/types";
import { replayRewards, type ReplayItem } from "../core/replayRewards";
import { formatDuration, formatMoney, formatXp, stepTravelDetail } from "../core/guide";
import { hasMapPosition, sameMapPosition } from "../core/mapWalks";
import { Badge, Button, Card, EmptyState, ProgressBar, Select, Stat } from "./ui";
import { ChevronLeft, ChevronRight, Map as MapIcon, Pause, Play, RotateCcw, SkipForward } from "lucide-react";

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

function itemRange(min: number, max: number): string {
  return min === max ? min.toLocaleString() : `${min.toLocaleString()}–${max.toLocaleString()}`;
}

function itemLabel(item: ReplayItem, handins: number): string {
  const count = item.choice ? item.count : item.count * handins;
  const role = item.choice ? (handins > 1 ? " (choice per hand-in)" : " (choice)") : "";
  return `${item.name}${count > 1 ? ` ×${count}` : ""}${role}`;
}

function itemSummary(items: ReplayItem[], handins: number): string {
  if (!items.length) return "No item rewards";
  const shown = items.slice(0, 2).map(i => itemLabel(i, handins));
  return shown.join(", ") + (items.length > 2 ? ` +${items.length - 2}` : "");
}

export function RouteReplayer({ guide, dataset, onShowMap }: RouteReplayerProps) {
  const start = guide.summary.levelCurve[0] ?? guide.character;
  const { steps, rewards, rewardsByStep, totals, stepTotals, rewardXp } = useMemo(
    () => replayRewards(guide.steps, dataset, start), [guide.steps, dataset, start],
  );
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);

  useEffect(() => {
    setIndex(0);
    setPlaying(false);
  }, [guide.id, guide.routeRevision, guide.steps.length]);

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

  if (!steps.length) {
    return (
      <Card>
        <EmptyState icon={<MapIcon size={28} />} title="Nothing to replay">
          This guide does not contain any steps.
        </EmptyState>
      </Card>
    );
  }

  const currentIndex = Math.max(0, Math.min(index, steps.length - 1));
  const current = steps[currentIndex], previous = steps[currentIndex - 1];
  const atTime = current.time == null ? undefined : current.time - (current.landingWalkMinutes ?? 0);
  const includesOnwardWalk = current.landingWalkMinutes == null && hasMapPosition(current.arrival) &&
    hasMapPosition(current.journeyDestination) && !sameMapPosition(current.arrival, current.journeyDestination);
  const groundMinutes = current.travelMinutes ?? (hasMapPosition(previous?.journeyDestination) &&
    hasMapPosition(current) && sameMapPosition(previous.journeyDestination, current) ? previous.landingWalkMinutes : undefined);
  const currentTotals = stepTotals[Math.min(index, steps.length - 1)];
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
        <Stat label="Quest income" value={formatMoney(currentTotals.money)} hint={`of ${formatMoney(totals.money)}${totals.knownCosts ? ` · ${formatMoney(currentTotals.knownCosts)} in known costs so far` : ""}`} tone="gold" />
        <Stat label="Quest items" value={itemRange(currentTotals.itemsMin, currentTotals.itemsMax)} hint={`of ${itemRange(totals.itemsMin, totals.itemsMax)} rewarded`} tone="green" />
        <Stat label="Hand-ins" value={`${currentTotals.handins}/${totals.handins}`} hint="earned / in route" tone="purple" />
      </div>

      <div className="replay-main">
        <div className="replay-left" role="region" aria-label="Current step and timeline" tabIndex={0}>
          <Card className="replay-current">
            <div className="replay-current-head">
              <div>
                <span className="eyebrow">{kindLabel(current.kind)} · step {index + 1}</span>
                <h2>{current.title}</h2>
                <p className="muted small">{stepTravelDetail(current)}</p>
                <span className="muted small">
                  {current.zoneName} · level {current.level ?? guide.character.level}
                  {atTime != null ? ` · ${includesOnwardWalk ? "journey ends at" : "at"} ${formatDuration(atTime)}` : ""}
                  {groundMinutes != null && groundMinutes > 0 &&
                    ` · ${groundMinutes < 1 ? Math.max(1, Math.round(groundMinutes * 60)) + "s" : formatDuration(groundMinutes)} ground travel`}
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
                      <strong>{reward.questName}{reward.count > 1 && ` ×${reward.count.toLocaleString()}`}</strong>
                      <span className="muted small">{reward.count === 1 ? "Quest completed" : `${reward.count.toLocaleString()} hand-ins`}</span>
                    </div>
                    <div className="replay-reward-figures">
                      <span>{formatXp(reward.xp)} XP</span>
                      {reward.money !== 0 && <span className={reward.money < 0 ? "replay-cost" : ""}>{formatMoney(reward.money)}</span>}
                      <span className="replay-reward-items">
                        {reward.items.length > 0
                          ? reward.items.map((item) => <Badge key={item.id} tone={item.choice ? "gold" : "neutral"}>{itemLabel(item, reward.count)}</Badge>)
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
            <div><span className="eyebrow">Reward ledger</span><h2>{totals.handins.toLocaleString()} {totals.handins === 1 ? "hand-in" : "hand-ins"}</h2></div>
            <div className="replay-ledger-total">
              <strong>{formatXp(rewardXp)} quest XP</strong>
              <span className="muted small">{formatMoney(totals.money)} earned</span>
            </div>
          </div>
          {(totals.knownCosts > 0 || totals.unpricedPurchases > 0 || totals.unpricedFlights > 0) && (
            <details className="replay-expenses">
              <summary>{totals.knownCosts ? `Known route costs · ${formatMoney(totals.knownCosts)}` : "Prices to confirm"}</summary>
              <dl>
                {totals.flights > 0 && <><dt>Flight base fares</dt><dd>{formatMoney(totals.flights)}</dd></>}
                {totals.vendors > 0 && <><dt>Vendor base prices</dt><dd>{formatMoney(totals.vendors)}</dd></>}
                {totals.training > 0 && <><dt>Riding training</dt><dd>{formatMoney(totals.training)}</dd></>}
                {totals.fees > 0 && <><dt>Quest hand-in fees</dt><dd>{formatMoney(totals.fees)}</dd></>}
                {totals.unpricedFlights > 0 && <><dt>Unpriced flight bookings</dt><dd>{totals.unpricedFlights}</dd></>}
                {totals.unpricedPurchases > 0 && <><dt>Unpriced shopping steps</dt><dd>{totals.unpricedPurchases}</dd></>}
              </dl>
            </details>
          )}
          <div className="replay-ledger-list" role="region" aria-label="Quest reward entries" tabIndex={0}>
            {rewards.length === 0 && <p className="muted small">No quest turn-ins in this route.</p>}
            {rewards.map((reward) => (
              <button
                key={`${reward.questId}-${reward.stepIndex}`}
                type="button"
                className={`replay-ledger-row${reward.stepIndex === index ? " active" : ""}${reward.stepIndex < index ? " past" : ""}`}
                onClick={() => seek(reward.stepIndex)}
                aria-current={reward.stepIndex === index ? "step" : undefined}
                title={reward.items.map(item => itemLabel(item, reward.count)).join(", ") || "No item rewards"}
              >
                <span className="replay-ledger-top">
                  <strong>{reward.questName}{reward.count > 1 && ` ×${reward.count.toLocaleString()}`}</strong>
                  <span className="replay-ledger-figures">
                    <span>{formatXp(reward.xp)} XP</span>
                    {reward.money !== 0 && <span className={reward.money < 0 ? "replay-cost" : ""}>{formatMoney(reward.money)}</span>}
                  </span>
                </span>
                <span className="replay-ledger-items">Step {reward.stepIndex + 1} · {itemSummary(reward.items, reward.count)}</span>
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
