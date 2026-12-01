import { bestLocation, raceInfo } from "./data";
import { applyCommonQuestOverrides, QUEST_OVERRIDES } from "./foreverData";
import type { CharacterProfile, Dataset, EntityRef } from "./types";

function npc(id: number, name: string, x: number, y: number): EntityRef {
  return {
    type: "npc",
    id,
    name,
    zone: 3,
    area: 3,
    x,
    y,
    locations: [{ zone: 3, area: 3, x, y, count: 1 }],
  };
}

const FALLBACK_START = npc(0, "Quest starter item", 0, 0);

/**
 * Apply known data corrections and derive a start point for item-started quests.
 * The start is the nearest known spawn of the starter item's source, so a loot
 * quest becomes "go to the drop source, loot, then turn in" instead of a
 * fabricated zone-center marker.
 */
export function applyPlanningOverrides(dataset: Dataset, character: CharacterProfile): Dataset {
  dataset = applyCommonQuestOverrides(dataset);
  const faction = raceInfo(dataset, character.race)?.faction;
  const side = faction === "Horde" ? 2 : faction === "Alliance" ? 1 : 3;
  const innSide = faction === "Horde" ? "H" : faction === "Alliance" ? "A" : "";
  const inns = dataset.inns.filter((inn) => {
    const friendly = inn.friendly === undefined ? dataset.npcs[inn.id]?.friendly : inn.friendly;
    return friendly === undefined || Boolean(friendly?.includes(innSide));
  });
  if (inns.length !== dataset.inns.length) {
    const allowed = new Set(inns.map(inn => inn.id));
    const innByZone = new Map([...dataset.innByZone].map(([zone, list]) =>
      [zone, list.filter(inn => allowed.has(inn.id))] as const));
    dataset = { ...dataset, inns, innByZone };
  }
  const flights = dataset.flightPoints.filter(p => ((p.factionMask ?? 3) & side) !== 0);
  if (flights.length !== dataset.flightPoints.length) {
    const flightByZone: Dataset["flightByZone"] = new Map();
    for (const point of flights) {
      const list = flightByZone.get(point.zone);
      if (list) list.push(point);
      else flightByZone.set(point.zone, [point]);
    }
    dataset = { ...dataset, flightByZone, flightPoints: flights, flightById: new Map(flights.map(p => [p.id, p])) };
  }
  let changed = false;

  const quests = dataset.quests.map((quest) => {
    let next = quest;
    const override = QUEST_OVERRIDES[quest.id];
    if (override) {
      const factionPatch = faction === "Alliance" ? override.alliance : override.horde;
      if (factionPatch) {
        next = { ...next, ...factionPatch };
        changed = true;
      }
    }

    if (!next.start && next.sourceItem) {
      const item = dataset.items[String(next.sourceItem)];
      const locations = (item?.sources ?? []).flatMap((source) => source.locations ?? []);
      if (locations.length) {
        const near = character.zone != null ? character : null;
        const first = locations[0];
        const location = bestLocation(
          {
            type: "item",
            id: next.sourceItem,
            name: item?.name ?? "Quest starter item",
            zone: first.zone,
            x: first.x,
            y: first.y,
            locations,
          },
          near,
        ) ?? first;
        const source = item?.sources.find((candidate) => candidate.locations?.includes(location));
        const sourceName = source
          ? dataset.npcs[String(source.id)]?.name ?? dataset.objects[String(source.id)]?.name
          : undefined;
        next = {
          ...next,
          start: {
            type: source?.type === "object" ? "object" : source?.type === "npc" ? "npc" : "item",
            id: next.sourceItem,
            name: sourceName ?? item?.name ?? FALLBACK_START.name,
            zone: location.zone,
            area: location.area,
            x: location.x,
            y: location.y,
            locations,
          },
        };
        changed = true;
      }
    }

    return next;
  });

  if (!changed) return dataset;
  return {
    ...dataset,
    quests,
    questById: new Map(quests.map((quest) => [quest.id, quest])),
  };
}
