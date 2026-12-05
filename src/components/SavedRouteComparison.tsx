import { hasManualTraining, trainingCoverage } from "../core/trainingPreferences";
import { useMemo, useState } from "react";
import { classInfo, raceInfo } from "../core/data";
import { formatDuration, standingLabel } from "../core/guide";
import { auctionStandingOutlook } from "../core/auctionStandings";
import { compareStops, comparisonInputDifferences, routeFigures, type StopChange } from "../core/guideComparison";
import type { Dataset, Guide } from "../core/types";
import { RouteReputationComparison } from "./RouteReputationComparison";
import { Button } from "./ui";
import "../styles/saved-comparison.css";

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const unknown = "Unknown";
type Figures = ReturnType<typeof routeFigures>;

function DungeonList({ dataset, entries }: { dataset: Dataset; entries: Figures["mandatory"] }) {
  if (!entries) return unknown;
  if (!entries.length) return "None";
  return <ul>{entries.map(({ id, visited }) => <li key={id}>
    {dataset.dungeonById.get(id)?.name ?? "Dungeon " + id} · {visited ? "Included" : "Missing"}
  </li>)}</ul>;
}

function RouteOverview({ label, dataset, guide, figures }: { label: string; dataset: Dataset; guide: Guide; figures: Figures }) {
  const profile = guide.character;
  const outlook = useMemo(() => auctionStandingOutlook(guide), [guide]);
  const character = [profile.name, profile.realm, raceInfo(dataset, profile.race)?.name, classInfo(dataset, profile.class)?.name]
    .filter(Boolean).join(" · ");
  return <section className="comparison-side" aria-label={label + " route"}>
    <span className="eyebrow">{label}</span><h3>{guide.name}</h3>
    <p>{character} · Starting level {guide.summary.startLevel}</p>
    <dl>
      <div><dt>Level reached / target</dt><dd>{figures.finishLevel ?? unknown} / {guide.summary.targetLevel}</dd></div>
      <div><dt>Mandatory dungeons</dt><dd><DungeonList dataset={dataset} entries={figures.mandatory} /></dd></div>
      <div><dt>Optional dungeons</dt><dd><DungeonList dataset={dataset} entries={figures.optional} /></dd></div>
      <div><dt>Reputation goals</dt><dd>
        {!figures.reputations ? unknown : !figures.reputations.length ? "None" : <ul>{figures.reputations.map(goal =>
          <li key={goal.factionId}>
            <strong>{goal.result?.name ?? dataset.factionById.get(goal.factionId)?.name ?? "Faction " + goal.factionId}</strong>
            {" · " + standingLabel(goal.target) + " goal"}
            <span className="comparison-goal-result">
              {goal.result && goal.shortfall != null
                ? standingLabel(goal.result.standing) + " (" + number.format(goal.result.earned) + ") · " +
                  (goal.shortfall ? number.format(goal.shortfall) + " short" : outlook.statuses.get(goal.factionId) ?? "Reached")
                : "Final standing unknown"}
            </span>
          </li>)}</ul>}
      </dd></div>
      {!!guide.preferences.professionTargets?.length && <div><dt>Profession targets</dt><dd><ul>
        {trainingCoverage(guide.preferences, profile, guide.steps).map(row => <li key={row.id}>
          {dataset.meta.professions.find(p => p.id === row.id)?.name ?? "Profession"} · {row.planned} / {row.target} skill planned
        </li>)}
      </ul></dd></div>}
      <div><dt>{hasManualTraining(guide.steps) ? "Duration excluding training and practice" : "Predicted duration"}</dt><dd>{figures.minutes == null ? unknown : formatDuration(figures.minutes)}</dd></div>
      <div><dt>Predicted XP</dt><dd>{figures.xp == null ? unknown : number.format(figures.xp)}</dd></div>
      <div><dt>Quest turn-ins</dt><dd>{number.format(figures.turnIns)}</dd></div>
    </dl>
  </section>;
}

function ChangedStops({ changes, label }: { changes: StopChange[]; label: string }) {
  const [count, setCount] = useState(40);
  return <section className="comparison-stops" aria-label={label + " changed stops"}>
    <h4>{label} · {number.format(changes.length)}</h4>
    {changes.length ? <ol>{changes.slice(0, count).map(({ step, position, status }) =>
      <li key={position} value={position}>
        <strong>{step.title}</strong> <span className="comparison-stop-status">{status}</span>
        <span>{[step.zoneName, step.x != null && step.y != null && number.format(step.x) + ", " + number.format(step.y),
          step.deliveryCount && number.format(step.deliveryCount) + " hand-ins"].filter(Boolean).join(" · ")}</span>
        {step.detail && <span>{step.detail}</span>}
        {step.personalNote && <span className="comparison-personal-note">Personal note · {step.personalNote}</span>}
      </li>)}</ol> : <p>No changed stops</p>}
    {count < changes.length && <Button size="sm" onClick={() => setCount(count + 40)} aria-label={"Show more " + label.toLowerCase() + " stops"}>
      Show more
    </Button>}
  </section>;
}

export function SavedRouteComparison({ dataset, saved, candidate }: { dataset: Dataset; saved: Guide; candidate: Guide }) {
  const baseline = useMemo(() => routeFigures(saved), [saved]);
  const next = useMemo(() => routeFigures(candidate), [candidate]);
  const differences = useMemo(() => comparisonInputDifferences(saved, candidate), [saved, candidate]);
  const stops = useMemo(() => compareStops(saved.steps, candidate.steps), [saved.steps, candidate.steps]);
  const availableSources = baseline.reputations != null && next.reputations != null;
  return <div className="saved-comparison">
    {differences.length > 0 && <p className="comparison-notice">{differences.join(" ")}</p>}
    <div className="comparison-columns comparison-overview">
      <RouteOverview label="Baseline" dataset={dataset} guide={saved} figures={baseline} />
      <RouteOverview label="Candidate" dataset={dataset} guide={candidate} figures={next} />
    </div>
    {availableSources && <RouteReputationComparison dataset={dataset} saved={saved} candidate={candidate} title="Reputation sources" />}
    <h3>Changed stops</h3>
    {!stops.baseline.length && !stops.candidate.length ? <p>The recorded stops match in order and content.</p> :
      <div className="comparison-columns">
        <ChangedStops key={"baseline/" + saved.id + "/" + candidate.id} label="Baseline" changes={stops.baseline} />
        <ChangedStops key={"candidate/" + saved.id + "/" + candidate.id} label="Candidate" changes={stops.candidate} />
      </div>}
  </div>;
}
