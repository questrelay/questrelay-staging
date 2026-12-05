-- The Forever native taxi window quotes a particular destination at this
-- master. A single-hop quote cannot be applied to a through ticket.
local function value(api, ...)
  if type(api) ~= "function" then return end
  local ok, result = pcall(api, ...)
  if ok and not (issecretvalue and issecretvalue(result)) then return result end
end

local function integer(v)
  return not (issecretvalue and issecretvalue(v)) and type(v) == "number"
    and v >= 0 and v < 2147483648 and math.floor(v) == v
end

local function supportedBuild()
  if type(GetBuildInfo) ~= "function" then return false end
  local ok, _, build = pcall(GetBuildInfo)
  return ok and not (issecretvalue and issecretvalue(build)) and tonumber(build) == 71139
end

-- The 71139 client tables and hotfixes link each of these spells to a single
-- node in its respective tree. Several unlinked definitions share the spell.
local function committedRank(treeKey, nodeId, spellId, maxRank)
  local tree = Constants and Constants.LegacyConsts and Constants.LegacyConsts[treeKey]
  local api = C_Traits
  if not supportedBuild() or not tree or not api then return end
  local config = value(api.GetConfigIDByTreeID, tree)
  if not integer(config) or value(api.ConfigHasStagedChanges, config) ~= false then return end
  local nodes = value(api.GetTreeNodes, tree)
  if type(nodes) ~= "table" then return end
  for _, id in ipairs(nodes) do
    if id == nodeId then
      local node = value(api.GetNodeInfo, config, id)
      if not node or type(node.entryIDs) ~= "table" or #node.entryIDs ~= 1 then return end
      local entry = value(api.GetEntryInfo, config, node.entryIDs[1])
      local def = entry and value(api.GetDefinitionInfo, entry.definitionID)
      if def and def.spellID == spellId and integer(node.activeRank) and node.activeRank <= maxRank then
        return node.activeRank
      end
      return
    end
  end
end

function QuestRelay:ProfileFrequentFlierRank()
  return value(committedRank, "LEGACY_TREE_ADVENTURE_ID", 110300, 1225490, 1)
end

function QuestRelay:ProfileDiplomatRank()
  return value(committedRank, "LEGACY_TREE_PROGRESSION_ID", 110314, 1225485, 5)
end

local function playerAndBuild()
  local guid = value(UnitGUID, "player")
  if type(guid) == "string" and guid:match("^Player%-%d+%-%x+$") and supportedBuild() then return guid end
end

function QuestRelay:ObserveTaxiFares(nodes, origin)
  local guid = playerAndBuild()
  if not guid or not origin or not origin.native or not integer(origin.id) or not integer(origin.slot) then return end
  local master = value(UnitGUID, "npc")
  master = type(master) == "string" and tonumber(master:match("^Creature%-%d+%-%d+%-%d+%-%d+%-(%d+)%-"))
  local standing = value(UnitReaction, "npc", "player")
  local rank = self:ProfileFrequentFlierRank()
  QuestRelayDB.taxiMenus = QuestRelayDB.taxiMenus or {}
  -- A newly opened menu supersedes an older reading, even if it is unreadable.
  local prior = QuestRelayDB.taxiMenus[guid]
  QuestRelayDB.taxiMenus[guid] = nil
  if not master or not integer(standing) or standing < 4 or standing > 8 or rank == nil then return prior ~= nil end
  local fares = {}
  for _, node in ipairs(nodes) do
    if node.native and node.state == "REACHABLE" and integer(node.id) and integer(node.slot) and node.id ~= origin.id
        and value(GetNumRoutes, node.slot) == 1 and value(TaxiGetNodeSlot, node.slot, 1, true) == origin.slot
        and value(TaxiGetNodeSlot, node.slot, 1, false) == node.slot then
      local copper = value(TaxiNodeCost, node.slot)
      if integer(copper) then fares[#fares + 1] = {node.id, copper} end
    end
  end
  if #fares == 0 then return prior ~= nil end
  QuestRelayDB.taxiMenus[guid] = {build=71139, playerGuid=guid, from=origin.id, master=master,
    standing=standing, flierRank=rank, fares=fares}
  return true
end

function QuestRelay:ProfileTaxiMenu()
  local guid = playerAndBuild()
  local menu = guid and QuestRelayDB and QuestRelayDB.taxiMenus and QuestRelayDB.taxiMenus[guid]
  if menu and menu.build == 71139 and menu.playerGuid == guid and integer(menu.flierRank) and self:ProfileFrequentFlierRank() == menu.flierRank then return menu end
end

local function distance(an, aw, bn, bw)
  return math.sqrt((an-bn)^2 + (aw-bw)^2)
end

local function ordinaryWalk(step)
  return step and step.kind == "travel" and not step.walkPath and not step.arrivalPath and not step.walkOnly
    and not step.manualTransfer and not step.arrival and (tonumber(step.quest) or 0) == 0
    and (not step.objectives or #step.objectives == 0) and step.zoneName
    and (step.title == "Travel to " .. step.zoneName or step.title == "Walk to " .. step.zoneName)
    and (step.detail or ""):match("^From ")
end

-- Saved guides can contain an estimated cross-zone walk with no trail. When
-- the player is actually at a known master, compare an ordinary, affordable
-- direct flight from here with walking from here. Keep the choice manual.
local function nearbyFlight(self, step, checkingMenu)
  if not self.DirectFlights or not self.FlightLandings or not QuestRelayDB or not ordinaryWalk(step)
      or self:IsBrowsing() or value(IsInInstance)
      or value(UnitIsDeadOrGhost, "player") or value(UnitAffectingCombat, "player") or value(UnitOnTaxi, "player") then return end
  -- A guide with a verified mount or travel spell already credits the faster ground leg.
  if step.detail:find("Ride the outdoor stretch", 1, true) or step.detail:find(" on the outdoor approach.", 1, true) then return end
  local key = self:FlightCharacterKey()
  local known = key and QuestRelayDB.flightPointsByCharacter and QuestRelayDB.flightPointsByCharacter[key]
  local money = value(GetMoney)
  local faction = value(UnitFactionGroup, "player")
  local mask = faction == "Horde" and 2 or faction == "Alliance" and 1
  if not known or not integer(money) or not mask then return end
  local zoneName, _, _, zone = self:PlayerPos()
  if not zone or zone == step.zone then return end
  local pc, pn, pw = self:PlayerWorldPos()
  if type(step.x) ~= "number" or type(step.y) ~= "number" then return end
  local tc, tn, tw = self:WorldPos(self:MapForZone(step.zoneName, step.zone), step.x/100, step.y/100)
  if pc ~= tc or not pn or not pw or not tn or not tw then return end
  local speed = 7
  if GetUnitSpeed then
    local ok, _, run = pcall(GetUnitSpeed, "player")
    if ok and not (issecretvalue and issecretvalue(run)) and type(run) == "number" then speed = math.max(speed, run) end
  end
  local pace = speed * 60
  local taxiSpeed
  local best = distance(pn, pw, tn, tw) / pace + .3
  local connections = QuestRelayDB.flightConnectionsByCharacter and QuestRelayDB.flightConnectionsByCharacter[key] or {}
  local function learned(id, station)
    return station and (station.faction == mask or station.faction == 3) and (known[id] or known[station.name])
  end
  local bestFrom, bestTo
  for from, station in pairs(self.FlightLandings) do
    if station.zone == zone and learned(from, station) and self.DirectFlights[from] then
      local fc, fn, fw = self:WorldPos(station.mapID, station.x/100, station.y/100)
      local approach = fc == pc and fn and fw and distance(pn, pw, fn, fw)
      if approach and approach <= 150 then
        for to, flight in pairs(self.DirectFlights[from]) do
          local landing = self.FlightLandings[to]
          local byId, byName = connections[from] or {}, connections[station.name] or {}
          local menu = self.checkedShortcutMenu
          if landing and landing.zone == step.zone and learned(to, landing)
              and not (byId[to] or byId[landing.name] or byName[to] or byName[landing.name])
              and (checkingMenu or not menu or menu.step ~= step or menu.from ~= from or menu.allowed == to)
              and money >= flight.fare then
            local lc, ln, lw = self:WorldPos(landing.mapID, landing.x/100, landing.y/100)
            if lc == tc and ln and lw then
              taxiSpeed = taxiSpeed or (self:ProfileFrequentFlierRank() == 1 and 1.2 or 1)
              local minutes = math.max(.3, approach / pace) + 1 + flight.minutes / taxiSpeed + math.max(.3, distance(ln, lw, tn, tw) / pace)
              if minutes < best then best, bestFrom, bestTo = minutes, from, to end
            end
          end
        end
      end
    end
  end
  if bestFrom and not self:HasActiveTravelRestriction() then
    local index = self:StepIndex(step.id)
    local previous = index and self:Steps()[index - 1]
    if not (previous and previous.arrivalPath) then return bestFrom, bestTo, zoneName end
  end
end

local function atShortcutLanding(self, flight)
  if flight.to then return self:IsNear(self.FlightLandings[flight.to], 80) end
  -- A UI reload in flight loses the departure hint. Wait for a real
  -- position at a destination-zone master before finding the onward trail.
  local _, x, y, zone = self:PlayerPos()
  if not x or not y or not zone then return end
  if zone == flight.step.zone then
    for _, station in pairs(self.FlightLandings) do
      if station.zone == zone and self:IsNear(station, 80) then return true, true end
    end
  end
  return false, true
end

function QuestRelay:UpdateTravelShortcut(step)
  if self.checkedShortcutMenu and self.checkedShortcutMenu.step ~= step then self.checkedShortcutMenu = nil end
  local old = self.nearbyFlight
  local from, to, zoneName = nearbyFlight(self, step)
  if old and old.step == step and old.from == from and old.to == to then return end
  local onTaxi = value(UnitOnTaxi, "player")
  if onTaxi and self.FlightLandings and ordinaryWalk(step) and not self:IsBrowsing() and not self.shortcutLanding then
    self.shortcutLanding = {step=step, to=old and old.step == step and old.to or nil}
  end
  if old then
    self.nearbyFlight, self.rejoinJob, self.walkNavigation = nil, nil, nil
  end
  local landed = self.shortcutLanding
  if landed and (landed.step ~= step or self:IsBrowsing()) then
    self.shortcutLanding = nil
  elseif landed and not onTaxi and not value(UnitIsDeadOrGhost, "player") then
    -- Position can be unavailable briefly when control returns. Use the
    -- first real landing sample, and never follow a flight taken elsewhere.
    local near, positioned = atShortcutLanding(self, landed)
    if positioned then
      self.shortcutLanding = nil
      if near and self.RejoinRoute then self:RejoinRoute(true) end
    end
  end
  if from then
    local station, landing = self.FlightLandings[from], self.FlightLandings[to]
    local place = station.name:match("^[^,]+")
    local destination = landing.name:match("^[^,]+")
    self.nearbyFlight = {step=step, from=from, to=to, card={id=step.id, kind="fly", zone=station.zone, zoneName=zoneName,
      mapID=station.mapID, x=station.x, y=station.y, flightTo=to, title="Fly to " .. destination,
      detail="Speak to " .. (station.npcName or "the flight master") .. " at " .. place .. " · Optional flight to " .. destination .. ", then continue on foot."}}
    if self.RejoinRoute then self:RejoinRoute(true) end
  end
  if old or from then self:RefreshAll() end
end

function QuestRelay:CheckShortcutMenu(step, nodes, current)
  if not step or step.kind ~= "travel" or not current or not current.native then return end
  local from, to = nearbyFlight(self, step, true)
  if from and (current.id == from or (not current.id and current.name == self.FlightLandings[from].name)) then
    local shortName = self.FlightLandings[to].name:match("^[^,]+")
    local slot = self:FlightSlot({flightTo=to, title="Fly to "..shortName}, nodes)
    local fare = slot and value(TaxiNodeCost, slot)
    local balance = value(GetMoney)
    local direct = slot and value(GetNumRoutes, slot) == 1 and value(TaxiGetNodeSlot, slot, 1, true) == current.slot
      and value(TaxiGetNodeSlot, slot, 1, false) == slot
    -- Only this destination was checked against the live menu. If it fails,
    -- keep walking until a fresh menu can establish a direct, affordable ride.
    local affordable = integer(fare) and integer(balance) and balance >= fare
    self.checkedShortcutMenu = {step=step, from=from, allowed=direct and affordable and to}
  end
  self:UpdateTravelShortcut(step)
end
