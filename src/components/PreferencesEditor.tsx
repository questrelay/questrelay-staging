import { useEffect, useMemo, useState } from "react";
import type { CharacterProfile, PlanPreferences, Standing, Zone } from "../core/types";
import { hasClass, hasRace, factionAvailable } from "../core/data";
import { normalizeProfessions } from "../core/professions";
import { STANDINGS, filterExclusiveGoals, reputationPointsLabel, reputationStanding } from "../core/guide";
import { sameCharacter, useApp } from "../state";
import { Badge, Button, SearchInput, Tabs, Toggle } from "./ui";
import { Ban, Check, Compass, MapPin, RefreshCw, Sparkles, Star } from "lucide-react";

type PreferenceTab = "general" | "zones" | "dungeons" | "reputation";

export function PreferencesEditor({ value, onChange, character }: { value: PlanPreferences; onChange: (value: PlanPreferences) => void; character: CharacterProfile }) {
  const { dataset, profile, syncProfile, notify } = useApp();
  const [tab, setTab] = useState<PreferenceTab>("general");
  const [zoneQuery, setZoneQuery] = useState("");
  const [dungeonQuery, setDungeonQuery] = useState("");
  const [reputationQuery, setReputationQuery] = useState("");
  if (!dataset) return null;

  const zones = useMemo(() => {
    const q = zoneQuery.trim().toLowerCase();
    return dataset.zones
      .filter((z) => z.quests > 0)
      .filter((z) => !q || z.name.toLowerCase().includes(q))
      .sort((a, b) => a.levelMin - b.levelMin || a.name.localeCompare(b.name));
  }, [dataset, zoneQuery]);

  const availableDungeons = useMemo(() => {
    return dataset.dungeons
      .filter((d) => d.levelMin <= 60)
      .filter((d) =>
        d.quests.some((id) => {
          const quest = dataset.questById.get(id);
          return quest ? hasRace(quest, character.race) && hasClass(quest, character.class) : false;
        }),
      )
      .sort((a, b) => a.levelMin - b.levelMin || a.name.localeCompare(b.name));
  }, [character.class, character.race, dataset]);

  const dungeons = useMemo(() => {
    const q = dungeonQuery.trim().toLowerCase();
    return availableDungeons.filter((d) => !q || d.name.toLowerCase().includes(q));
  }, [availableDungeons, dungeonQuery]);

  const availableDungeonIds = useMemo(() => new Set(availableDungeons.map((d) => d.id)), [availableDungeons]);
  useEffect(() => {
    const next = value.dungeons.filter((id) => availableDungeonIds.has(id));
    const nextMandatory = (value.mandatoryDungeons ?? []).filter((id) => availableDungeonIds.has(id));
    if (next.length !== value.dungeons.length || nextMandatory.length !== (value.mandatoryDungeons ?? []).length) {
      onChange({ ...value, dungeons: next, mandatoryDungeons: nextMandatory });
    }
  }, [availableDungeonIds, onChange, value]);

  const zoneState = (zone: Zone): "preferred" | "excluded" | "neutral" =>
    value.preferredZones.includes(zone.id) ? "preferred" : value.excludedZones.includes(zone.id) ? "excluded" : "neutral";

  const cycleZone = (zone: Zone) => {
    const state = zoneState(zone);
    const preferred = value.preferredZones.filter((id) => id !== zone.id);
    const excluded = value.excludedZones.filter((id) => id !== zone.id);
    if (state === "neutral") preferred.push(zone.id);
    else if (state === "preferred") excluded.push(zone.id);
    onChange({ ...value, preferredZones: preferred, excludedZones: excluded });
  };

  const toggleDungeon = (id: number) => {
    const selected = value.dungeons.includes(id);
    const mandatory = (value.mandatoryDungeons ?? []).includes(id);
    if (!selected) {
      onChange({
        ...value,
        dungeons: [...value.dungeons, id],
        mandatoryDungeons: (value.mandatoryDungeons ?? []).filter((d) => d !== id),
      });
    } else if (!mandatory) {
      onChange({
        ...value,
        dungeons: value.dungeons,
        mandatoryDungeons: [...(value.mandatoryDungeons ?? []), id],
      });
    } else {
      onChange({
        ...value,
        dungeons: value.dungeons.filter((d) => d !== id),
        mandatoryDungeons: (value.mandatoryDungeons ?? []).filter((d) => d !== id),
      });
    }
  };

  const toggleProfession = (id: number) => {
    const professions = value.professions.includes(id)
      ? value.professions.filter((p) => p !== id)
      : [...value.professions, id];
    onChange({ ...value, professions });
  };

  // The character snapshot can be older than the live profile, so prefer its own
  // professions and fall back to the synced profile for the same character.
  const professionProgress = useMemo(() => {
    const source = character.professions?.length
      ? character.professions
      : (profile && sameCharacter(profile, character) ? profile.professions : undefined) ?? [];
    return new Map(normalizeProfessions(source, dataset.meta.professions).map(p => [p.id, p]));
  }, [character.name, character.professions, character.realm, dataset, profile]);

  const secondarySkills = new Set(["cooking", "fishing", "first aid"]);
  const primaryProfessions = dataset.meta.professions.filter((profession) => !secondarySkills.has(profession.name.toLowerCase()));
  const secondaryProfessions = dataset.meta.professions.filter((profession) => secondarySkills.has(profession.name.toLowerCase()));

  const professionCard = (profession: { id: number; name: string }) => {
    const selected = value.professions.includes(profession.id);
    const current = professionProgress.get(profession.id);
    const modifier = current?.bonus ? ` (${current.bonus > 0 ? "+" : ""}${current.bonus})` : "";
    const percent = current && current.max > 0 ? Math.max(0, Math.min(100, (current.skill / current.max) * 100)) : 0;
    return (
      <button
        key={profession.id}
        type="button"
        className={`profession-card${selected ? " selected" : ""}`}
        onClick={() => toggleProfession(profession.id)}
        aria-pressed={selected}
        title={current ? `${profession.name} · ${current.skill} / ${current.max}${modifier ? ` · ${Math.max(0, current.skill + current.bonus!)} with bonuses` : ""}` : profession.name}
      >
        <span className="profession-card-head">
          <span className="profession-card-name">{profession.name}</span>
          {current ? (
            <span className="profession-card-value">{current.skill} / {current.max}{modifier}</span>
          ) : professionProgress.size > 0 ? (
            <span className="profession-card-value unlearned">Not learned</span>
          ) : null}
        </span>
        {professionProgress.size > 0 && (
          <span className="profession-bar" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </span>
        )}
      </button>
    );
  };

  const factions = useMemo(() => {
    const q = reputationQuery.trim().toLowerCase();
    return dataset.factions
      .filter((faction) => factionAvailable(faction, character.race))
      .filter((faction) => !q || faction.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [character.race, dataset.factions, reputationQuery]);

  const availableFactionIds = useMemo(
    () => new Set(dataset.factions.filter((faction) => factionAvailable(faction, character.race)).map((faction) => faction.id)),
    [character.race, dataset.factions],
  );
  useEffect(() => {
    const next = filterExclusiveGoals(
      value.reputationGoals.filter((goal) => availableFactionIds.has(goal.factionId)),
      dataset.factionById,
    );
    if (next.length !== value.reputationGoals.length) onChange({ ...value, reputationGoals: next });
  }, [availableFactionIds, dataset.factionById, onChange, value]);

  // The character being planned carries the synced standings. Older guide snapshots do
  // not, so fall back to the live profile when it is the same character.
  const reputationById = useMemo(() => {
    const source = character.reputations?.length
      ? character.reputations
      : (profile && profile.name === character.name ? profile.reputations : undefined) ?? [];
    return new Map(source.map((reputation) => [reputation.id, reputation]));
  }, [character.name, character.reputations, profile]);

  const reputationGoal = (id: number) => value.reputationGoals.find((goal) => goal.factionId === id);

  const removeConflicts = (id: number) => {
    const faction = dataset.factionById.get(id);
    const conflicts = new Set(faction?.exclusiveWith ?? []);
    const removed = value.reputationGoals.filter((goal) => conflicts.has(goal.factionId));
    if (removed.length) {
      const names = removed
        .map((goal) => dataset.factionById.get(goal.factionId)?.name)
        .filter(Boolean)
        .join(", ");
      notify(`Removed ${names}: it conflicts with ${faction?.name ?? "this faction"}.`, "info");
    }
    return value.reputationGoals.filter((goal) => !conflicts.has(goal.factionId));
  };

  const toggleReputation = (id: number) => {
    if (reputationGoal(id)) {
      onChange({ ...value, reputationGoals: value.reputationGoals.filter((goal) => goal.factionId !== id) });
      return;
    }
    onChange({
      ...value,
      reputationGoals: [...removeConflicts(id), { factionId: id, target: "honored" as Standing }],
    });
  };

  const setReputationTarget = (id: number, target: Standing) => {
    const exists = value.reputationGoals.some((goal) => goal.factionId === id);
    onChange({
      ...value,
      reputationGoals: exists
        ? value.reputationGoals.map((goal) => (goal.factionId === id ? { ...goal, target } : goal))
        : [...removeConflicts(id), { factionId: id, target }],
    });
  };

  return (
    <div className="preferences-editor">
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "general", label: "Content", icon: <Sparkles size={15} /> },
          {
            value: "zones",
            label: "Zones",
            icon: <Compass size={15} />,
            count: value.preferredZones.length + value.excludedZones.length || undefined,
          },
          {
            value: "dungeons",
            label: "Dungeons",
            icon: <MapPin size={15} />,
            count: value.dungeons.length || undefined,
          },
          {
            value: "reputation",
            label: "Reputation",
            icon: <Star size={15} />,
            count: value.reputationGoals.length || undefined,
          },
        ]}
        label="Guide preferences"
        idPrefix="prefs"
      />

      {tab === "general" && (
        <div id="prefs-panel-general" role="tabpanel" aria-labelledby="prefs-tab-general" className="tab-panel preference-tab-panel">
          <div className="panel-inset">
            <Toggle
              checked={value.includeClassQuests}
              onChange={(includeClassQuests) => onChange({ ...value, includeClassQuests })}
              label="Include class quests"
              hint="Spells, forms, pets and other unlocks that matter while leveling."
            />
            <Toggle
              checked={value.allowGroupQuests === true}
              onChange={(allowGroupQuests) => onChange({ ...value, allowGroupQuests })}
              label="Group for outdoor quests"
              hint="With a group, fight outdoor elites at their level. Solo routes wait until you are three levels above them."
            />
          </div>

          <div className="preference-block">
            <div className="preference-block-head">
              <div>
                <h3>Professions</h3>
                <p className="muted small">
                  Their quests become optional steps when they are on your route.
                  {professionProgress.size === 0 && " Import or sync your character to show current skill levels."}
                </p>
              </div>
              {value.professions.length > 0 && <Badge tone="blue">{value.professions.length} selected</Badge>}
            </div>
            <div className="profession-groups">
              <div className="profession-group">
                <h4>Primary professions</h4>
                <div className="profession-grid">{primaryProfessions.map(professionCard)}</div>
              </div>
              <div className="profession-group">
                <h4>Secondary skills</h4>
                <div className="profession-grid">{secondaryProfessions.map(professionCard)}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "zones" && (
        <div id="prefs-panel-zones" role="tabpanel" aria-labelledby="prefs-tab-zones" className="tab-panel preference-tab-panel">
          <div className="preference-tab-head">
            <div className="zone-legend">
              <span><i className="legend-dot neutral" /> Neutral</span>
              <span><i className="legend-dot preferred" /> Preferred</span>
              <span><i className="legend-dot excluded" /> Excluded</span>
            </div>
            <SearchInput value={zoneQuery} onChange={setZoneQuery} placeholder="Find a zone…" />
            {(value.preferredZones.length > 0 || value.excludedZones.length > 0) && (
              <Button size="sm" variant="ghost" onClick={() => onChange({ ...value, preferredZones: [], excludedZones: [] })}>Clear</Button>
            )}
          </div>
          <div className="zone-grid preference-scroll">
            {zones.map((zone) => {
              const state = zoneState(zone);
              return (
                <button
                  key={zone.id}
                  type="button"
                  className={`zone-choice ${state}`}
                  onClick={() => cycleZone(zone)}
                  title={`${zone.name} · level ${zone.levelMin}-${zone.levelMax} · ${zone.quests} quests`}
                >
                  <span className="zone-choice-name">{zone.name}</span>
                  <span className="zone-choice-meta">{zone.levelMin}–{zone.levelMax}</span>
                  {state === "preferred" && <Star size={13} className="zone-state-icon" />}
                  {state === "excluded" && <Ban size={13} className="zone-state-icon" />}
                </button>
              );
            })}
          </div>
          {zones.length === 0 && <p className="muted small">No zone matches that search.</p>}
        </div>
      )}

      {tab === "dungeons" && (
        <div id="prefs-panel-dungeons" role="tabpanel" aria-labelledby="prefs-tab-dungeons" className="tab-panel preference-tab-panel">
          <div className="preference-tab-head">
            <SearchInput value={dungeonQuery} onChange={setDungeonQuery} placeholder="Find a dungeon..." />
            <Button size="sm" variant="ghost" onClick={() => onChange({ ...value, dungeons: availableDungeons.map((d) => d.id), mandatoryDungeons: [] })}>All</Button>
            <Button size="sm" variant="ghost" onClick={() => onChange({ ...value, dungeons: [], mandatoryDungeons: [] })}>Clear</Button>
          </div>
          <div className="dungeon-grid preference-scroll">
            {dungeons.map((dungeon) => {
              const selected = value.dungeons.includes(dungeon.id);
              const mandatory = (value.mandatoryDungeons ?? []).includes(dungeon.id);
              return (
                <button
                  key={dungeon.id}
                  type="button"
                  className={`dungeon-choice${selected ? " selected" : ""}${mandatory ? " mandatory" : ""}`}
                  onClick={() => toggleDungeon(dungeon.id)}
                  title={mandatory ? `${dungeon.name} — required` : selected ? `${dungeon.name} — likely` : dungeon.name}
                >
                  <span>{dungeon.name}</span>
                  <small>Level {dungeon.levelMin}-{dungeon.levelMax} - {dungeon.quests.length} quests{mandatory ? " · Required" : selected ? " · Likely" : ""}</small>
                  {mandatory ? <Star size={14} /> : selected ? <Check size={14} /> : null}
                </button>
              );
            })}
          </div>
          <p className="muted small">Click once for likely, again for required. Only dungeons with quests for your character are listed.</p>
        </div>
      )}

      {tab === "reputation" && (
        <div id="prefs-panel-reputation" role="tabpanel" aria-labelledby="prefs-tab-reputation" className="tab-panel preference-tab-panel">
          <div className="preference-tab-head">
            <SearchInput value={reputationQuery} onChange={setReputationQuery} placeholder="Find a faction..." />
            <Button size="sm" variant="ghost" onClick={() => onChange({ ...value, reputationGoals: [] })}>Clear</Button>
          </div>
          {reputationById.size === 0 && (
            <div className="reputation-sync-hint">
              <span className="muted small">Reload the game once (<code>/reload</code>) so the addon writes your reputation, then sync.</span>
              <Button size="sm" variant="ghost" onClick={() => syncProfile()} icon={<RefreshCw size={13} />}>Sync now</Button>
            </div>
          )}
          <div className="reputation-grid preference-scroll">
            {factions.map((faction) => {
              const goal = reputationGoal(faction.id);
              const current = reputationById.get(faction.id);
              const currentStanding = current ? reputationStanding(current.standing) : null;
              const conflictId = (faction.exclusiveWith ?? []).find((id) =>
                value.reputationGoals.some((item) => item.factionId === id),
              );
              const conflictName = conflictId != null ? dataset.factionById.get(conflictId)?.name : undefined;
              const blocked = !goal && Boolean(conflictName);
              return (
                <div key={faction.id} className={`reputation-choice${goal ? " selected" : ""}${blocked ? " blocked" : ""}`}>
                  <button
                    type="button"
                    className="reputation-name"
                    onClick={() => toggleReputation(faction.id)}
                    disabled={blocked}
                    title={
                      blocked
                        ? `${faction.name} conflicts with ${conflictName}`
                        : current && currentStanding
                          ? `${faction.name} · current ${currentStanding.label} (${reputationPointsLabel(current)})`
                          : faction.name
                    }
                  >
                    <span className={`reputation-check${goal ? " checked" : ""}`}>{goal && <Check size={12} />}</span>
                    <span className="reputation-name-text">
                      <span className="reputation-name-label">{faction.name}</span>
                      {blocked ? (
                        <small className="reputation-conflict">Conflicts with {conflictName}</small>
                      ) : current && currentStanding ? (
                        <small className="reputation-current" style={{ color: currentStanding.color }}>Current: {currentStanding.label}</small>
                      ) : (
                        <small className="reputation-current muted">No data</small>
                      )}
                    </span>
                  </button>
                  <select
                    className="select compact"
                    value={goal?.target ?? "honored"}
                    onChange={(e) => setReputationTarget(faction.id, e.target.value as Standing)}
                    disabled={blocked}
                    aria-label={`${faction.name} target`}
                  >
                    {STANDINGS.map((standing) => (
                      <option key={standing.key} value={standing.key}>{standing.label}</option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
          {factions.length === 0 && <p className="muted small">No faction matches that search.</p>}
          <p className="muted small">Opposing factions and specialisations can't be combined.</p>
        </div>
      )}

      <div className="preference-footer">
        <Button variant="ghost" size="sm" onClick={() => onChange({ ...value, preferredZones: [], excludedZones: [], dungeons: [], mandatoryDungeons: [], reputationGoals: [], professions: [] })}>
          Reset choices
        </Button>
        <span className="muted small">You can change these at any time and generate a new version.</span>
      </div>
    </div>
  );
}
