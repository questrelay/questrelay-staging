import { useState } from "react";
import type { CharacterProfile } from "../core/types";
import { classInfo, raceClassAllowed, raceInfo } from "../core/data";
import { parseProfile } from "../core/addon";
import { emptyCharacter } from "../core/guide";
import { sameCharacter, useApp } from "../state";
import { Badge, Button, Field, Stepper, TextInput } from "./ui";
import { Download, RefreshCw, RotateCcw, UserRound } from "lucide-react";

export function CharacterEditor({
  character,
  onChange,
  targetLevel,
  onTargetChange,
  showTarget = true,
  compact = false,
}: {
  character: CharacterProfile;
  onChange: (character: CharacterProfile) => void;
  targetLevel: number;
  onTargetChange: (level: number) => void;
  showTarget?: boolean;
  compact?: boolean;
}) {
  const { dataset, syncProfile, setProfile, notify, characterLocation } = useApp();
  const [pasting, setPasting] = useState(false);
  const [paste, setPaste] = useState("");
  const [syncing, setSyncing] = useState(false);
  if (!dataset) return null;
  const cls = classInfo(dataset, character.class);
  const race = raceInfo(dataset, character.race);
  const classes = dataset.meta.classes.filter((c) => raceClassAllowed(dataset, character.race, c.id));

  const setName = (name: string) => {
    const next = { ...character, name };
    if (!sameCharacter(character, next)) next.source = "manual";
    onChange(next);
  };

  const setRace = (id: number) => {
    if (id === character.race) return;
    const allowed = dataset.meta.classes.filter((c) => raceClassAllowed(dataset, id, c.id));
    const nextClass = allowed.some((c) => c.id === character.class) ? character.class : allowed[0]?.id ?? character.class;
    onChange({ ...character, race: id, class: nextClass, zone: dataset.meta.startZones[String(id)] ?? character.zone, source: "manual" });
  };

  const importPaste = () => {
    try {
      const parsed = parseProfile(paste, dataset);
      setProfile(parsed);
      onChange({ ...parsed });
      setPasting(false);
      setPaste("");
      notify(`Imported ${parsed.name} · level ${parsed.level}.`, "success");
    } catch (error) {
      notify(`Could not read that profile: ${String(error)}`, "error");
    }
  };

  const importAddon = async () => {
    setSyncing(true);
    try {
      const parsed = await syncProfile();
      if (parsed) onChange({ ...parsed });
    } finally {
      setSyncing(false);
    }
  };

  const resetCharacter = () => {
    onChange({ ...emptyCharacter(character.race, character.class, 1), name: "" });
    notify("Character cleared. Use “From addon” to load your character again.", "info");
  };

  return (
    <div className={`character-editor${compact ? " compact" : ""}`}>
      <div className="character-editor-head">
        <span className="class-orb" style={{ ["--class-color" as string]: cls?.color ?? "#e0b85c" }}>
          <UserRound size={20} />
        </span>
        <div>
          <strong>
            {race?.name ?? "Choose a race"} {cls?.name ?? "and class"}
          </strong>
          <span className="muted small">{race?.faction ?? "Forever"} · level {character.level} to {targetLevel}</span>
        </div>
        <div className="character-editor-actions">
          <Button size="sm" variant="ghost" icon={<Download size={15} />} onClick={() => setPasting((v) => !v)}>
            Paste profile
          </Button>
          <Button size="sm" variant="secondary" icon={<RefreshCw size={15} />} onClick={importAddon} disabled={syncing}>
            {syncing ? "Syncing…" : "From addon"}
          </Button>
          <Button size="sm" variant="ghost" icon={<RotateCcw size={15} />} onClick={resetCharacter}>
            Reset
          </Button>
        </div>
      </div>

      {pasting && (
        <div className="inline-import">
          <p className="muted small">In game, type <code>/qr profile</code> and paste the text here. It includes your level, quests, position and professions.</p>
          <textarea className="text-area" rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="WAYPROFILE:{...}" />
          <div className="row end">
            <Button size="sm" variant="ghost" onClick={() => setPasting(false)}>Cancel</Button>
            <Button size="sm" variant="primary" onClick={importPaste} disabled={!paste.trim()}>Import profile</Button>
          </div>
        </div>
      )}

      <div className="form-grid">
        <Field label="Character name" htmlFor="character-name">
          <TextInput id="character-name" value={character.name} onChange={(e) => setName(e.target.value)} placeholder="My character" />
        </Field>
        <Field label="Race" htmlFor="character-race">
          <select id="character-race" className="select" value={character.race} onChange={(e) => setRace(Number(e.target.value))}>
            {dataset.meta.races.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Class" htmlFor="character-class">
          <select id="character-class" className="select" value={character.class} onChange={(e) => onChange({ ...character, class: Number(e.target.value) })}>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Start level">
          <Stepper value={character.level} min={1} max={Math.max(1, targetLevel - 1)} onChange={(level) => onChange({ ...character, level, xp: 0 })} />
        </Field>
        {showTarget && (
          <Field label="Target level">
            <Stepper value={targetLevel} min={Math.min(60, character.level + 1)} max={60} onChange={onTargetChange} />
          </Field>
        )}
      </div>

      <div className="profile-note">
        {character.source === "addon" && (
          <>
            <Badge tone="green">Synced from addon</Badge>
            <span className="muted small">
              {character.questsDone?.length ?? 0} completed quests · {character.questLog?.length ?? 0} in log · {character.professions?.length ?? 0} professions
            </span>
          </>
        )}
        <span className="muted small">Last known location: {characterLocation(character) ?? "Unknown"}</span>
        {character.hearth && <span className="muted small">Hearth: {character.hearth}</span>}
      </div>
    </div>
  );
}
