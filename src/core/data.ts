import type {
  CharacterProfile,
  Dataset,
  DatasetMeta,
  Dungeon,
  EntityRef,
  FactionInfo,
  FlightLink,
  FlightPoint,
  FlightTransport,
  Inn,
  GuideStep,
  Location,
  Quest,
  QuestObjective,
  Zone,
} from "./types";
import { applyCommonQuestOverrides } from "./foreverData";

const DATA_ROOT = `${import.meta.env.BASE_URL}data/forever`;

let dataRootOverride: string | null = null;

/**
 * The data path is relative to the page. A worker script lives under /assets, so a
 * relative fetch there would look in /assets/data; give the worker the absolute root.
 */
export function setDataRoot(root: string): void {
  dataRootOverride = root;
}

function dataRoot(): string {
  return dataRootOverride ?? DATA_ROOT;
}

function flightZones(points: FlightPoint[]): Map<number, FlightPoint[]> {
  const byZone = new Map<number, FlightPoint[]>();
  for (const point of points) {
    const list = byZone.get(point.zone) ?? [];
    list.push(point);
    byZone.set(point.zone, list);
  }
  return byZone;
}

function flightEdges(links: FlightLink[]): Map<number, { to: number; cost: number }[]> {
  const edges = new Map<number, { to: number; cost: number }[]>();
  for (const [from, to, cost] of links) {
    const list = edges.get(from) ?? [];
    list.push({ to, cost });
    edges.set(from, list);
  }
  return edges;
}

function transportsByFrom(transports: FlightTransport[]): Map<number, FlightTransport[]> {
  const byFrom = new Map<number, FlightTransport[]>();
  for (const transport of transports) {
    const list = byFrom.get(transport.from) ?? [];
    list.push(transport);
    byFrom.set(transport.from, list);
  }
  return byFrom;
}

function innZones(inns: Inn[]): Map<number, Inn[]> {
  const byZone = new Map<number, Inn[]>();
  for (const inn of inns) {
    const list = byZone.get(inn.zone) ?? [];
    list.push(inn);
    byZone.set(inn.zone, list);
  }
  return byZone;
}

let cached: Promise<Dataset> | null = null;

interface LoadProgress {
  loaded: number;
  total: number;
  file: string;
}

async function fetchJson<T>(name: string, onBytes?: (p: LoadProgress) => void): Promise<T> {
  const res = await fetch(`${dataRoot()}/${name}`);
  if (!res.ok) throw new Error(`Could not load ${name} (${res.status})`);
  const total = Number(res.headers.get("content-length") ?? 0);
  if (!res.body || !total) {
    const text = await res.text();
    onBytes?.({ loaded: total || text.length, total: total || text.length, file: name });
    return JSON.parse(text) as T;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.length;
      onBytes?.({ loaded, total, file: name });
    }
  }
  const all = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }
  const text = new TextDecoder().decode(all);
  return JSON.parse(text) as T;
}

export async function loadDataset(onProgress?: (fraction: number, file: string) => void): Promise<Dataset> {
  if (cached) return cached;
  cached = (async () => {
    // The quest file dominates the payload; the small files load alongside it.
    const questsPromise = fetchJson<Quest[]>("quests.json", (p) => {
      if (p.total) onProgress?.(Math.min(0.98, p.loaded / p.total), p.file);
    });
    const [meta, zones, quests, dungeons, factions, repeatables, mobReputation, npcs, objects, items, maps, flight, inns] = await Promise.all([
      fetchJson<DatasetMeta>("meta.json"),
      fetchJson<Zone[]>("zones.json"),
      questsPromise,
      fetchJson<Dungeon[]>("dungeons.json"),
      fetchJson<import("./types").FactionInfo[]>("factions.json"),
      fetchJson<import("./types").RepeatableQuest[]>("repeatables.json"),
      fetchJson<import("./types").MobReputation[]>("mobReputation.json"),
      fetchJson<Record<string, import("./types").NpcRecord>>("npcs.json"),
      fetchJson<Record<string, import("./types").ObjectRecord>>("objects.json"),
      fetchJson<Record<string, import("./types").ItemRecord>>("items.json"),
      fetchJson<import("./types").MapInfo[]>("maps.json"),
      fetchJson<import("./types").FlightData>("flight.json"),
      fetchJson<import("./types").Inn[]>("inns.json"),
    ]);
    onProgress?.(1, "done");
    const dataset: Dataset = {
      meta,
      zones,
      quests,
      dungeons,
      factions,
      repeatables,
      mobReputation,
      npcs,
      objects,
      items,
      maps,
      flightPoints: flight.points,
      flightLinks: flight.links,
      zoneById: new Map(zones.map((z) => [z.id, z])),
      questById: new Map(quests.map((q) => [q.id, q])),
      dungeonById: new Map(dungeons.map((d) => [d.id, d])),
      factionById: new Map(factions.map((f) => [f.id, f])),
      flightById: new Map(flight.points.map((p) => [p.id, p])),
      flightByZone: flightZones(flight.points),
      flightEdges: flightEdges(flight.links),
      flightTransports: transportsByFrom(flight.transports),
      inns,
      innByZone: innZones(inns),
      children: new Map(),
    };
    for (const quest of quests) {
      for (const prereq of [...quest.preAll, ...quest.preAny, ...quest.inGroup]) {
        const list = dataset.children.get(prereq) ?? [];
        list.push(quest.id);
        dataset.children.set(prereq, list);
      }
    }
    return applyCommonQuestOverrides(dataset);
  })();
  try {
    return await cached;
  } catch (error) {
    cached = null;
    throw error;
  }
}

export function clearDatasetCache(): void {
  cached = null;
}

export function zoneOf(dataset: Dataset, id: number | null | undefined): Zone | undefined {
  return id == null ? undefined : dataset.zoneById.get(id);
}

export function zoneName(dataset: Dataset, id: number | null | undefined): string {
  if (id == null || id === 0) return "Azeroth";
  return dataset.zoneById.get(id)?.name ?? "Unknown zone";
}

export function classInfo(dataset: Dataset, classId: number) {
  return dataset.meta.classes.find((c) => c.id === classId);
}

export function raceInfo(dataset: Dataset, raceId: number) {
  return dataset.meta.races.find((r) => r.id === raceId);
}

export function professionName(dataset: Dataset, id: number): string {
  return dataset.meta.professions.find((p) => p.id === id)?.name ?? `Profession ${id}`;
}

export function raceClassAllowed(dataset: Dataset, raceId: number, classId: number): boolean {
  return raceInfo(dataset, raceId)?.classes.includes(classId) ?? false;
}

/** The starting city/zone for a race, as a useful default. */
export function startZoneFor(dataset: Dataset, raceId: number): number | undefined {
  return dataset.meta.startZones[String(raceId)];
}

/** Profile zone IDs and dungeon areas refer to the same area catalog. */
export function dungeonForArea(dataset: Dataset, area: number): Dungeon | undefined {
  return dataset.dungeonById.get(area) ?? dataset.dungeons.find(dungeon => dungeon.areas.includes(area));
}

export function questStartLocation(quest: Quest, near?: { zone?: number | null; x?: number | null; y?: number | null } | null): Location | null {
  return bestLocation(quest.start, near);
}

export function questEndLocation(quest: Quest, near?: { zone?: number | null; x?: number | null; y?: number | null } | null): Location | null {
  return bestLocation(quest.end, near);
}

export function bestLocation(
  ref: EntityRef | null | undefined,
  near?: { zone?: number | null; x?: number | null; y?: number | null } | null,
): Location | null {
  if (!ref) return null;
  const locations = ref.locations ?? [];
  if (!locations.length) {
    if (ref.zone != null && ref.x != null && ref.y != null) {
      return { zone: ref.zone, x: ref.x, y: ref.y };
    }
    return null;
  }
  if (near?.zone != null) {
    const same = locations.filter((l) => l.zone === near.zone);
    if (same.length) return nearest(same, near);
  }
  return locations[0];
}

export function bestObjectiveLocation(
  objective: QuestObjective,
  near?: { zone?: number | null; x?: number | null; y?: number | null } | null,
): Location | null {
  const locations = objective.locations ?? [];
  if (!locations.length) return null;
  if (near?.zone != null) {
    const same = locations.filter((l) => l.zone === near.zone);
    if (same.length) return nearest(same, near);
  }
  return locations[0];
}

export function nearest(locations: Location[], point: { x?: number | null; y?: number | null }): Location {
  if (point.x == null || point.y == null) return locations[0];
  let best = locations[0];
  let bestDistance = Infinity;
  for (const loc of locations) {
    const d = (loc.x - point.x) ** 2 + (loc.y - point.y) ** 2;
    if (d < bestDistance) {
      best = loc;
      bestDistance = d;
    }
  }
  return best;
}

/** Distance in yards between two zone-relative points. Falls back to a rough scale. */
export function zoneDistance(dataset: Dataset, zoneId: number, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const zone = dataset.zoneById.get(zoneId);
  // Map x runs east/west (world Y); map y runs north/south (world X).
  const width = zone?.map ? Math.abs(zone.map.bounds.maxY - zone.map.bounds.minY) : 3000;
  const height = zone?.map ? Math.abs(zone.map.bounds.maxX - zone.map.bounds.minX) : 3000;
  const dx = ((a.x - b.x) / 100) * width;
  const dy = ((a.y - b.y) / 100) * height;
  return Math.sqrt(dx * dx + dy * dy);
}

export interface TravelEstimate {
  minutes: number;
  sameZone: boolean;
  zoneChanged: boolean;
}

/** A deliberately simple travel model: enough to compare quests, not a pathfinder. */
export function travelEstimate(
  dataset: Dataset,
  from: { zone?: number | null; x?: number | null; y?: number | null } | null,
  to: { zone?: number | null; x?: number | null; y?: number | null } | null,
): TravelEstimate {
  if (!to?.zone) return { minutes: 5, sameZone: false, zoneChanged: false };
  if (!from?.zone) return { minutes: 6, sameZone: false, zoneChanged: true };
  if (from.zone === to.zone && from.x != null && from.y != null && to.x != null && to.y != null) {
    const yards = zoneDistance(dataset, to.zone, { x: from.x, y: from.y }, { x: to.x, y: to.y });
    return { minutes: Math.max(0.3, yards / 7 / 60 + 0.3), sameZone: true, zoneChanged: false };
  }
  const a = dataset.zoneById.get(from.zone);
  const b = dataset.zoneById.get(to.zone);
  if (!a || !b) return { minutes: 8, sameZone: false, zoneChanged: true };
  const sameContinent = a.continent === b.continent;
  const distance = Math.hypot(a.centerX - b.centerX, a.centerY - b.centerY);
  const minutes = (sameContinent ? 8 : 22) + distance * 0.18 + 2;
  return { minutes, sameZone: false, zoneChanged: true };
}

/** Position of a step, for maps and travel estimates. */
export function stepPoint(step: GuideStep) {
  return { zone: step.zone, x: step.x, y: step.y };
}

export function characterPoint(character: CharacterProfile) {
  return { zone: character.zone, x: character.x, y: character.y };
}

export function clampLevel(level: number): number {
  return Math.max(1, Math.min(60, Math.round(level)));
}

export function xpForLevel(meta: DatasetMeta, level: number): number {
  return meta.xpTable[clampLevel(level)] ?? 0;
}

/** Classic quest-XP colour penalty, as a fraction of the listed reward. */
export function questXpFactor(characterLevel: number, questLevel: number): number {
  const diff = characterLevel - questLevel;
  if (diff <= 4) return 1;
  if (diff === 5) return 0.8;
  if (diff === 6) return 0.6;
  if (diff === 7) return 0.4;
  if (diff === 8) return 0.2;
  if (diff === 9) return 0.1;
  return 0.05;
}

export function mobXp(characterLevel: number, mobLevel: number): number {
  const base = 5 * Math.max(1, characterLevel) + 45;
  const diff = mobLevel - characterLevel;
  if (diff <= -6) return 0;
  if (diff <= -3) return Math.round(base * 0.5);
  if (diff === -2) return Math.round(base * 0.8);
  if (diff <= 2) return base;
  if (diff <= 4) return Math.round(base * 1.2);
  return Math.round(base * 1.5);
}

export function isQuestInDungeon(dataset: Dataset, quest: Quest): Dungeon | undefined {
  for (const dungeon of dataset.dungeons) {
    if (dungeon.areas.includes(quest.area ?? -1)) return dungeon;
  }
  return undefined;
}

export function dungeonQuests(dataset: Dataset, dungeon: Dungeon): Quest[] {
  return dungeon.quests.map((id) => dataset.questById.get(id)).filter((q): q is Quest => Boolean(q));
}

export function hasRace(quest: Quest, raceId: number): boolean {
  if (!quest.races) return true;
  return (quest.races & (1 << (raceId - 1))) !== 0;
}

export function hasClass(quest: Quest, classId: number): boolean {
  if (!quest.classes) return true;
  return (quest.classes & (1 << (classId - 1))) !== 0;
}

/**
 * Whether this race can ever gain reputation with the faction. Enemy capitals sit at a
 * fixed Hated standing for the other side, so a Horde character can never work on
 * Stormwind or Ironforge and those are not worth offering.
 */
export function factionAvailable(faction: FactionInfo, raceId: number): boolean {
  if (!faction.races) return true;
  return (faction.races & (1 << (raceId - 1))) !== 0;
}

export function isClassQuest(quest: Quest): boolean {
  return quest.classReqs.length > 0;
}

export function isProfessionQuest(quest: Quest): boolean {
  return quest.requiredSkill != null;
}

/**
 * The dungeons a character should get by default: everything they have not outleveled
 * yet (their level is at or below the dungeon's top level) that also has a quest this
 * race and class can pick up. At level 42 that keeps Scarlet Monastery and Zul'Gurub
 * but drops Wailing Caverns.
 */
export function defaultDungeons(dataset: Dataset, character: CharacterProfile): number[] {
  return dataset.dungeons
    .filter((dungeon) => dungeon.levelMin <= 60 && character.level <= dungeon.levelMax)
    .filter((dungeon) =>
      dungeon.quests.some((id) => {
        const quest = dataset.questById.get(id);
        return quest ? hasRace(quest, character.race) && hasClass(quest, character.class) : false;
      }),
    )
    .map((dungeon) => dungeon.id);
}
