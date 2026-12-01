import { hasClass, hasRace, isClassQuest, isProfessionQuest } from "./data";
import type { Dataset, Dungeon, MobReputation, PlanRequest, Quest, QuestObjective } from "./types";

export type PlannedObjective = QuestObjective & { unverifiedKills?: boolean };

/** Cities and their surrounding leveling zones form a single planning region. */
const CITY_REGIONS: Record<number, number> = {
  1519: 12, 1537: 1, 1657: 141, 1637: 14, 1638: 215, 1497: 85,
};

export function regionOf(zone: number | null | undefined): number | null {
  return zone ? CITY_REGIONS[zone] ?? zone : null;
}

/** Index only conditions fixed by the request. Quest completions, prerequisites,
 * standing and the current log are checked on every planning decision. */
export class PlannerQuestIndex {
  readonly killAwards = new Map<number, MobReputation | null>();
  private readonly logObjectives = new Map<number, PlannedObjective[]>();

  objectivesFor(quest: Quest): PlannedObjective[] {
    return this.logObjectives.get(quest.id) ?? quest.objectives;
  }

  hasQuestKillAwards(quest: Quest): boolean {
    return this.objectivesFor(quest).some(objective => objective.type === "creature" && !objective.unverifiedKills
      && objective.target != null && this.killAwards.get(objective.target) != null);
  }
  private readonly byArea = new Map<number, Dungeon>();
  private readonly byRegion = new Map<number, Quest[]>();
  private readonly byLevel = new Map<number, Quest[]>();
  private readonly byFaction = new Map<number, Quest[]>();
  private readonly killSources = new Map<number, Dataset["mobReputation"]>();
  readonly exclusiveWith = new Map<number, Set<number>>();
  private readonly eligible: Quest[];
  readonly eligibleQuestIds: ReadonlySet<number>;
  private readonly selectedFactions: Set<number>;
  readonly dungeons: Dungeon[];
  readonly breadcrumbs = new Map<number, Quest[]>();

  constructor(private readonly dataset: Dataset, { character, preferences }: PlanRequest) {
    for (const mob of dataset.mobReputation) {
      if (mob.outdoor) this.killAwards.set(mob.creatureId, this.killAwards.has(mob.creatureId) ? null : mob);
    }
    for (const entry of character.questLog ?? []) {
      const quest = entry.questId ? dataset.questById.get(entry.questId)
        : dataset.quests.find(q => q.name.toLowerCase() === entry.title.trim().toLowerCase());
      if (!quest) continue;
      this.logObjectives.set(quest.id, quest.objectives.flatMap((objective): PlannedObjective[] => {
        if (objective.type !== "creature" && objective.type !== "item") return [objective];
        const progress = entry.objectives?.[objective.i - 1];
        if (progress?.done) return [];
        const count = progress?.text.match(/\b(\d+)\s*\/\s*(\d+)\b/);
        if (count && Number(count[2]) === objective.amount && Number(count[1]) <= objective.amount) {
          const amount = objective.amount - Number(count[1]);
          return amount ? [{ ...objective, amount }] : [];
        }
        if (objective.type === "item") return [objective];
        // A carried quest with no readable counter may already have paid these kills.
        return [{ ...objective, unverifiedKills: !progress || objective.amount !== 1 }];
      }));
    }
    const completed = new Set(character.questsDone);
    const excluded = new Set(preferences.excludedZones);
    this.selectedFactions = new Set(preferences.reputationGoals?.map(goal => goal.factionId));
    this.eligible = dataset.quests.filter(quest =>
      !completed.has(quest.id) && !excluded.has(quest.zone) &&
      hasRace(quest, character.race) && hasClass(quest, character.class) &&
      (preferences.includeClassQuests || !isClassQuest(quest)) &&
      (!isProfessionQuest(quest) || preferences.professions.includes(quest.requiredSkill!)),
    );
    this.eligibleQuestIds = new Set(this.eligible.map(quest => quest.id));
    for (const quest of dataset.quests) {
      for (const other of quest.exclusive) {
        if (other === quest.id) continue;
        for (const [id, excludedId] of [[quest.id, other], [other, quest.id]]) {
          const peers = this.exclusiveWith.get(id);
          if (peers) peers.add(excludedId);
          else this.exclusiveWith.set(id, new Set([excludedId]));
        }
      }
      const region = regionOf(quest.zone);
      if (region === null) continue;
      const list = this.byRegion.get(region);
      if (list) list.push(quest);
      else this.byRegion.set(region, [quest]);
    }
    for (const dungeon of dataset.dungeons) {
      for (const area of dungeon.areas) {
        if (!this.byArea.has(area)) this.byArea.set(area, dungeon);
      }
    }
    this.dungeons = dataset.dungeons.filter(d => preferences.dungeons?.includes(d.id) || preferences.mandatoryDungeons?.includes(d.id));
    for (const dungeon of this.dungeons) {
      for (const id of dungeon.quests) {
        const quest = dataset.questById.get(id);
        if (!quest) continue;
        for (const lead of quest.breadcrumb) {
          const list = this.breadcrumbs.get(lead);
          if (list) list.push(quest);
          else this.breadcrumbs.set(lead, [quest]);
        }
      }
    }
  }

  dungeonFor(quest: Quest): Dungeon | undefined {
    return this.byArea.get(quest.area ?? -1);
  }

  inRegion(region: number): readonly Quest[] {
    return this.byRegion.get(region) ?? [];
  }

  forReputation(faction: number): readonly Quest[] {
    let quests = this.byFaction.get(faction);
    if (!quests) {
      quests = this.eligible.map(quest => ({
        quest,
        reward: quest.reputationRewards.reduce((sum, r) => sum + (r.faction === faction ? Math.max(0, r.amount) : 0), 0),
      })).filter(item => item.reward > 0).sort((a, b) => b.reward - a.reward).map(item => item.quest);
      this.byFaction.set(faction, quests);
    }
    return quests;
  }

  forKillReputation(faction: number): Dataset["mobReputation"] {
    let sources = this.killSources.get(faction);
    if (!sources) {
      sources = this.dataset.mobReputation.filter(mob => mob.outdoor && mob.awards.some(award =>
        (award.amount > 0 && (award.faction === faction || award.teamParent === faction)) ||
        award.spillover?.some(effect => effect.faction === faction && award.amount * effect.rate > 0)));
      this.killSources.set(faction, sources);
    }
    return sources;
  }

  atLevel(level: number): readonly Quest[] {
    let quests = this.byLevel.get(level);
    if (!quests) {
      quests = this.eligible.filter(quest =>
        quest.minLevel <= level && (quest.maxLevel == null || quest.maxLevel >= level) &&
        quest.level <= level + 5 && (quest.level >= level - 11 ||
          this.dataset.children.has(quest.id) ||
          quest.reputationRewards.some(r => r.amount > 0 && this.selectedFactions.has(r.faction))),
      );
      this.byLevel.set(level, quests);
    }
    return quests;
  }
}
