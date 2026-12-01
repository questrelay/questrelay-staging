/** Core data types shared by the browser app, the desktop shell and the tests. */

export type Edition = "forever";



export interface RaceInfo {
  id: number;
  name: string;
  faction: "Alliance" | "Horde";
  startZone: number;
  classes: number[];
}

export interface ClassInfo {
  id: number;
  name: string;
  color: string;
}

export interface ProfessionInfo {
  id: number;
  name: string;
}

export interface Bounds {
  map: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface MapInfo {
  id: number;
  name: string;
  file: string;
  kind: number;
  parent: number;
  area: number | null;
  width: number;
  height: number;
  bounds: Bounds;
  shape?: [number, number][][];
  highlight?: string | null;
}

export interface ZoneMap {
  file: string;
  width: number;
  height: number;
  bounds: Bounds;
  shape?: [number, number][][];
  parent: number;
  id: number;
}

export interface Zone {
  id: number;
  name: string;
  internal: string;
  continent: number;
  parent: number;
  levelMin: number;
  levelMax: number;
  quests: number;
  centerX: number;
  centerY: number;
  map: ZoneMap | null;
}

export interface Location {
  zone: number;
  area?: number | null;
  x: number;
  y: number;
  count?: number;
  source?: string;
  sourceId?: number;
  chance?: number;
}

export interface EntityRef {
  type: "npc" | "object" | "item";
  id: number;
  name: string;
  zone: number | null;
  area?: number | null;
  x: number | null;
  y: number | null;
  locations: Location[];
}

export type ObjectiveType =
  | "creature"
  | "item"
  | "object"
  | "trigger"
  | "talk"
  | "killcredit"
  | "spell"
  | "reputation";

export interface QuestObjective {
  i: number;
  type: ObjectiveType | string;
  target: number | null;
  name: string | null;
  amount: number;
  text: string | null;
  locations: Location[];
}

export type Standing = "neutral" | "friendly" | "honored" | "revered" | "exalted";
export type CurrentStanding = Standing | "hated" | "hostile" | "unfriendly";

export interface FactionInfo {
  id: number;
  name: string;
  /** Bitmask of playable races that can ever gain reputation with this faction. */
  races: number;
  /** Factions or specialisations that cannot be pursued together with this one. */
  exclusiveWith: number[];
}

export interface ReputationGoal {
  factionId: number;
  target: Standing;
}

export interface ReputationReward {
  faction: number;
  amount: number;
}

/** Absolute points, measured from Neutral. Lower bounds are inclusive, upper bounds exclusive. */
export type ReputationGate = [faction: number, points: number | null];

export interface RepeatableQuest {
  id: number;
  name: string;
  minLevel: number;
  schedule: string;
  maxTurnInsPerReset: number | null;
  minRepGate?: ReputationGate;
  maxRepGate?: ReputationGate;
  preAll?: number[];
  preAny?: number[];
  /** Acquisition of at least one input is unverified; a ready log entry proves one delivery. */
  readyOnly?: boolean;
  requiredItems: { id: number; name: string; amount: number }[];
  rewards: ReputationReward[];
  start: EntityRef | null;
  end: EntityRef | null;
}

export interface MobReputation {
  creatureId: number;
  name: string;
  minLevel: number | null;
  locations: Location[];
  awards: (ReputationReward & {
    /** Classic rank, 0 Hated to 7 Exalted; tested before each award. */
    maxRank: number;
    side?: string;
    spillover?: { faction: number; rate: number; maxRank: number }[];
    teamParent?: number;
  })[];
  outdoor: boolean;
}

export interface ReputationResult {
  factionId: number;
  name: string;
  earned: number;
  target: Standing;
  targetPoints: number;
  standing: CurrentStanding;
  reached: boolean;
}

export interface ClassRequirementLink {
  requirement: number;
  name?: string;
  classId?: number;
  minLevel?: number | null;
  spellId?: number | null;
}

export interface Quest {
  id: number;
  name: string;
  level: number;
  minLevel: number;
  maxLevel: number | null;
  races: number;
  classes: number;
  zone: number;
  area: number | null;
  xp: number;
  flags: number;
  objectives: QuestObjective[];
  start: EntityRef | null;
  end: EntityRef | null;
  preAll: number[];
  preAny: number[];
  exclusive: number[];
  inGroup: number[];
  breadcrumb: number[];
  classReqs: ClassRequirementLink[];
  requiredSkill: number | null;
  requiredSkillValue: number | null;
  requiredSpell: number | null;
  timeLimit: number | null;
  rewardSpell: number | null;
  rewardMoney: number;
  rewardItems: { id: number; count: number; choice: boolean }[];
  sourceItem: number | null;
  objectivesText: string | null;
  reputationRewards: ReputationReward[];
  minRepGate?: ReputationGate;
  maxRepGate?: ReputationGate;
  /** Reputation objectives that must be satisfied before turn-in. */
  repObjectives?: ReputationGate[];
}

export interface Dungeon {
  id: number;
  name: string;
  aliases?: string[];
  areas: number[];
  levelMin: number;
  levelMax: number;
  quests: number[];
  entrance: { zone: number | null; x: number | null; y: number | null };
  map: MapInfo | null;
}

export interface NpcRecord {
  id: number;
  name: string;
  subname: string | null;
  level: number | null;
  rank: number | null;
  zone: number | null;
  friendly: string | null;
  locations: Location[];
}

export interface ObjectRecord {
  id: number;
  name: string;
  zone: number | null;
  locations: Location[];
}

export interface ItemSource {
  type: string;
  id: number;
  chance: number;
  /** Maximum vendor stock when the catalog records a limited supply. */
  maxCount?: number;
  locations?: Location[];
}

export interface ItemRecord {
  id: number;
  name: string;
  itemLevel: number | null;
  requiredLevel: number | null;
  /** The item is made by a profession, so it may need the auction house. */
  crafted?: boolean;
  sources: ItemSource[];
}

export interface ClassRequirement {
  id: number;
  classId: number;
  name: string;
  spellId: number | null;
  minLevel: number | null;
  maxLevel: number | null;
  byDefault: boolean;
  quests: number[];
}

export interface DatasetMeta {
  reputationBases?: Record<string, { races: number; classes: number; points: number }[]>;
  edition: Edition;
  editionName: string;
  builtAt: string;
  dataVersion: string;
  source: string;
  xpTable: number[];
  races: RaceInfo[];
  classes: ClassInfo[];
  professions: ProfessionInfo[];
  startZones: Record<string, number>;
  classRequirements: ClassRequirement[];
  continents: { id: number; name: string; file: string; width: number; height: number; bounds: Bounds }[];
  worldMap: { id: number; name: string; file: string; width: number; height: number; bounds: Bounds } | null;
  counts: Record<string, number>;
}

export interface Inn {
  id: number;
  name: string;
  zone: number;
  x: number;
  y: number;
  /** Innkeeper friendliness from the NPC database: A, H, AH, or unknown. */
  friendly?: string | null;
}

export interface FlightPoint {
  id: number;
  name: string;
  /** Client taxi flags: Alliance 1, Horde 2, shared 3. */
  factionMask?: number;
  /** Zone whose map the point stands on. */
  zone: number;
  x: number;
  y: number;
}

export type FlightLink = [from: number, to: number, cost: number];

export interface FlightTransport {
  from: number;
  to: number;
  minutes: number;
  kind: "boat" | "zeppelin" | "tram";
}

export interface FlightData {
  points: FlightPoint[];
  links: FlightLink[];
  transports: FlightTransport[];
}

export interface Dataset {
  meta: DatasetMeta;
  zones: Zone[];
  quests: Quest[];
  dungeons: Dungeon[];
  repeatables: RepeatableQuest[];
  mobReputation: MobReputation[];
  npcs: Record<string, NpcRecord>;
  objects: Record<string, ObjectRecord>;
  items: Record<string, ItemRecord>;
  factions: FactionInfo[];
  maps: MapInfo[];
  flightPoints: FlightPoint[];
  flightLinks: FlightLink[];
  inns: Inn[];
  zoneById: Map<number, Zone>;
  factionById: Map<number, FactionInfo>;
  questById: Map<number, Quest>;
  dungeonById: Map<number, Dungeon>;
  flightById: Map<number, FlightPoint>;
  flightByZone: Map<number, FlightPoint[]>;
  flightEdges: Map<number, { to: number; cost: number }[]>;
  flightTransports: Map<number, FlightTransport[]>;
  innByZone: Map<number, Inn[]>;
  children: Map<number, number[]>;
}

export interface QuestLogEntry {
  title: string;
  questId?: number;
  objectives?: { text: string; done: boolean }[];
}

export interface ProfessionState {
  id: number;
  name: string;
  skill: number;
  max: number;
}

export interface ReputationState {
  id: number;
  name: string;
  /** 1 Hated … 8 Exalted, as the client numbers it. */
  standing: number;
  /** Absolute reputation points, on the same scale as the client's min and max thresholds. */
  value: number;
  min: number;
  max: number;
  atWar?: boolean;
}

export interface CharacterProfile {
  name: string;
  realm?: string;
  race: number;
  class: number;
  level: number;
  xp: number;
  xpMax?: number;
  rested?: number;
  zone?: number;
  zoneName?: string;
  x?: number;
  y?: number;
  /** The inn the player's hearthstone is currently bound to, as the client reports it. */
  hearth?: string;
  questsDone: number[];
  questLog: QuestLogEntry[];
  professions: ProfessionState[];
  reputations?: ReputationState[];
  source: "manual" | "addon";
  updatedAt?: string;
}

export interface PlanPreferences {
  targetLevel: number;
  professions: number[];
  preferredZones: number[];
  excludedZones: number[];
  dungeons: number[];
  mandatoryDungeons: number[];
  reputationGoals: ReputationGoal[];
  includeClassQuests: boolean;
}

export interface PlanRequest {
  name?: string;
  character: CharacterProfile;
  preferences: PlanPreferences;
}

export type StepKind =
  | "travel"
  | "fly"
  | "transport"
  | "hearth"
  | "accept"
  | "kill"
  | "collect"
  | "use"
  | "explore"
  | "talk"
  | "turnin"
  | "dungeon"
  | "train"
  | "profession"
  | "reputation"
  | "note";

export interface GuideStep {
  id: string;
  kind: StepKind;
  title: string;
  detail?: string;
  zone: number;
  zoneName: string;
  x: number;
  y: number;
  questId?: number;
  questName?: string;
  /** NPC to interact with for this step, when the guide knows one. */
  npcId?: number;
  npcName?: string;
  /** For an item-started quest: the item that begins the quest. */
  sourceItem?: number;
  objectiveIndex?: number;
  /** Every quest-log objective worked at a shared stop, using one-based log indices. */
  objectiveRefs?: { questId: number; index: number; name?: string }[];
  /** For a dungeon card: which dungeon was run. */
  dungeonId?: number;
  /** Steps of one batched quest group stay together; the addon ignores this. */
  group?: string;
  /** Walking time included before this action when no travel card was needed. */
  travelMinutes?: number;
  /** Where a flight/transport leg lands. Its map pin still marks the boarding point. */
  arrival?: Location;
  /** Final stop (including the walk from the last landing) on a journey's last card. */
  journeyDestination?: Location;
  /** For a fly step: the destination flight point ID, used to pick the taxi node. */
  flightTo?: number;
  /** Per-quest rewards for a dungeon run, so the addon can list them. */
  questRewards?: { id: number; name: string; xp: number; money: number }[];
  xp?: number;
  /** Elapsed route minutes at completion. */
  time?: number;
  level?: number;
  optional?: boolean;
  done?: boolean;
}

export interface ZoneSummary {
  id: number;
  name: string;
  levelMin: number;
  levelMax: number;
  steps: number;
  xp: number;
  firstStep: string;
}

export interface LevelPoint {
  level: number;
  minutes: number;
  xp: number;
}

export interface GuideSummary {
  startLevel: number;
  targetLevel: number;
  reachedLevel: number;
  totalXp: number;
  questCount: number;
  stepCount: number;
  estimatedMinutes: number;
  zones: ZoneSummary[];
  xpBreakdown: {
    quests: number;
    mobs: number;
    dungeons: number;
    exploration: number;
  };
  levelCurve: LevelPoint[];
  dungeons: number;
  professions: number[];
  classQuests: number;
  reputations: ReputationResult[];
}

export interface Guide {
  format: "wayfarer";
  version: 1;
  id: string;
  name: string;
  createdAt: string;
  edition: Edition;
  character: CharacterProfile;
  preferences: PlanPreferences;
  steps: GuideStep[];
  summary: GuideSummary;
}

export interface GuideProgress {
  guideId: string;
  completed: string[];
  currentStepId: string | null;
  level: number;
  xp: number;
  source: "manual" | "addon";
  updatedAt: string;
}

export interface AppSettings {
  wowDir: string;
  addonInstalled: boolean;
  addonVersion: string | null;
  onboardingDone: boolean;
  theme: "midnight" | "slate" | "parchment";
  compactSidebar: boolean;
}

export interface AddonStatus {
  found: boolean;
  wowDir: string | null;
  client: string | null;
  addonInstalled: boolean;
  dataWrittenAt: string | null;
  profileFound: boolean;
  profilePath: string | null;
  message: string;
}

export interface PlanProgress {
  phase: "index" | "filter" | "route" | "finish" | "done";
  progress: number;
  message: string;
  questsScanned: number;
  candidates: number;
  steps: number;
  level: number;
  minutes: number;
  partialSteps?: GuideStep[];
}
