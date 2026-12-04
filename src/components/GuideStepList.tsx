import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { currentStepIndex, stepQuestIds, stepTravelDetail } from "../core/guide";
import { catalogQuestMatches } from "../core/questLookup";
import type { CharacterProfile, Dataset, Guide, GuideProgress, GuideStep, StepKind } from "../core/types";
import { FarmStanding } from "./FarmStanding";
import { Badge, SearchInput } from "./ui";
import {
  Check,
  Compass,
  DoorOpen,
  Flame,
  Footprints,
  Hammer,
  MessageSquare,
  Pickaxe,
  Plane,
  ScrollText,
  Ship,
  Skull,
  Sparkles,
  Star,
  Target,
} from "lucide-react";

const KIND_META: Record<StepKind, { icon: React.ReactNode; label: string; tone: string }> = {
  travel: { icon: <Footprints size={15} />, label: "Travel", tone: "blue" },
  fly: { icon: <Plane size={15} />, label: "Flight", tone: "blue" },
  transport: { icon: <Ship size={15} />, label: "Transport", tone: "blue" },
  hearth: { icon: <Flame size={15} />, label: "Hearthstone", tone: "gold" },
  accept: { icon: <ScrollText size={15} />, label: "Accept", tone: "gold" },
  kill: { icon: <Skull size={15} />, label: "Kill", tone: "red" },
  collect: { icon: <Pickaxe size={15} />, label: "Collect", tone: "green" },
  use: { icon: <Target size={15} />, label: "Use", tone: "purple" },
  explore: { icon: <Compass size={15} />, label: "Explore", tone: "blue" },
  talk: { icon: <MessageSquare size={15} />, label: "Talk", tone: "green" },
  turnin: { icon: <Check size={15} />, label: "Turn in", tone: "gold" },
  dungeon: { icon: <DoorOpen size={15} />, label: "Dungeon", tone: "purple" },
  train: { icon: <Hammer size={15} />, label: "Train", tone: "blue" },
  profession: { icon: <Hammer size={15} />, label: "Profession", tone: "green" },
  reputation: { icon: <Star size={15} />, label: "Reputation", tone: "gold" },
  note: { icon: <Sparkles size={15} />, label: "Note", tone: "gold" },
};

type Filter = "all" | "quests" | "travel" | "extras";

function revealStep(entry: HTMLDivElement | null) {
  const list = entry?.parentElement;
  if (!entry || !list) return;
  const row = entry.getBoundingClientRect();
  const pane = list.getBoundingClientRect();
  if (row.top < pane.top || row.bottom > pane.bottom) {
    list.scrollTop += row.top - pane.top - Math.max(0, (list.clientHeight - row.height) / 2);
  }
}

export function GuideStepList({
  guide,
  dataset,
  progress,
  profile,
  previewStepId,
  onToggle,
  onSelect,
  compact = false,
}: {
  guide: Guide;
  dataset: Dataset;
  progress: GuideProgress;
  profile: CharacterProfile | null;
  previewStepId?: string;
  onToggle: (stepId: string, done: boolean) => void;
  onSelect?: (step: GuideStep) => void;
  compact?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const done = useMemo(() => new Set(progress.completed), [progress.completed]);
  const currentIndex = currentStepIndex(guide, progress, done);
  const current = guide.steps[currentIndex];
  const listRef = useRef<HTMLDivElement>(null);
  const previewEntry = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const entry = previewEntry.current;
    if (!entry) return;
    revealStep(entry);
    // Rendering the newly visible rows replaces their estimated offscreen heights.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => revealStep(entry));
    });
    return () => cancelAnimationFrame(frame);
  }, [previewStepId, filter, query]);

  const entries = useMemo(() => guide.steps.map((step, index) => {
    const ids = stepQuestIds(step);
    const terms = [step.title, stepTravelDetail(step), step.zoneName, step.npcName, step.questName];
    for (const ref of step.objectiveRefs ?? []) terms.push(ref.name);
    for (const reward of step.questRewards ?? []) terms.push(reward.name);
    for (const id of ids) terms.push(dataset.questById.get(id)?.name);
    return { step, number: index + 1, ids, text: terms.join(" ").toLowerCase() };
  }), [guide.steps, dataset]);

  const steps = useMemo(() => {
    const q = query.trim().toLowerCase();
    const questId = /^#?\d+$/.test(q) ? Number(q.replace(/^#/, "")) : undefined;
    return entries.filter(({ step, ids, text }) => {
      if (filter === "quests" && !ids.size) return false;
      if (filter === "travel" && step.kind !== "travel" && step.kind !== "fly" && step.kind !== "transport" && step.kind !== "hearth") return false;
      if (filter === "extras" && !["dungeon", "profession", "train", "reputation", "note"].includes(step.kind)) return false;
      return questId !== undefined ? ids.has(questId) : !q || text.includes(q);
    });
  }, [entries, filter, query]);

  const catalog = useMemo(() => !steps.length && (filter === "all" || filter === "quests")
    ? catalogQuestMatches(dataset, guide, query) : [], [dataset, guide, query, steps.length, filter]);

  let lastZone = 0;
  return (
    <div className={`step-list${compact ? " compact" : ""}`}>
      <div className="step-list-tools">
        <SearchInput value={query} onChange={setQuery} placeholder="Find a step or quest…" />
        <div className="filter-row" role="group" aria-label="Step filter">
          {([
            ["all", "All"],
            ["quests", "Quests"],
            ["travel", "Travel"],
            ["extras", "Extras"],
          ] as [Filter, string][]).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} className={filter === id ? "active" : ""} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {current && filter === "all" && !query && (
        <button
          className="current-step-banner"
          onClick={() => {
            onSelect?.(current);
            const button = listRef.current?.querySelector<HTMLButtonElement>('[aria-current="step"]');
            button?.focus({ preventScroll: true });
            revealStep(button?.closest<HTMLDivElement>(".step-entry") ?? null);
          }}
          type="button"
        >
          <span className="current-pulse" />
          <span>
            <small>Current step {currentIndex + 1}</small>
            <strong>{current.title}</strong>
            <FarmStanding target={current.reputationTarget} profile={profile} opening={guide.character} />
          </span>
          <span className="current-zone">{current.zoneName}</span>
        </button>
      )}
      <div className="step-scroll" ref={listRef} role="region" aria-label="Route steps" tabIndex={0}
        style={{ "--step-number-width": `${String(guide.steps.length).length}ch` } as CSSProperties}>
        {steps.map(({ step, number }) => {
          const meta = KIND_META[step.kind] ?? KIND_META.note;
          const isDone = done.has(step.id);
          const isCurrent = step.id === current?.id;
          const isPreview = step.id === previewStepId;
          const showZone = step.zone !== lastZone && step.zoneName;
          lastZone = step.zone;
          return (
            <div key={step.id} ref={isPreview ? previewEntry : undefined} className="step-entry">
              {showZone && (
                <div className="zone-divider">
                  <span>{step.zoneName}</span>
                  {step.level != null && <small>level {step.level}</small>}
                </div>
              )}
              <div className={`step-row${isDone ? " done" : ""}${isCurrent ? " current" : ""}${isPreview ? " previewed" : ""}${step.optional ? " optional" : ""}`} onClick={() => onSelect?.(step)}>
                <span className="step-number" aria-hidden="true">{number}</span>
                <button
                  type="button"
                  className={`step-check${isDone ? " checked" : ""}`}
                  aria-label={isDone ? `Mark ${step.title} not done` : `Mark ${step.title} done`}
                  aria-description={`Step ${number}`}
                  aria-pressed={isDone}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggle(step.id, !isDone);
                  }}
                >
                  {isDone && <Check size={13} />}
                </button>
                <span className={`step-kind ${meta.tone}`} title={meta.label}>{meta.icon}</span>
                <div className="step-body">
                  <div className="step-title-row">
                    <strong>{onSelect ? <button type="button" className="step-title-button" aria-current={isCurrent ? "step" : undefined} aria-pressed={isPreview} aria-description={`Step ${number}`}
                      onClick={(event) => { event.stopPropagation(); onSelect(step); }}>{step.title}</button> : step.title}</strong>
                    {step.optional && <Badge tone="neutral">optional</Badge>}
                  </div>
                  {(step.detail || step.rideApproach || step.travelSpell) && <span className="step-detail">{stepTravelDetail(step)}</span>}
                </div>
                <div className="step-meta">
                  {step.xp ? <span className="xp-chip">{step.xp.toLocaleString()} XP</span> : null}
                  {step.level != null && <span className="muted small">lvl {step.level}</span>}
                </div>
              </div>
            </div>
          );
        })}
        {catalog.length > 0 ? (
          <section className="catalog-matches" aria-label="Quest catalog matches">
            <h3>Outside this guide</h3>
            {catalog.map(({ quest, reason, pickup, turnIn }) => (
              <div key={quest.id}>
                <strong>{quest.name} <small>#{quest.id}</small></strong>
                <p>{reason}</p>
                {pickup && <p className="small">{pickup}</p>}
                {turnIn && <p className="small">{turnIn}</p>}
              </div>
            ))}
          </section>
        ) : steps.length === 0 && <p className="muted small empty-inline">No steps match this filter.</p>}
      </div>
    </div>
  );
}

export function stepIcon(kind: StepKind) {
  return KIND_META[kind]?.icon;
}
