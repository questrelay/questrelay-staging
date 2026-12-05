import { useState } from "react";
import { learnedPrimaryProfessionIds, trainingCatalog } from "../core/trainingCatalog";
import type { PlanPreferences, ProfessionState } from "../core/types";
import { Toggle } from "./ui";

function SkillTarget({ name, target, onCommit, feedbackId }: {
  name: string; target: number; onCommit: (skill: number) => void; feedbackId: string;
}) {
  const [error, setError] = useState<"invalid" | "restored" | null>(null);
  return <>
    <label className="training-target-skill">Target
      <input className="text-input" type="number" min={1} max={300} required
        aria-label={name + " target skill"} aria-invalid={error === "invalid" || undefined}
        aria-describedby={error ? feedbackId : undefined} defaultValue={target}
        onChange={event => setError(event.currentTarget.validity.valid ? null : "invalid")}
        onBlur={event => {
          const input = event.currentTarget;
          if (input.validity.valid) {
            if (input.valueAsNumber !== target) onCommit(input.valueAsNumber);
            setError(null);
          } else {
            input.value = String(target);
            setError("restored");
          }
        }} />
    </label>
    <small className="training-target-feedback panel-error" id={feedbackId} role="status">
      {error && `Enter a whole number from 1 to 300. ${name} target ${error === "restored" ? "restored to" : "is still"} ${target}.`}
    </small>
  </>;
}

export function TrainingPreferences({ value, onChange, professionProgress }: {
  value: PlanPreferences; onChange: (value: PlanPreferences) => void; professionProgress: ReadonlyMap<number, ProfessionState>;
}) {
  const targets = value.professionTargets ?? [];
  const learned = learnedPrimaryProfessionIds(professionProgress.values());
  const primaryCount = learned.size + trainingCatalog.professions.filter(p => p.primary && !learned.has(p.id) &&
    targets.some(goal => goal.id === p.id)).length;
  const learnedNames = [...learned].map(id => professionProgress.get(id)?.name).filter(Boolean);
  const toggleTarget = (id: number, checked: boolean) => {
    onChange({ ...value, professionTargets: checked ? [...targets, { id, target: 300 }] : targets.filter(goal => goal.id !== id) });
  };
  const setTarget = (id: number, target: number) => {
    onChange({ ...value, professionTargets: targets.map(goal => goal.id === id ? { id, target } : goal) });
  };
  return <div id="prefs-panel-training" role="tabpanel" aria-labelledby="prefs-tab-training" className="tab-panel preference-tab-panel training-panel">
    <div className="panel-inset">
      <Toggle checked={value.routineClassTraining === true} onChange={routineClassTraining => onChange({ ...value, routineClassTraining })}
        label="Visit class trainers" hint="Add stops to review available spells and ranks as you level. You choose which lessons to buy." />
    </div>
    <div className="preference-block">
      <h3>Profession skill targets</h3>
      <p className="muted small">Set a base skill goal from 1 to 300 for each profession you want to train.</p>
      <div className="training-targets">
        {[true, false].map(primary => <fieldset key={String(primary)} aria-describedby={primary ? "training-primary-limit" : undefined}>
          <legend>{primary ? "Primary professions" : "Secondary skills"}</legend>
          {primary && <p className="muted small" id="training-primary-limit">Choose up to two primary professions, including any you have learned.
            {learnedNames.length > 0 && ` Your character knows ${learnedNames.join(", ")}.`}</p>}
          {trainingCatalog.professions.filter(p => p.primary === primary).map(p => {
            const current = professionProgress.get(p.id)?.skill ?? 0;
            const selected = targets.find(row => row.id === p.id);
            const full = p.primary && primaryCount >= 2 && !selected && current === 0;
            const skillId = `training-current-${p.id}`;
            return <div className="training-target" key={p.id}>
              <div>
                <label><input type="checkbox" checked={!!selected} disabled={full}
                  aria-describedby={current > 0 ? skillId : full ? "training-primary-limit" : undefined}
                  onChange={event => toggleTarget(p.id, event.target.checked)} />
                  <span>{p.name}</span></label>
                {current > 0 && <small className="training-current muted" id={skillId}>Base skill {current}</small>}
              </div>
              {selected && <SkillTarget name={p.name} target={selected.target} onCommit={target => setTarget(p.id, target)}
                feedbackId={`training-feedback-${p.id}`} />}
            </div>;
          })}
        </fieldset>)}
      </div>
    </div>
  </div>;
}
