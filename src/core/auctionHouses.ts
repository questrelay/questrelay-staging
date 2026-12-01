import { raceInfo, travelEstimate } from "./data";
import type { CharacterProfile, Dataset, Location } from "./types";

export interface AuctionHouse {
  name: string;
  zone: number;
  x: number;
  y: number;
  faction: "Alliance" | "Horde" | "Neutral";
}

/** Auctioneer clusters, not exact NPC ids: enough to route a crafted-item quest. */
export const AUCTION_HOUSES: AuctionHouse[] = [
  { name: "Stormwind", zone: 1519, x: 60.8, y: 71.5, faction: "Alliance" },
  { name: "Ironforge", zone: 1537, x: 23.8, y: 71.8, faction: "Alliance" },
  { name: "Darnassus", zone: 1657, x: 56.4, y: 52.0, faction: "Alliance" },
  { name: "Orgrimmar", zone: 1637, x: 55.9, y: 63.0, faction: "Horde" },
  { name: "Thunder Bluff", zone: 1638, x: 40.4, y: 51.8, faction: "Horde" },
  { name: "Undercity", zone: 1497, x: 67.5, y: 52.4, faction: "Horde" },
  { name: "Booty Bay", zone: 33, x: 27.8, y: 77.0, faction: "Neutral" },
  { name: "Gadgetzan", zone: 440, x: 52.0, y: 29.7, faction: "Neutral" },
  { name: "Everlook", zone: 618, x: 61.4, y: 37.2, faction: "Neutral" },
];

export function nearestAuctionHouse(
  dataset: Dataset,
  character: CharacterProfile,
  from: { zone?: number | null; x?: number | null; y?: number | null } | null,
  excludedZones: readonly number[] = [],
): { house: AuctionHouse; location: Location } | null {
  const faction = raceInfo(dataset, character.race)?.faction;
  let best: { house: AuctionHouse; location: Location } | null = null;
  let bestMinutes = Infinity;
  for (const house of AUCTION_HOUSES) {
    if (!dataset.zoneById.has(house.zone) || excludedZones.includes(house.zone)) continue;
    if (faction && house.faction !== "Neutral" && house.faction !== faction) continue;
    const location: Location = { zone: house.zone, x: house.x, y: house.y };
    const minutes = travelEstimate(dataset, from, location).minutes;
    if (minutes < bestMinutes) {
      bestMinutes = minutes;
      best = { house, location };
    }
  }
  return best;
}
