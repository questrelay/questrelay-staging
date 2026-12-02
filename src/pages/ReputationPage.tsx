import { useMemo, useState } from "react";
import { guideForProfile, useApp } from "../state";
import {
  reputationPointsLabel,
  reputationProgress,
  reputationStanding,
  standingIndex,
  standingLabel,
} from "../core/guide";
import { Badge, Button, Card, EmptyState, PageHeader, ProgressBar, SearchInput, Stat, Tabs } from "../components/ui";
import type { ReputationState } from "../core/types";
import { RefreshCw, Star, Swords, Target, TrendingUp } from "lucide-react";

const STANDING_ORDER = [8, 7, 6, 5, 4, 3, 2, 1];

export function ReputationPage() {
  const { dataset, profile, guides, activeId, syncProfile, navigate } = useApp();
  const [query, setQuery] = useState("");
  const [onlyGoals, setOnlyGoals] = useState(false);
  const [section, setSection] = useState<"standings" | "goals">("standings");

  const reputations = profile?.reputations ?? [];
  const guide = useMemo(() => profile && guideForProfile(guides, profile, activeId), [guides, profile, activeId]);
  const goals = guide?.preferences.reputationGoals ?? [];
  const filterGoals = onlyGoals && goals.length > 0;
  const goalById = useMemo(() => new Map(goals.map((goal) => [goal.factionId, goal])), [goals]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reputations
      .filter((reputation) => !q || reputation.name.toLowerCase().includes(q))
      .filter((reputation) => !filterGoals || goalById.has(reputation.id))
      .sort((a, b) => b.standing - a.standing || a.name.localeCompare(b.name));
  }, [goalById, filterGoals, query, reputations]);

  const grouped = useMemo(() => {
    const map = new Map<number, ReputationState[]>();
    for (const reputation of filtered) {
      const list = map.get(reputation.standing) ?? [];
      list.push(reputation);
      map.set(reputation.standing, list);
    }
    return STANDING_ORDER.filter((index) => map.has(index)).map((index) => ({ index, reputations: map.get(index)! }));
  }, [filtered]);

  if (!dataset) return null;

  if (!profile) {
    return (
      <div className="page reputation-page">
        <PageHeader title="Reputation" />
        <Card>
          <EmptyState
            icon={<Star size={28} />}
            title="No character synced yet"
            action={<Button variant="primary" onClick={() => navigate("addon")}>Open the Addon page</Button>}
          >
            Install the addon, log in once, then sync your profile. The app reads your reputation pane from the game.
          </EmptyState>
        </Card>
      </div>
    );
  }

  const exalted = reputations.filter((reputation) => reputation.standing >= 8).length;
  const revered = reputations.filter((reputation) => reputation.standing >= 7).length;
  const atWar = reputations.filter((reputation) => reputation.atWar).length;
  const goalRows = goals.map((goal) => ({
    goal,
    reputation: reputations.find((reputation) => reputation.id === goal.factionId),
  }));
  const goalsReached = goalRows.filter(({ goal, reputation }) => reputation && reputation.standing >= standingIndex(goal.target)).length;

  return (
    <div className="page reputation-page">
      <PageHeader
        title="Reputation"
        subtitle={[profile.name, profile.realm, `Level ${profile.level}`].filter(Boolean).join(" · ")}
        actions={<Button variant="secondary" onClick={() => syncProfile()} icon={<RefreshCw size={16} />}>Sync now</Button>}
      />

      {reputations.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Star size={28} />}
            title="No reputation data yet"
            action={<Button variant="primary" onClick={() => navigate("addon")}>Open the Addon page</Button>}
          >
            Update the addon, then type <code>/reload</code> in game and sync again. Older profiles do not include reputation.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="summary-grid reputation-summary">
            <Stat label="Factions tracked" value={reputations.length} />
            <Stat label="Exalted" value={exalted} tone="gold" />
            <Stat label="Revered or better" value={revered} tone="purple" />
            <Stat label="At war" value={atWar} tone="red" />
            <Stat label="Guide goals" value={goals.length} hint={guide ? undefined : "No matching guide"} tone="green" />
          </div>
          {goalRows.length > 0 && <Tabs value={section} onChange={setSection} idPrefix="reputation" label="Reputation sections"
            options={[{ value: "standings", label: "Faction standings" }, { value: "goals", label: "Guide goals" }]} />}
          {goalRows.length > 0 && (
            <div id="reputation-panel-goals" role="tabpanel" aria-labelledby="reputation-tab-goals" hidden={section !== "goals"}
              className="management-panel goals-panel">
            <Card className="reputation-card">
              <div className="card-head">
                <div><span className="eyebrow">Saved guide</span><h2>{guide?.name}</h2></div>
                <Badge tone="green">{goalsReached} / {goalRows.length} reached</Badge>
              </div>
              <div className="reputation-results" tabIndex={0} role="region" aria-label="Reputation goals">
                {goalRows.map(({ goal, reputation }) => {
                  const faction = dataset.factionById.get(goal.factionId);
                  const reached = reputation ? reputation.standing >= standingIndex(goal.target) : false;
                  return (
                    <div key={goal.factionId} className="reputation-result">
                      <div className="reputation-result-head">
                        <div>
                          <strong>{faction?.name ?? reputation?.name ?? `Faction ${goal.factionId}`}</strong>
                          <span className="muted small">
                            {reputation ? `Current ${reputationStanding(reputation.standing).label}` : "Not synced"} · target {standingLabel(goal.target)}
                          </span>
                        </div>
                        <Badge tone={reached ? "green" : "red"}>{reached ? "Reached" : "Not reached"}</Badge>
                      </div>
                      {reputation && (
                        <ProgressBar
                          value={reputationProgress(reputation)}
                          label={reputationPointsLabel(reputation)}
                          tone={reached ? "green" : "gold"}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
            </div>
          )}
          <div id="reputation-panel-standings" role={goalRows.length ? "tabpanel" : "region"}
            aria-labelledby={goalRows.length ? "reputation-tab-standings" : undefined} aria-label={goalRows.length ? undefined : "Faction standings"}
            hidden={goalRows.length > 0 && section !== "standings"} className="management-panel standings-panel">
          <div className="library-toolbar">
            <SearchInput value={query} onChange={setQuery} placeholder="Find a faction…" />
            <div className="reputation-filters">
              <Button size="sm" variant={filterGoals ? "primary" : "ghost"} aria-pressed={filterGoals} onClick={() => setOnlyGoals(!onlyGoals)} icon={<Target size={14} />} disabled={goals.length === 0}>
                Only goals
              </Button>
              <span className="muted small">{filtered.length} of {reputations.length} factions</span>
            </div>
          </div>

          {grouped.length === 0 ? (
            <Card>
              <EmptyState icon={<Star size={26} />} title="No faction matches that search">
                Try a different name or turn off the goal filter.
              </EmptyState>
            </Card>
          ) : (
            <div className="reputation-list" tabIndex={0} role="region" aria-label="Faction results">
              {grouped.map(({ index, reputations: rows }) => {
                const standing = reputationStanding(index);
                return (
                  <section key={index} className="reputation-group">
                    <div className="reputation-group-head">
                      <span className="reputation-standing-dot" style={{ background: standing.color }} />
                      <h2>{standing.label}</h2>
                      <span className="muted small">{rows.length}</span>
                    </div>
                    <div className="reputation-rows">
                      {rows.map((reputation) => {
                        const goal = goalById.get(reputation.id);
                        const reached = goal ? reputation.standing >= standingIndex(goal.target) : false;
                        return (
                          <div key={reputation.id} className={`reputation-row${goal ? " goal" : ""}`}>
                            <div className="reputation-row-main">
                              <div className="reputation-row-name">
                                <strong>{reputation.name}</strong>
                                <span className="muted small">
                                  {reputationPointsLabel(reputation)}
                                  {goal ? ` · goal ${standingLabel(goal.target)}` : ""}
                                </span>
                              </div>
                              <div className="reputation-row-badges">
                                {reputation.atWar && <Badge tone="red"><Swords size={11} /> At war</Badge>}
                                {goal && <Badge tone={reached ? "green" : "gold"}>{reached ? "Goal reached" : "Goal"}</Badge>}
                              </div>
                            </div>
                            <ProgressBar
                              value={reputationProgress(reputation)}
                              tone={reputation.standing >= 8 ? "green" : reputation.standing >= 5 ? "gold" : "blue"}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          <div className="library-note">
            <TrendingUp size={15} />
            <span>Sync after logging out or typing <code>/reload</code> to update your standings.</span>
          </div>
          </div>
        </>
      )}
    </div>
  );
}
