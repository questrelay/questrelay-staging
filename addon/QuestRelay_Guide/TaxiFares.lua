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

local function flierRank()
  return committedRank("LEGACY_TREE_ADVENTURE_ID", 110300, 1225490, 1)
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
  local ok, rank = pcall(flierRank)
  QuestRelayDB.taxiMenus = QuestRelayDB.taxiMenus or {}
  -- A newly opened menu supersedes an older reading, even if it is unreadable.
  local prior = QuestRelayDB.taxiMenus[guid]
  QuestRelayDB.taxiMenus[guid] = nil
  if not master or not integer(standing) or standing < 4 or standing > 8 or not ok or rank == nil then return prior ~= nil end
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
  if menu and menu.build == 71139 and menu.playerGuid == guid and integer(menu.flierRank) and value(flierRank) == menu.flierRank then return menu end
end
