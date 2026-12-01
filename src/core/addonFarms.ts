import { canFightNpc, combatNpcLevel } from "./combat";
import { grayMobLevel, located, sameZoneWalk, zoneDistance } from "./data";
import { buildReputationCamps, planCampFarm, type CampOffer, type ReputationCamp } from "./reputationCamps";
import type { Dataset, Guide, GuideStep, Location, MobReputation } from "./types";

const MAX_SPAWNS = 96;
const cachedCamps = new WeakMap<Dataset, Map<string, ReputationCamp[]>>();

function localCamps(dataset: Dataset, zone: number, faction: number) {
  let cache = cachedCamps.get(dataset);
  if (!cache) cachedCamps.set(dataset, cache = new Map());
  const key = zone + ":" + faction;
  let camps = cache.get(key);
  if (!camps) {
    const mobs: MobReputation[] = [];
    for (const mob of dataset.mobReputation) {
      if (!mob.outdoor || !mob.awards.some(a => a.amount > 0 && (a.faction === faction || a.teamParent === faction ||
          a.spillover?.some(s => s.faction === faction && s.rate > 0)))) continue;
      const spawnPoints = mob.spawnPoints?.filter(p => p.zone === zone);
      if (spawnPoints?.length) mobs.push({...mob, spawnPoints});
    }
    cache.set(key, camps = buildReputationCamps(dataset, mobs));
  }
  return camps;
}

const coord = (value: number) => Math.round(value * 100);
const packedPoint = (p: Location) => coord(p.x) + "," + coord(p.y);
const legacyNamedRate = (step: GuideStep, name: string) => {
  const detail = step.detail ?? "";
  const index = detail.indexOf(name + " ×");
  if (index < 0) return 0;
  return Number(/^ ×[\d,]+ \(([\d.]+) rep\/kill\)/.exec(detail.slice(index + name.length))?.[1]) || 0;
};

/** Only offer mobs with the same full reward schedule and gray-level tier as a
 * validated kill in this step. This preserves side effects on other selected goals. */
export function addonFarmInfo(step: GuideStep, guide: Guide, dataset: Dataset): string | undefined {
  if (!step.reputationTarget || !(step.killGroups?.length || step.killTarget || step.killTargets?.length)) return;
  const map = dataset.zoneById.get(step.zone)?.map?.id;
  if (!map || !located(step) || !Number.isFinite(step.x) || !Number.isFinite(step.y)) return;
  const faction = step.reputationTarget.faction;
  const camps = localCamps(dataset, step.zone, faction);
  const members = new Map(camps.flatMap(c => c.members.map(({mob}) => [mob.creatureId, mob] as const)));
  const rates = new Map<number, number>();
  for (const group of step.killGroups ?? []) for (const id of group.npcIds) rates.set(id, group.repPerKill);
  const kills = step.killTargets ?? (step.npcId && step.killTarget ? [{npcId:step.npcId,count:step.killTarget}] : []);
  for (const kill of kills) {
    if (rates.has(kill.npcId)) continue;
    const mob = members.get(kill.npcId);
    if (!mob) continue;
    const gain = legacyNamedRate(step, mob.name) || (kills.length === 1 && step.reputationFarm ? step.reputationFarm.gain / kill.count : 0);
    if (gain > 0) rates.set(kill.npcId, gain);
  }
  const level = step.level ?? guide.character.level;
  const gray = grayMobLevel(level);
  const signature = (mob: MobReputation) => JSON.stringify([mob.awards, (mob.minLevel ?? 0) <= gray]);
  const signatures = new Map<string, number>();
  for (const [id, rate] of rates) {
    const mob = members.get(id);
    if (mob) signatures.set(signature(mob), rate);
  }
  const offers = new Map<number, CampOffer>();
  for (const [id, mob] of members) {
    const gain = rates.get(id) ?? signatures.get(signature(mob));
    if (!gain || mob.minLevel == null || mob.minLevel > level ||
        !canFightNpc(dataset, id, level, guide.preferences?.allowGroupQuests ? "group" : "solo", mob.minLevel)) continue;
    const rank = dataset.npcs[id]?.rank;
    const combat = 8 + 1.5 * Math.max(0, 6 + combatNpcLevel(dataset, id, mob.minLevel) - level);
    offers.set(id, {gain, combatSeconds: combat * (rank === 1 || rank === 2 ? 2 : 1)});
  }
  // Match an actual planned pull, not the nearest population across a cliff.
  const camp = camps.find(c => c.members.some(m => rates.has(m.mob.creatureId) &&
    m.spawns.some(p => Math.abs(p.x - step.x) < .015 && Math.abs(p.y - step.y) < .015)));
  if (!camp) return;
  const eligible = camp.members.filter(m => offers.has(m.mob.creatureId));
  const points = [...new Set(eligible.flatMap(m => m.spawns.map(packedPoint)))];
  if (!points.length) return;
  // The live server may award an unmodeled spillover. Also sample selected
  // factions so an observed gain can appear even when the catalog missed it.
  const factions = new Set([faction, ...(guide.preferences?.reputationGoals ?? []).map(goal => goal.factionId)]);
  for (const {mob} of eligible) for (const a of mob.awards) {
    factions.add(a.faction);
    if (a.teamParent) factions.add(a.teamParent);
    for (const spill of a.spillover ?? []) factions.add(spill.faction);
  }
  const gain = step.reputationFarm?.gain ?? kills.reduce((n,k) => n + k.count * (rates.get(k.npcId) ?? 0), 0);
  if (!(gain > 0)) return;
  const seconds = step.reputationFarm?.seconds ?? planCampFarm(camp, offers, gain).seconds;
  if (!(seconds > 0)) return;
  let alternative = "", fastest = Infinity;
  for (const other of camps) {
    if (other === camp || zoneDistance(dataset, step.zone, step, other.location) < 175) continue;
    const plan = planCampFarm(other, offers, gain);
    if (!plan.seconds || plan.gain < gain || !Number.isFinite(plan.seconds)) continue;
    const travel = Math.ceil(sameZoneWalk(dataset, step, plan.location) / 7);
    if (!Number.isFinite(travel) || travel + plan.seconds >= fastest) continue;
    fastest = travel + plan.seconds;
    alternative = [packedPoint(plan.location), travel, Math.max(1,Math.round(3600 * plan.gain / plan.seconds))].join(",");
  }
  const sampled = points.length <= MAX_SPAWNS ? points :
    Array.from({length:MAX_SPAWNS}, (_,i) => points[Math.floor(i * points.length / MAX_SPAWNS)]);
  return checkedFarmInfo([map,[...factions].slice(0,24).join(","),Math.max(1,Math.round(3600 * gain / seconds)),sampled.join(";"),alternative].join("/"));
}

/** Numeric-only optional addon field; positions are hundredths of a zone percentage. */
export function checkedFarmInfo(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 1600) return;
  const [map, ids, rate, points, alt, extra] = value.split("/");
  const uint = (v: string, max: number) => /^\d+$/.test(v) && Number(v) <= max;
  const positive = (v: string) => uint(v,10_000_000) && Number(v) > 0;
  if (extra !== undefined || alt === undefined || !positive(map) || !positive(rate) || !ids || !points) return;
  const factions = ids.split(","), spawns = points.split(";");
  if (factions.length > 24 || !factions.every(positive) || spawns.length > MAX_SPAWNS ||
      !spawns.every(p => p.split(",").length === 2 && p.split(",").every(n => uint(n,10000)))) return;
  if (alt) {
    const a = alt.split(",");
    if (a.length !== 4 || !uint(a[0],10000) || !uint(a[1],10000) || !uint(a[2],86400) || !positive(a[3])) return;
  }
  return value;
}
