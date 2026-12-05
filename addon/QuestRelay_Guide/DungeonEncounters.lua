-- Native DungeonEncounter IDs, paired with the route area of the physical instance.
-- Sources: https://theforeverera.com/en/dungeons/ (Forever build 1.60.1.71139)
-- https://github.com/DeadlyBossMods/DBM-Dungeons/tree/49ccf48ebbf681afd19e0a09ce13d7831c66c4dd
-- Character run records also confirm 600 on map 209, 554 on 70, and 2785 on 129.
local finalEncounterAreas = {
  [600]  = 1176,  -- Chief Ukorz Sandscalp, Zul'Farrak
  [554]  = 1337,  -- Archaedas, Uldaman
  [2785] = 722,   -- Amnennar the Coldbringer, Razorfen Downs
  [2778] = 491,   -- Charlga Razorflank, Razorfen Kraul
  [2772] = 721,   -- Mekgineer Thermaplugg, Gnomeregan
  [382]  = 721,   -- Mekgineer Thermaplugg, original encounter
  [2910] = 719,   -- Aku'mai, Blackfathom Deeps
  [2755] = 209,   -- Archmage Arugal, Shadowfang Keep
  [2747] = 1581,  -- Edwin VanCleef, The Deadmines
  [2760] = 717,   -- Bazil Thredd, The Stockade
  [592]  = 718,   -- Mutanus the Devourer, Wailing Caverns
  [2735] = 2437,  -- Bazzalan, Ragefire Chasm
  [429]  = 2100,  -- Princess Theradras, Maraudon
  [493]  = 1477,  -- Shade of Eranikus, Temple of Atal'Hakkar
  [3584] = 1477,  -- Shade of Eranikus, Forever variant (party instances only)
  [2790] = 1584,  -- Emperor Dagran Thaurissan, Blackrock Depths
  [2801] = 2057,  -- Darkmaster Gandling, Scholomance
  [3496] = 16919, -- Durgen Dirgehammer, The Hall of Thanes
  [3354] = 16611, -- Rath'mael, Ruins of Lordaeron
  [3482] = 16732, -- Relic Guardian, Excavation Site: Wetlands
  [3303] = 16544, -- Shade of the Archmage, City of Dalaran
  [346]  = 2557,  -- Alzzin the Wildshaper, Dire Maul East
  [361]  = 2557,  -- Prince Tortheldrin, Dire Maul West
  [368]  = 2557,  -- King Gordok, Dire Maul North
}

-- The planner exports identical titles for Dire Maul's distinct route areas.
-- West includes both Capital Gardens and Immol'thar's Prison.
local direMaulFinals = { [10022] = 368, [10023] = 361, [10025] = 361, [10027] = 346 }

function QuestRelay:CurrentDungeonEncounterStep(encounterId)
  if (issecretvalue and issecretvalue(encounterId)) or type(encounterId) ~= "number" then return end
  local area = finalEncounterAreas[encounterId]
  if not area or not GetInstanceInfo then return end
  local ok, _, instanceType, _, _, _, _, _, world = pcall(GetInstanceInfo)
  if not ok or (issecretvalue and (issecretvalue(world) or issecretvalue(instanceType)))
    or instanceType ~= "party" or not self.InstanceAreas or self.InstanceAreas[world] ~= area then return end

  -- CurrentStep() can advance a stale cursor. An encounter belongs only to
  -- the card the player was actually following when the event arrived.
  local state = self:State()
  if not state or state.browsing or not state.current or state.done[state.current] then return end
  local step = self:StepById(state.current)
  local name = self.InstanceDungeonNames and self.InstanceDungeonNames[area]
  if not step or step.kind ~= "dungeon" or not name or step.title ~= "Run " .. name then return end
  if area == 2557 then
    if direMaulFinals[step.dungeonId] == encounterId then return step end
  elseif not step.dungeonId or step.dungeonId == area then
    return step
  end
end
