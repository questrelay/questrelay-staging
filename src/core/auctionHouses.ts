import { raceInfo, travelEstimate } from "./data";
import type { CharacterProfile, Dataset, Location } from "./types";

export interface AuctionHouse {
  name: string;
  zone: number;
  x: number;
  y: number;
  faction: "Alliance" | "Horde" | "Neutral";
  reputationFaction: number;
}

/** Auctioneer clusters, not exact NPC ids: enough to route a crafted-item quest. */
export const AUCTION_HOUSES: AuctionHouse[] = [
  { name: "Stormwind", zone: 1519, x: 60.8, y: 71.5, faction: "Alliance", reputationFaction: 72 },
  { name: "Ironforge", zone: 1537, x: 23.8, y: 71.8, faction: "Alliance", reputationFaction: 47 },
  { name: "Darnassus", zone: 1657, x: 56.4, y: 52.0, faction: "Alliance", reputationFaction: 69 },
  { name: "Orgrimmar", zone: 1637, x: 55.9, y: 63.0, faction: "Horde", reputationFaction: 76 },
  { name: "Thunder Bluff", zone: 1638, x: 40.4, y: 51.8, faction: "Horde", reputationFaction: 81 },
  { name: "Undercity", zone: 1497, x: 67.5, y: 52.4, faction: "Horde", reputationFaction: 68 },
  { name: "Booty Bay", zone: 33, x: 27.8, y: 77.0, faction: "Neutral", reputationFaction: 21 },
  { name: "Gadgetzan", zone: 440, x: 52.0, y: 29.7, faction: "Neutral", reputationFaction: 369 },
  { name: "Everlook", zone: 618, x: 61.4, y: 37.2, faction: "Neutral", reputationFaction: 577 },
];

export function nearestAuctionHouse(
  dataset: Dataset,
  character: CharacterProfile,
  from: { zone?: number | null; x?: number | null; y?: number | null } | null,
  excludedZones: readonly number[] = [],
  travelMinutes = (point: Location) => travelEstimate(dataset, from, point).minutes,
  standings?: ReadonlyMap<number, number>,
): { house: AuctionHouse; location: Location } | null {
  const faction = raceInfo(dataset, character.race)?.faction;
  let best: { house: AuctionHouse; location: Location } | null = null;
  let bestMinutes = Infinity;
  for (const house of AUCTION_HOUSES) {
    if (!dataset.zoneById.has(house.zone) || excludedZones.includes(house.zone)) continue;
    if (faction && house.faction !== "Neutral" && house.faction !== faction) continue;
    const points = standings?.get(house.reputationFaction) ?? character.reputations?.find(r => r.id === house.reputationFaction)?.value;
    if (points != null && points < 0) continue;
    const location: Location = { zone: house.zone, x: house.x, y: house.y };
    const minutes = travelMinutes(location);
    if (minutes < bestMinutes) {
      bestMinutes = minutes;
      best = { house, location };
    }
  }
  return best;
}
