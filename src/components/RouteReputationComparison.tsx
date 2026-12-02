import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { auctionStandingOutlook } from "../core/auctionStandings";
import { compareStandings, comparisonStandings } from "../core/guideComparison";
import { standingLabel } from "../core/guide";
import type { Dataset, Guide, ReputationResult } from "../core/types";

const signed = new Intl.NumberFormat(undefined, { signDisplay: "exceptZero", maximumFractionDigits: 2 });
const points = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const sourceKinds: Record<string, string> = { quest: "Quest", kill: "Required kills", delivery: "Delivery", farm: "Farm" };

function standing(goal?: ReputationResult) {
  return goal ? `${points.format(goal.earned)} · ${standingLabel(goal.standing)}` : "No goal selected";
}

export function RouteReputationComparison({ dataset, saved, candidate }: { dataset: Dataset; saved: Guide; candidate: Guide }) {
  const outlook = useMemo(() => auctionStandingOutlook(candidate), [candidate]);
  const original = useMemo(() => comparisonStandings(dataset, saved), [dataset, saved]);
  const rows = useMemo(() => compareStandings(original, comparisonStandings(dataset, candidate)), [dataset, original, candidate]);
  if (!rows.length) return null;
  return (
    <section className="route-comparison" aria-label="Reputation changes from saved guide">
      <h3>Compared with your saved guide</h3>
      {rows.map(({ factionId, name, saved: old, next, delta, changes }) => (
        <details key={factionId}>
          <summary>
            <ChevronRight aria-hidden="true" size={14} />
            <strong>{name}</strong>
            <span className={delta && delta < 0 ? "rep-loss" : delta && delta > 0 ? "rep-gain" : ""}>
              {delta === null ? next ? "New goal" : "Goal removed" : delta === 0 ? "Same finish" : `${signed.format(delta)} rep`}
            </span>
          </summary>
          <div className="route-comparison-detail">
            <dl>
              <div><dt>Saved finish</dt><dd>{standing(old)}</dd></div>
              <div><dt>New finish</dt><dd>{standing(next)}</dd></div>
              {old && next && old.target !== next.target && <div><dt>Previous goal</dt><dd>{standingLabel(old.target)}</dd></div>}
              {next && <div><dt>{standingLabel(next.target)} goal</dt><dd>{next.reached ? outlook.statuses.get(next.factionId) : `${points.format(next.targetPoints - next.earned)} rep short`}</dd></div>}
            </dl>
            {changes.length > 0 && <ul>
              {changes.map(change => {
                const kind = sourceKinds[change.key.split("/")[0]];
                return <li key={change.key}>
                  <div>{kind && <small>{kind} · </small>}{change.name}{change.estimated && <small> (estimated)</small>}</div>
                  <span>{signed.format(change.delta)}</span>
                </li>;
              })}
            </ul>}
            {changes.some(c => c.estimated || c.key === "unrecorded") &&
              <p>Older guides omit some payouts. Estimated amounts use the saved steps and current reward data.</p>}
          </div>
        </details>
      ))}
    </section>
  );
}
