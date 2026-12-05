import { useEffect, useRef, useState } from "react";
import { Check, LockKeyhole, Minus, Plus } from "lucide-react";
import { isPrimaryProfession, learnedPrimaryProfessionIds, plannedPrimaryProfessionIds, PRIMARY_PROFESSION_LIMIT } from "../core/professions";
import { trainingCatalog } from "../core/trainingCatalog";
import type { PlanPreferences, ProfessionInfo, ProfessionState } from "../core/types";
import { Toggle } from "./ui";

const trainingById = new Map(trainingCatalog.professions.map(p => [p.id, p]));

function SkillTarget({ profession, target, onCommit }: {
  profession: ProfessionInfo; target: number; onCommit: (skill: number) => void;
}) {
  const { id, name } = profession;
  const [draft, setDraft] = useState(String(target));
  const [feedback, setFeedback] = useState("");
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => { setDraft(String(target)); }, [target]);
  const number = Number(draft);
  const valid = draft.trim() !== "" && Number.isInteger(number) && number >= 1 && number <= 300;
  const current = valid ? number : target;
  const hint = `training-feedback-${id}`;
  const commit = (skill: number) => {
    setDraft(String(skill));
    setFeedback("");
    if (skill !== target) onCommit(skill);
  };
  const adjust = (skill: number) => {
    commit(skill);
    setAnnouncement(`${name} target skill ${skill}`);
  };
  const finishTyping = () => {
    if (valid) commit(number);
    else {
      setDraft(String(target));
      setFeedback(`Enter a whole number from 1 to 300. Target restored to ${target}.`);
    }
  };
  return <>
    <div className="profession-target-row">
      <label htmlFor={`skill-target-${id}`}>Target skill</label>
      <div className="profession-stepper">
        <button type="button" aria-label={`${name} decrease target skill`} disabled={current <= 1}
          onClick={() => adjust(current - 1)}><Minus size={14} aria-hidden="true" /></button>
        <input id={`skill-target-${id}`} type="number" min={1} max={300} step={1} required
          aria-label={`${name} target skill`} aria-invalid={!valid || undefined}
          aria-describedby={feedback ? hint : undefined} value={draft}
          onChange={event => {
            setDraft(event.currentTarget.value);
            setFeedback(event.currentTarget.validity.valid ? "" : "Enter a whole number from 1 to 300.");
          }}
          onBlur={finishTyping}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); finishTyping(); } }} />
        <button type="button" aria-label={`${name} increase target skill`} disabled={current >= 300}
          onClick={() => adjust(current + 1)}><Plus size={14} aria-hidden="true" /></button>
      </div>
    </div>
    <span className="visually-hidden" role="status">{announcement}</span>
    <small id={hint} className="profession-feedback panel-error" role="status">{feedback}</small>
  </>;
}

function ProfessionCard({ profession, current, showProgress, quests, target, canTrain, unavailable, onChange }: {
  profession: ProfessionInfo; current?: ProfessionState; showProgress: boolean; quests: boolean;
  target?: number; canTrain: boolean; unavailable: boolean;
  onChange: (quests: boolean, target?: number) => void;
}) {
  const { id, name } = profession;
  const selected = quests || target !== undefined;
  const header = useRef<HTMLButtonElement>(null);
  const progress = current && current.skill > 0 ? current : undefined;
  const bonus = progress?.bonus;
  const baseSkill = progress && (progress.max > 0 ? `${progress.skill} / ${progress.max}` : `Base skill ${progress.skill}`);
  const skillLabel = baseSkill ? `${baseSkill}${bonus ? ` (${bonus > 0 ? "+" : ""}${bonus})` : ""}` : "Not learned";
  const update = (includeQuests: boolean, nextTarget?: number) => {
    if (!includeQuests && nextTarget === undefined) header.current?.focus();
    onChange(includeQuests, nextTarget);
  };
  return <div className={`profession-card${selected ? " selected" : ""}`}>
    <button type="button" className="profession-card-pick" ref={header} aria-label={name} aria-pressed={selected} disabled={unavailable}
      title={bonus && progress ? `${name} · ${Math.max(0, progress.skill + bonus)} with bonuses · skill targets use base skill ${progress.skill}` : undefined}
      aria-describedby={[showProgress && `profession-progress-${id}`, unavailable && "training-primary-limit"].filter(Boolean).join(" ") || undefined}
      onClick={() => update(!selected, undefined)}>
      <span className="profession-card-head">
        <span className="profession-card-name">{name}</span>
        <span className="profession-card-mark" aria-hidden="true">{selected ? <Check size={13} /> : unavailable ? <LockKeyhole size={13} /> : <Plus size={13} />}</span>
      </span>
      {showProgress && <>
        <small id={`profession-progress-${id}`} className={`profession-card-value${progress ? "" : " unlearned"}`}>{skillLabel}{bonus && progress ? <span className="visually-hidden"> · {Math.max(0, progress.skill + bonus)} with bonuses</span> : null}</small>
        {(!progress || progress.max > 0) && <span className="profession-bar" aria-hidden="true">
          <span style={{ width: `${progress && progress.max > 0 ? Math.min(100, progress.skill / progress.max * 100) : 0}%` }} />
        </span>}
      </>}
    </button>
    {selected && <div className="profession-card-options">
      <div className="profession-options-row">
        <button type="button" className="profession-option" aria-label={`${name} quests`} aria-pressed={quests}
          onClick={() => update(!quests, target)}>Quests</button>
        {canTrain && <button type="button" className="profession-option" aria-label={`${name} skill target`}
          aria-pressed={target !== undefined}
          onClick={() => update(quests, target === undefined ? 300 : undefined)}>Skill target</button>}
      </div>
      {target !== undefined && <SkillTarget profession={profession} target={target} onCommit={skill => update(quests, skill)} />}
    </div>}
  </div>;
}

export function TrainingPreferences({ value, onChange, professions, professionProgress, showSyncHint }: {
  value: PlanPreferences; onChange: (value: PlanPreferences) => void; professions: ProfessionInfo[];
  professionProgress: ReadonlyMap<number, ProfessionState>; showSyncHint: boolean;
}) {
  const targets = value.professionTargets ?? [];
  const learned = learnedPrimaryProfessionIds(professionProgress.values());
  const occupied = plannedPrimaryProfessionIds(professionProgress.values(), value);
  const atLimit = occupied.size >= PRIMARY_PROFESSION_LIMIT;
  const learnedNames = [...learned].map(id => professionProgress.get(id)?.name).filter(Boolean);
  const setProfession = (id: number, quests: boolean, target?: number) => {
    const hasQuests = value.professions.includes(id);
    const hasTarget = targets.some(row => row.id === id);
    const questIds = hasQuests === quests ? value.professions : quests ? [...value.professions, id] : value.professions.filter(p => p !== id);
    let next = targets;
    if (target === undefined) {
      if (hasTarget) next = targets.filter(row => row.id !== id);
    } else if (hasTarget) {
      next = targets.map(row => row.id === id ? { id, target } : row);
    } else {
      next = [...targets, { id, target }];
    }
    onChange({ ...value, professions: questIds, professionTargets: next });
  };
  return <div id="prefs-panel-training" role="tabpanel" aria-labelledby="prefs-tab-training" className="tab-panel preference-tab-panel training-panel">
    <div className="panel-inset">
      <Toggle checked={value.routineClassTraining === true} onChange={routineClassTraining => onChange({ ...value, routineClassTraining })}
        label="Visit class trainers" hint="Add stops to review available spells and ranks as you level. You choose which lessons to buy." />
    </div>
    <div className="preference-block">
      <h3>Professions</h3>
      <p className="muted small">Select a profession to include its quests. Add a base skill target to plan training.
        {showSyncHint && " Import or sync a character to see current skill levels."}</p>
      {[true, false].map(primary => <fieldset className="profession-group" key={String(primary)}>
        <legend>{primary ? "Primary professions" : "Secondary skills"}</legend>
        {primary && <p className="muted small" id="training-primary-limit" role="status">
          {Math.min(occupied.size, PRIMARY_PROFESSION_LIMIT)} of {PRIMARY_PROFESSION_LIMIT} primary profession slots used.
          {learnedNames.length > 0 && ` Your character knows ${learnedNames.join(", ")}.`}
          {atLimit && learned.size < PRIMARY_PROFESSION_LIMIT && " Deselect a planned profession to free a slot."}
        </p>}
        <div className="profession-grid">
          {professions.filter(p => isPrimaryProfession(p.id) === primary).map(p => {
            const target = targets.find(row => row.id === p.id)?.target;
            return <ProfessionCard key={p.id} profession={p} current={professionProgress.get(p.id)} showProgress={professionProgress.size > 0}
              quests={value.professions.includes(p.id)} target={target} canTrain={trainingById.has(p.id) || target !== undefined}
              unavailable={primary && atLimit && !occupied.has(p.id)}
              onChange={(quests, skill) => setProfession(p.id, quests, skill)} />;
          })}
        </div>
      </fieldset>)}
    </div>
  </div>;
}
