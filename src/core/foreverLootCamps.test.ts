import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { loadDataset } from "./data";
import { eligibleItemLocations } from "./combat";
import type { Dataset } from "./types";
import savedSites from "./savedLootWaypoints.json";

let world: Dataset;

it("routes salve ingredients only to Felwood sources the character can harvest", () => {
  const sources = (quest: number, profession: number, skill: number) => {
    const q = world.questById.get(quest)!;
    return eligibleItemLocations(world, q.objectives[0], 60, "group", q.level, 2, [], undefined, [],
      [{ id: profession, name: "", skill, max: 300 }]);
  };
  expect(sources(4110, 182, 200)).toEqual([]);
  expect(sources(4110, 182, 259).some(p => p.sourceId === 176638)).toBe(false);
  expect(sources(4110, 182, 260)).toContainEqual(expect.objectContaining({ sourceId: 176638, zone: 361, chance: 1 }));
  expect(sources(4111, 393, 200)).toEqual([]);
  expect(sources(4111, 393, 240)).toContainEqual(expect.objectContaining({ sourceId: 8956, skinningSkill: 240, chance: 0.5 }));
});
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

it("checks saved-guide pickups against starter sources and farming stops against populated camps", () => {
  for (const site of savedSites) {
    if (site.quests.includes(92707)) {
      // The stable waypoint for this summon is the cave entrance.
      const quest = world.questById.get(92707)!;
      expect(site).toMatchObject({ zone: 45, x: 68, y: 74, npcId: 218032, npc: world.npcs[218032].name });
      expect(site.instruction).toContain("cave entrance");
      expect(quest.sourceItem).toBe(253711);
      if (site.kind === "accept") expect(site.item).toBe(quest.sourceItem);
      else expect(quest.objectives).toContainEqual(expect.objectContaining({ i: site.objective, target: quest.sourceItem, name: site.objectiveName }));
      continue;
    }
    if (site.kind === "accept") {
      for (const id of site.quests) {
        const quest = world.questById.get(id)!;
        expect(quest.sourceItem).toBe(site.item);
        expect(quest.start?.locations).toContainEqual(expect.objectContaining({
          source: "npc", sourceId: site.npcId, zone: site.zone, x: site.x, y: site.y,
        }));
      }
      continue;
    }
    const match = Object.entries(world.npcs).find(([, npc]) => npc.name === site.npc && npc.locations.some(p => {
      if (p.zone !== site.zone || p.x !== site.x || p.y !== site.y) return false;
      const camp = p.sharedCamp;
      const expected = camp ? camp.slots * camp.entries.filter(id => id === npc.id).length / camp.entries.length : p.lootSpawns;
      return (expected ?? 0) > 1;
    }));
    expect(match, site.npc).toBeDefined();
    if (site.oldNpcId) {
      expect(world.npcs[site.oldNpcId]?.name).toBe(site.oldNpc);
      expect(site.npcId).toBe(Number(match![0]));
    }
    for (const id of site.quests) {
      const objectives = world.questById.get(id)!.objectives;
      expect(objectives.some(o => o.type === "item" && o.target != null &&
        world.items[o.target]?.sources.some(s => s.type === "npc" && s.id === Number(match![0]) && s.chance > 0)), String(id)).toBe(true);
    }
  }
});

it("retains the original Sea Dog location and exposes the reachable southern crew to item farming", () => {
  const [original, south] = world.npcs[1565].locations;
  expect(original).toMatchObject({ zone: 33, x: 31.99, y: 56.08 });
  expect(original.lootSpawns).toBeUndefined(); // Twenty-five map sightings include shared slots.
  expect(south).toMatchObject({ zone: 33, x: 30.65, y: 89.57, lootSpawns: 5 });
  const source = world.items[2725].sources.find(s => s.type === "npc" && s.id === 1565);
  expect(source?.locations).toContainEqual(expect.objectContaining({ zone: south.zone, x: south.x, y: south.y }));
});

it("distinguishes quest-eligible loot on an escort ambusher from the ordinary yeti camp", () => {
  const source = world.items[18947].sources.find(s => s.type === "npc" && s.id === 7848);
  expect(source?.chance).toBe(1);
  expect(world.npcs[7848].requiresSummon).toBe(true);
  expect(world.npcs[7848].locations.every(p => !p.lootSpawns)).toBe(true);
  expect(world.npcs[5299].requiresSummon).toBeUndefined();
  expect(world.npcs[5299].locations[0]).toMatchObject({ zone: 357, x: 53, y: 32 });
});

it("leaves the respawn of the four invasion bosses and four nightmare dragons to their world events", () => {
  for (const npc of [14454, 14457, 14461, 14464, 14887, 14888, 14889, 14890]) {
    expect(world.npcs[npc].eventControlledRespawn).toBe(true);
    expect(world.npcs[npc].respawnSeconds).toBeUndefined();
  }
});

it("distinguishes the Skullsplitter's summoned panther and the city invasion from ordinary loot farms", () => {
  expect(world.items[1524].sources.some(p => p.type === "npc" && p.id === 756 && p.chance === 1)).toBe(true);
  expect(world.npcs[756].requiresSummon).toBe(true);
  expect(world.npcs[667].requiresSummon).toBeUndefined(); // Resident Skullsplitter warrior
  expect(world.npcs[16383].eventControlledRespawn).toBe(true);
  expect(world.npcs[16383].respawnSeconds).toBeUndefined();
});

it("counts Isha Awak's single swimming patrol as one spawn at its ordinary rank", () => {
  const isha = world.npcs[3476];
  expect(isha).toMatchObject({ rank: 0, respawnSeconds: 413 });
  expect(isha.locations).toHaveLength(1);
  expect(isha.locations[0]).toMatchObject({ zone: 17, lootSpawns: 1 });
});

it("uses the same walkable elemental camp for repeatable deliveries and counts each zappable giant once", () => {
  const pulls = (questId: number) => world.repeatables.find(r => r.id === questId)!.farm!.pulls!;
  const elemental = world.npcs[5461].locations.find(p => p.x === 37.06 && p.y === 36.11)!;
  expect(pulls(7726)).toContainEqual(expect.objectContaining({ sourceId: 5461, x: elemental.x,
    y: elemental.y, count: elemental.lootSpawns }));
  const giants = pulls(7725);
  expect(new Set(giants.map(p => p.sourceId))).toEqual(new Set([14603, 14604, 14638, 14639, 14640]));
  expect(new Set(giants.map(p => `${p.x},${p.y}`)).size).toBe(giants.length);
  expect(Math.max(...giants.map(p => p.count!))).toBe(8);
  expect(pulls(1878).some(p => p.sourceId === 7805)).toBe(false);
});

it("omits retired Purgation Isle waypoints and puts Baron Bloodbane on his recorded Forever patrol", () => {
  for (const id of [7073, 7074]) {
    expect(world.npcs[id].locations).toEqual([]);
    expect(world.items[3692].sources.find(s => s.type === "npc" && s.id === id)?.locations).toEqual([]);
  }
  expect(world.npcs[10819].locations[0]).toMatchObject({ zone: 139, x: 33.6, y: 20.4 });
});

it("keeps the level 60 Bloodbane patrol out of leveling cloth farms", () => {
  const donation = world.questById.get(7794)!;
  const sources = (level: number, mode: "solo" | "group") =>
    eligibleItemLocations(world, donation.objectives[0], level, mode, donation.level, 1, []);
  const hasBaron = (points: ReturnType<typeof sources>) =>
    points.some(point => point.source === "npc" && point.sourceId === 10819);
  const leveling = sources(48, "solo");
  expect(hasBaron(leveling)).toBe(false);
  expect(leveling.some(point => point.source === "npc")).toBe(true);
  expect(hasBaron(sources(59, "group"))).toBe(false);
  expect(hasBaron(sources(60, "group"))).toBe(true);
});
