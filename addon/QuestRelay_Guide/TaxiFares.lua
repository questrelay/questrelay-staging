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

local flierNode
local function flierRank()
  local tree = Constants and Constants.LegacyConsts and Constants.LegacyConsts.LEGACY_TREE_ADVENTURE_ID
  local api = C_Traits
  if not tree or not api then return end
  local config = value(api.GetConfigIDByTreeID, tree)
  if not integer(config) or value(api.ConfigHasStagedChanges, config) ~= false then return end
  -- 1225490 is Frequent Flier on 71139. Resolve the single entry once. Read
  -- the effective rank again after a reload, unlearning or a config change.
  if not flierNode then
    local nodes = value(api.GetTreeNodes, tree)
    if type(nodes) ~= "table" then return end
    for _, id in ipairs(nodes) do
      local node = value(api.GetNodeInfo, config, id)
      if node and type(node.entryIDs) == "table" and #node.entryIDs == 1 then
        local entry = value(api.GetEntryInfo, config, node.entryIDs[1])
        local def = entry and value(api.GetDefinitionInfo, entry.definitionID)
        if def and def.spellID == 1225490 then flierNode = id; break end
      end
    end
  end
  local node = flierNode and value(api.GetNodeInfo, config, flierNode)
  if node and (node.activeRank == 0 or node.activeRank == 1) then return node.activeRank end
end

local function playerAndBuild()
  local guid = value(UnitGUID, "player")
  if type(guid) ~= "string" or not guid:match("^Player%-%d+%-%x+$") or not GetBuildInfo then return end
  local ok, _, build = pcall(GetBuildInfo)
  if ok and not (issecretvalue and issecretvalue(build)) and tonumber(build) == 71139 then return guid end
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
