import { dungeonForArea, profileZoneName } from "./data";
import type { CharacterProfile, Dataset } from "./types";

interface CharacterLocation {
  zoneName: string;
  updatedAt?: string;
}

export type CharacterLocations = Record<string, CharacterLocation>;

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

function latestLocation(
  saved: CharacterLocation | undefined, character: CharacterProfile, dataset: Dataset,
): CharacterLocation | undefined {
  const zoneName = observedZone(character, dataset);
  if (!zoneName) return saved;
  const time = captureTime(character.updatedAt);
  if (saved && time <= captureTime(saved.updatedAt)) return saved;
  return Number.isFinite(time) ? { zoneName, updatedAt: character.updatedAt } : { zoneName };
}

export function recordCharacterLocation(
  locations: CharacterLocations, character: CharacterProfile, dataset: Dataset,
): CharacterLocations {
  const key = characterLocationKey(character?.name, character?.realm);
  if (!key) return locations;
  const saved = locations[key];
  const next = latestLocation(saved, character, dataset);
  if (!next || next === saved) return locations;
  return { ...locations, [key]: next };
}

export function lastCharacterLocation(
  locations: CharacterLocations, character: CharacterProfile, dataset: Dataset,
): string | undefined {
  const key = characterLocationKey(character?.name, character?.realm);
  return key ? latestLocation(locations[key], character, dataset)?.zoneName : undefined;
}
