import { dungeonForArea, profileZoneName } from "./data";
import type { CharacterProfile, Dataset } from "./types";

export interface CharacterLocation {
  zoneName: string;
  updatedAt?: string;
  race?: number;
  class?: number;
  playerGuid?: string;
}

export type CharacterLocations = Record<string, CharacterLocation | CharacterLocation[]>;

export function characterLocationKey(name: string, realm?: string): string | undefined {
  if (typeof name !== "string" || !name.trim() || (realm != null && typeof realm !== "string")) return undefined;
  return JSON.stringify([name.trim().toLowerCase(), (realm ?? "").trim().toLowerCase()]);
}

export function sameCharacterIdentity(a: CharacterProfile, b: CharacterProfile): boolean {
  const key = characterLocationKey(a?.name, a?.realm);
  return key !== undefined && key === characterLocationKey(b?.name, b?.realm) && compatibleCharacters(a, b);
}

export function compatibleCharacters(a: CharacterProfile, b: CharacterProfile): boolean {
  return a.source !== "addon" || b.source !== "addon" || (a.race === b.race && a.class === b.class &&
    (!a.playerGuid || !b.playerGuid || a.playerGuid === b.playerGuid));
}

function observedZone(character: CharacterProfile, dataset: Dataset): string | undefined {
  if (character.source !== "addon") return undefined;
  const name = profileZoneName(dataset, character)?.trim();
  if (character.onTaxi === true) return name && name.toLowerCase() !== "unknown" ? `In flight over ${name}` : "In flight";
  if (name && name.toLowerCase() !== "unknown") return name;
  if (character.zone == null) return undefined;
  return dataset.zoneById.get(character.zone)?.name ?? dungeonForArea(dataset, character.zone)?.name;
}

function captureTime(value?: string): number {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : -Infinity;
}

function locationHistory(locations: CharacterLocations, key: string): CharacterLocation[] {
  const saved = locations[key];
  return Array.isArray(saved) ? saved : saved ? [saved] : [];
}

export function recordCharacterLocation(
  locations: CharacterLocations, character: CharacterProfile, dataset: Dataset,
): CharacterLocations {
  const key = characterLocationKey(character?.name, character?.realm);
  if (!key) return locations;
  const zoneName = observedZone(character, dataset);
  if (!zoneName) return locations;
  const history = locationHistory(locations, key);
  const saved = history.find(entry => entry.race === character.race && entry.class === character.class &&
    entry.playerGuid === character.playerGuid);
  if (saved && captureTime(character.updatedAt) <= captureTime(saved.updatedAt)) return locations;
  const next = { zoneName, updatedAt: character.updatedAt, race: character.race, class: character.class, playerGuid: character.playerGuid };
  const others = history.filter(entry => entry !== saved);
  return { ...locations, [key]: others.length ? [...others, next] : next };
}

export function lastCharacterLocation(
  locations: CharacterLocations, character: CharacterProfile, dataset: Dataset,
): string | undefined {
  const key = characterLocationKey(character?.name, character?.realm);
  if (!key) return;
  const history = locationHistory(locations, key);
  const matchesClass = (entry: CharacterLocation) => entry.race === character.race && entry.class === character.class;
  const sameClass = history.filter(matchesClass);
  const guids = new Set(sameClass.map(entry => entry.playerGuid).filter(Boolean));
  if (character.playerGuid) guids.add(character.playerGuid);
  let candidates = guids.size > 1
    ? sameClass.filter(entry => character.playerGuid && entry.playerGuid === character.playerGuid)
    : sameClass;
  // Legacy backups only recorded name and realm. Use them while the known identities agree.
  if (guids.size <= 1 && history.every(entry => entry.race == null || matchesClass(entry))) {
    candidates = [...candidates, ...history.filter(entry => entry.race == null)];
  }
  let best: CharacterLocation | undefined;
  for (const entry of candidates) {
    if (!best || captureTime(entry.updatedAt) > captureTime(best.updatedAt)) best = entry;
  }
  const zoneName = observedZone(character, dataset);
  return zoneName && (!best || captureTime(character.updatedAt) > captureTime(best.updatedAt)) ? zoneName : best?.zoneName;
}
