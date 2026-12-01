-- Wayfarer guide addon: core data and progress.
-- Works with the Forever client (1.15/1.16) and Classic-era interfaces.

WFR = WFR or {}
WFR.VERSION = "0.0.1"

WFR.KIND_COLORS = {
  travel = "6ea8fe",
  accept = "e3bc64",
  kill = "ff776c",
  collect = "5ad19a",
  use = "b197fc",
  explore = "6ea8fe",
  talk = "5ad19a",
  turnin = "e3bc64",
  dungeon = "b197fc",
  grind = "ff776c",
  train = "6ea8fe",
  profession = "5ad19a",
  reputation = "e3bc64",
  note = "e3bc64",
}

WFR.DEFAULT_DB = {
  active = nil,
  activeByCharacter = {},
  progress = {},
  imported = {},
  settings = {
    point = { "CENTER", "UIParent", "CENTER", 260, 80 },
    scale = 1,
    minimal = false,
    compass = true,
    compassPoint = { "TOP", "UIParent", "TOP", 0, -24 },
    compassScale = 1,
    hideTracker = true,
    showMinimap = true,
    mapRoute = true,
    mapPins = true,
    npcMarkers = true,
    locked = false,
    autoShow = true,
    autoFly = true,
    autoAccept = true,
    autoTurnIn = true,
    autoSellJunk = true,
    autoReward = true,
    autoUpgrade = true,
    gearTooltips = true,
    gearAttributes = false,
    gearHitCap = false,
    warriorSpec = "arms",
    specByClass = {},
    pawnScales = {},
    weightsBySpec = {},
    minimapAngle = 45,
  },
}

local function copyDefaults(target, defaults)
  for key, value in pairs(defaults) do
    if type(value) == "table" then
      if type(target[key]) ~= "table" then target[key] = {} end
      copyDefaults(target[key], value)
    elseif target[key] == nil then
      target[key] = value
    end
  end
end

function WFR:InitDB()
  WayfarerDB = WayfarerDB or {}
  copyDefaults(WayfarerDB, self.DEFAULT_DB)
  WayfarerDB.imported = WayfarerDB.imported or {}
  WayfarerDB.progress = WayfarerDB.progress or {}
  WayfarerDB.activeByCharacter = WayfarerDB.activeByCharacter or {}
end

function WFR:Settings()
  return WayfarerDB.settings
end

function WFR:GuideKeys()
  local keys = {}
  for name in pairs(WayfarerDB.imported or {}) do keys[#keys + 1] = name end
  for name in pairs(WayfarerGuides or {}) do
    local found = false
    for _, existing in ipairs(keys) do if existing == name then found = true break end end
    if not found then keys[#keys + 1] = name end
  end
  table.sort(keys)
  return keys
end

function WFR:CharacterKey()
  local name = UnitName and UnitName("player")
  if not name or name == "" then return nil end
  local realm = GetRealmName and GetRealmName() or ""
  return name .. "-" .. realm
end

function WFR:GuideCharacterKey(guide)
  local character = guide and guide.character
  if not character or not character.name or character.name == "" then return nil end
  return character.name .. "-" .. (character.realm or "")
end

function WFR:GuideMatchesPlayer(guide)
  local character = guide and guide.character
  -- Guides without character information (older imports) stay usable everywhere.
  if not character or not character.name or character.name == "" then return true end
  local name = UnitName and UnitName("player")
  if not name or name ~= character.name then return false end
  local realm = GetRealmName and GetRealmName() or ""
  local guideRealm = character.realm or ""
  return guideRealm == "" or guideRealm == realm
end

function WFR:GetGuide()
  if not WayfarerDB then return nil end
  local playerKey = self:CharacterKey()

  local function find(name)
    if not name then return nil end
    local guide = WayfarerDB.imported[name] or (WayfarerGuides and WayfarerGuides[name])
    if guide and self:GuideMatchesPlayer(guide) then return guide end
    return nil
  end

  -- A manual /way use choice wins for this character.
  local guide = find(playerKey and WayfarerDB.activeByCharacter[playerKey])
  if guide then return guide end

  -- Then the app's active guide, when it belongs to this character.
  guide = find(WayfarerActive)
  if guide then return guide end

  -- Otherwise pick the guide written for this character.
  local keys = self:GuideKeys()
  for _, name in ipairs(keys) do
    local candidate = WayfarerDB.imported[name] or (WayfarerGuides and WayfarerGuides[name])
    if candidate and self:GuideCharacterKey(candidate) ~= nil and self:GuideMatchesPlayer(candidate) then
      return candidate
    end
  end

  -- Finally, a guide without character data (older imports) stays usable everywhere.
  for _, name in ipairs(keys) do
    local candidate = WayfarerDB.imported[name] or (WayfarerGuides and WayfarerGuides[name])
    if candidate and self:GuideCharacterKey(candidate) == nil then
      return candidate
    end
  end
  return nil
end

function WFR:GuideKey(guide)
  if not guide then return nil end
  return guide.id or guide.name
end

function WFR:State()
  local guide = self:GetGuide()
  local key = self:GuideKey(guide)
  if not key then return nil end
  local progress = WayfarerDB.progress[key]
  if not progress then
    progress = { done = {}, current = nil, started = time() }
    WayfarerDB.progress[key] = progress
  end
  progress.done = progress.done or {}
  if progress.browsing == nil then progress.browsing = false end
  return progress
end

function WFR:Steps()
  local guide = self:GetGuide()
  return guide and guide.steps or {}
end

function WFR:StepIndex(stepId)
  if not stepId then return nil end
  local steps = self:Steps()
  for index, step in ipairs(steps) do
    if step.id == stepId then return index end
  end
  return nil
end

function WFR:StepById(stepId)
  local index = self:StepIndex(stepId)
  return index and self:Steps()[index] or nil
end

function WFR:IsDone(stepId)
  local state = self:State()
  return state and state.done[stepId] == true or false
end

function WFR:FirstUndone()
  local steps = self:Steps()
  for _, step in ipairs(steps) do
    if not self:IsDone(step.id) then return step end
  end
  return nil
end

function WFR:CurrentStep()
  local state = self:State()
  if not state then return nil end
  local step = state.current and self:StepById(state.current)
  -- Prev/Next can browse completed steps; the normal route skips them.
  if step and (state.browsing or not self:IsDone(step.id)) then return step end
  step = self:FirstUndone()
  state.current = step and step.id or nil
  state.browsing = false
  return step
end

function WFR:IsBrowsing()
  local state = self:State()
  return state and state.browsing == true or false
end

function WFR:ResumeProgress()
  local state = self:State()
  if state then state.browsing = false end
end

function WFR:NextSteps(count)
  local steps = self:Steps()
  local current = self:CurrentStep()
  local start = current and (self:StepIndex(current.id) or 0) or 0
  local out = {}
  for index = start + 1, #steps do
    if not self:IsDone(steps[index].id) then
      out[#out + 1] = steps[index]
      if #out >= (count or 3) then break end
    end
  end
  return out
end

function WFR:Progress()
  local steps = self:Steps()
  local state = self:State()
  if not state then return 0, #steps end
  local done = 0
  for _, step in ipairs(steps) do
    if state.done[step.id] == true then done = done + 1 end
  end
  return done, #steps
end

function WFR:MarkDone(stepId, silent)
  local state = self:State()
  local step = stepId and self:StepById(stepId) or self:CurrentStep()
  if not state or not step then return end
  state.done[step.id] = true
  state.browsing = false
  local nextStep = self:FirstUndone()
  state.current = nextStep and nextStep.id or nil
  self:RefreshAll()
  if not silent then
    self:Print("Step done: " .. (step.title or step.id))
  end
  if self.OnProgressChanged then self:OnProgressChanged() end
end

function WFR:Unmark(stepId)
  local state = self:State()
  if not state or not stepId then return end
  state.done[stepId] = nil
  state.current = stepId
  self:RefreshAll()
  if self.OnProgressChanged then self.OnProgressChanged() end
end

function WFR:SetCurrent(stepId, browsing)
  local state = self:State()
  if not state or not self:StepById(stepId) then return end
  state.current = stepId
  -- Prev/Next and clicking a step are deliberate navigation: keep the chosen step
  -- even when it is already marked done.
  state.browsing = browsing == true
  self:RefreshAll()
end

function WFR:Next()
  local steps = self:Steps()
  local current = self:CurrentStep()
  if not current then return end
  local index = self:StepIndex(current.id)
  if index and index < #steps then
    local nextStep = steps[index + 1]
    -- Walk through completed steps while browsing, but resume normal progress as soon
    -- as the next step is still unfinished.
    self:SetCurrent(nextStep.id, self:IsDone(nextStep.id))
  end
end

function WFR:Prev()
  local steps = self:Steps()
  local current = self:CurrentStep()
  if not current then return end
  local index = self:StepIndex(current.id)
  if index and index > 1 then
    self:SetCurrent(steps[index - 1].id, true)
  end
end

function WFR:GuideName()
  local guide = self:GetGuide()
  return guide and guide.name or "No guide"
end

function WFR:CompleteQuestSteps(questId)
  if not questId then return end
  local state = self:State()
  if not state then return end
  local changed = false
  for _, step in ipairs(self:Steps()) do
    if step.quest == questId and not state.done[step.id] then
      state.done[step.id] = true
      changed = true
    end
  end
  if changed then
    local nextStep = self:FirstUndone()
    state.current = nextStep and nextStep.id or nil
    self:RefreshAll()
    if self.OnProgressChanged then self.OnProgressChanged() end
  end
end

function WFR:MarkAccept(questId)
  if not questId then return end
  local current = self:CurrentStep()
  if current and current.kind == "accept" and current.quest == questId then
    self:MarkDone(current.id, true)
    return
  end
  -- The guide may already be ahead of the player: mark the matching accept step.
  local state = self:State()
  if not state then return end
  local changed = false
  for _, step in ipairs(self:Steps()) do
    if step.kind == "accept" and step.quest == questId and not state.done[step.id] then
      state.done[step.id] = true
      changed = true
      break
    end
  end
  if changed then
    local nextStep = self:FirstUndone()
    state.current = nextStep and nextStep.id or nil
    self:RefreshAll()
    if self.OnProgressChanged then self.OnProgressChanged() end
  end
end

function WFR:QuestNameFor(questId)
  if not questId then return nil end
  for _, step in ipairs(self:Steps()) do
    if step.quest == questId and step.questName and step.questName ~= "" then
      return step.questName
    end
  end
  return nil
end

function WFR:PlayerPos()
  -- GetRealZoneText gives the parent zone the guides use ("Durotar"); GetZoneText can
  -- return a subzone ("Valley of Trials") inside it.
  local realZone = GetRealZoneText and GetRealZoneText()
  local zoneName = (realZone and realZone ~= "" and realZone)
    or (GetZoneText and GetZoneText())
    or "Unknown"
  local x, y
  local function usable(px, py)
    return px and py and (px ~= 0 or py ~= 0)
  end
  if C_Map and C_Map.GetBestMapForUnit and C_Map.GetPlayerMapPosition then
    local map = C_Map.GetBestMapForUnit("player")
    if map then
      local ok, pos = pcall(C_Map.GetPlayerMapPosition, map, "player")
      if ok and pos then
        if pos.GetXY then
          local px, py = pos:GetXY()
          if usable(px, py) then x, y = px, py end
        elseif usable(pos.x, pos.y) then
          -- Some builds return a plain { x, y } table instead of a vector.
          x, y = pos.x, pos.y
        end
      end
    end
  end
  if not x and GetPlayerMapPosition then
    local ok, px, py = pcall(GetPlayerMapPosition, "player")
    if ok and usable(px, py) then x, y = px, py end
  end
  -- 0,0 is the map corner, not a real position: report "unknown" so callers can fall
  -- back to the zone centre.
  if not x or not y then
    return zoneName, nil, nil
  end
  return zoneName, x * 100, y * 100
end

-- The quest log through the API this client actually populates. Forever and retail
-- expose C_QuestLog; older builds only have the QuestLog table and the globals.
function WFR:QuestLogCount()
  if C_QuestLog and C_QuestLog.GetNumQuestLogEntries then
    local ok, count = pcall(C_QuestLog.GetNumQuestLogEntries)
    if ok and type(count) == "number" then return count end
  end
  if QuestLog and QuestLog.GetNumQuestLogEntries then
    local ok, count = pcall(QuestLog.GetNumQuestLogEntries)
    if ok and type(count) == "number" then return count end
  end
  if GetNumQuestLogEntries then
    local ok, count = pcall(GetNumQuestLogEntries)
    if ok and type(count) == "number" then return count end
  end
  return 0
end

function WFR:QuestLogInfo(index)
  if C_QuestLog and C_QuestLog.GetInfo then
    local ok, info = pcall(C_QuestLog.GetInfo, index)
    if ok and type(info) == "table" and info.title then
      info.questID = info.questID or info.questId
      if info.questID == 0 then info.questID = nil end
      return info
    end
  end
  if QuestLog and QuestLog.GetInfo then
    local ok, info = pcall(QuestLog.GetInfo, index)
    if ok and type(info) == "table" and info.title then
      info.questID = info.questID or info.questId
      if info.questID == 0 then info.questID = nil end
      return info
    end
  end
  if GetQuestLogTitle then
    local ok, title, level, tag, group, isHeader, isCollapsed, isComplete, frequency, questID =
      pcall(GetQuestLogTitle, index)
    if ok and title then
      if questID == 0 then questID = nil end
      return {
        title = title,
        level = level,
        isHeader = isHeader,
        isComplete = isComplete,
        questID = questID,
      }
    end
  end
  return nil
end

function WFR:QuestLogEntry(title)
  if not title then return nil end
  for index = 1, self:QuestLogCount() do
    local info = self:QuestLogInfo(index)
    if info and not info.isHeader and info.title == title then
      return info, index
    end
  end
  return nil
end

function WFR:QuestLogIndex(title)
  local _, index = self:QuestLogEntry(title)
  return index
end

local function objectiveRow(index, text, finished, have, need)
  have, need = tonumber(have), tonumber(need)
  -- Automation also reads done. Keep its client-supplied completion rules;
  -- counts recovered from display text are for the tracker only.
  local done = finished
  if done == nil then done = need and need > 0 and (have or 0) >= need end
  local current, required = text:match("(%d+)%s*/%s*(%d+)")
  have = have or tonumber(current)
  if not need or need <= 0 then need = tonumber(required) end
  local label = text:gsub("^%s*%d+%s*/%s*%d+[%s:]*", ""):gsub("[%s:]*%d+%s*/%s*%d+%s*$", "")
  label = label:match("^%s*(.-)%s*$")
  return { index = index, text = text, label = label, done = done and true or false, have = have, need = need }
end

-- Keep the client's slot even when another row has empty or hidden text.
function WFR:QuestObjectives(questId, logIndex)
  local out = {}
  local function add(objectives)
    for index, objective in ipairs(objectives or {}) do
      local text = objective.text
      if text and text ~= "" then
        out[#out + 1] = objectiveRow(index, text, objective.finished, objective.numFulfilled, objective.numRequired)
      end
    end
  end
  if C_QuestLog and C_QuestLog.GetQuestObjectives and questId and questId > 0 then
    local ok, objectives = pcall(C_QuestLog.GetQuestObjectives, questId)
    if ok and type(objectives) == "table" then add(objectives) end
  end
  if #out == 0 and QuestLog and QuestLog.GetQuestObjectives and questId and questId > 0 then
    local ok, objectives = pcall(QuestLog.GetQuestObjectives, questId)
    if ok and type(objectives) == "table" then add(objectives) end
  end
  if #out == 0 and logIndex and GetNumQuestLeaderBoards and GetQuestLogLeaderBoard then
    local count = GetNumQuestLeaderBoards(logIndex) or 0
    for objectiveIndex = 1, count do
      local text, _, finished = GetQuestLogLeaderBoard(objectiveIndex, logIndex)
      if text and text ~= "" then
        out[#out + 1] = objectiveRow(objectiveIndex, text, finished)
      end
    end
  end
  return out
end

-- Link each quest to its live log entry. Old guides name the rest of a batch
-- in "For A and B"; new guides identify every contributing quest by ID.
function WFR:StepQuestEntries(step)
  local entries = {}
  if not step then return entries end
  local primary
  if step.questName and step.questName ~= "" then
    primary = { name = step.questName, id = step.quest }
    entries[1] = primary
  end
  local wanted = {}
  for _, ref in ipairs(step.objectives or {}) do wanted[ref.quest] = true end
  local batch = (step.detail or ""):match("^For (.-) ·") or (step.detail or ""):match("^For (.+)$")
  batch = batch and (" and " .. batch:lower() .. " and ")
  for index = 1, self:QuestLogCount() do
    local info = self:QuestLogInfo(index)
    if info and not info.isHeader and info.title then
      local id = info.questID
      local sameQuest = primary and ((id and id == primary.id) or
        ((not id or not primary.id or primary.id == 0) and info.title == primary.name))
      if sameQuest then
        primary.id = id or primary.id
        primary.logIndex = index
      elseif wanted[id] or (not step.objectives and batch and batch:find(" and " .. info.title:lower() .. " and ", 1, true)) then
        entries[#entries + 1] = { id = id, name = info.title, logIndex = index }
      end
    end
  end
  return entries
end

local actionKinds = { kill = true, collect = true, use = true, talk = true, explore = true }

local function words(text)
  return (text or ""):lower():gsub("[%p%s]+", " "):match("^%s*(.-)%s*$")
end

local function targetName(objective)
  return words(objective.label):gsub(" slain$", ""):gsub(" killed$", "")
end

-- Old exports have no target identity. Matching a single word in two
-- coyote objectives cannot tell us which counter belongs to this stop.
local function targetInTitle(title, objective)
  local label = targetName(objective)
  if label == "" then return nil end
  local first, last = title:find(" " .. label .. " ", 1, true)
  if first then return first, last end
end

local function selectedObjectives(refs, questID, objectives)
  local selected = {}
  local useTitle = refs == nil
  for _, ref in ipairs(refs or {}) do
    if ref.quest == questID then
      if ref.name and ref.name ~= "" then
        -- Catalog order can differ from the live leaderboard. Only a unique
        -- target name identifies the right line in that case.
        local target, found = words(ref.name), nil
        for _, objective in ipairs(objectives) do
          if targetName(objective) == target then
            if found then found = nil break end
            found = objective
          end
        end
        if found then selected[found.index] = true end
      else
        useTitle = true
        if #objectives == 1 and objectives[1].index == ref.index then selected[ref.index] = true end
      end
    end
  end
  return selected, useTitle
end

-- Focus only the objectives this instruction advances. Other live quest
-- rows belong in Details. Keep each shared objective attached to its quest.
function WFR:StepObjectives(step)
  local focused, other = {}, {}
  if not step then return focused, other, {} end
  local quests = self:StepQuestEntries(step)
  local rows = {}
  local title = " " .. words(step.title) .. " "
  for _, quest in ipairs(quests) do
    if quest.logIndex then
      local objectives = self:QuestObjectives(quest.id, quest.logIndex)
      local selected, useTitle
      if actionKinds[step.kind] then
        selected, useTitle = selectedObjectives(step.objectives, quest.id, objectives)
      end
      for _, objective in ipairs(objectives) do
        local row = { quest = quest, objective = objective }
        rows[#rows + 1] = row
        if selected and selected[objective.index] then
          row.focused = true
        elseif useTitle then
          row.first, row.last = targetInTitle(title, objective)
          row.focused = row.first ~= nil
        end
      end
    end
  end
  if not step.objectives and actionKinds[step.kind] and #quests == 1 and #rows == 1 then
    rows[1].focused = true
  end
  for _, row in ipairs(rows) do
    if row.first then
      for _, match in ipairs(rows) do
        if match.first and match.first <= row.first and match.last >= row.last
            and (match.first < row.first or match.last > row.last) then
          row.focused = false
          break
        end
      end
    end
  end
  for _, row in ipairs(rows) do
    local list = row.focused and focused or other
    list[#list + 1] = row
  end
  return focused, other, quests
end

function WFR:ObjectiveProgressText(step)
  if not step or not actionKinds[step.kind] then return nil end
  local parts = {}
  for _, entry in ipairs(self:StepObjectives(step)) do
    local objective = entry.objective
    if objective.have ~= nil and objective.need and objective.need > 0 then
      parts[#parts + 1] = string.format("%d/%d %s", objective.have, objective.need, objective.label)
    end
  end
  if #parts > 0 then return table.concat(parts, " · ") end
end

-- Every map name the client knows → its map id, built once. Walks the two continents and
-- all their descendants so a step's zone resolves even while the player stands elsewhere.
function WFR:MapIndex()
  if self.mapIndex then return self.mapIndex end
  local index = {}
  self.mapIndex = index
  if not (C_Map and C_Map.GetMapChildrenInfo and C_Map.GetMapInfo) then return index end
  local seen = {}
  local function add(mapID)
    if not mapID or mapID == 0 or seen[mapID] then return end
    seen[mapID] = true
    local info = C_Map.GetMapInfo(mapID)
    if info and info.name and not index[info.name] then index[info.name] = mapID end
  end
  add(947)
  for _, continent in ipairs({ 1414, 1415 }) do
    add(continent)
    for _, child in ipairs(C_Map.GetMapChildrenInfo(continent, nil, true) or {}) do
      add(child.mapID)
    end
  end
  local map = C_Map.GetBestMapForUnit and C_Map.GetBestMapForUnit("player")
  for _ = 1, 8 do
    if not map or map == 0 then break end
    add(map)
    local info = C_Map.GetMapInfo(map)
    map = info and info.parentMapID
  end
  return index
end

function WFR:MapForZone(zoneName)
  if not zoneName then return nil end
  return self:MapIndex()[zoneName]
end

-- A map point (0-1) as continent-wide world coordinates: continent, north, west (yards).
function WFR:WorldPos(map, x, y)
  if not map or not x or not y then return nil end
  if not (C_Map and C_Map.GetWorldPosFromMapPos and CreateVector2D) then return nil end
  local ok, continent, pos = pcall(C_Map.GetWorldPosFromMapPos, map, CreateVector2D(x, y))
  if not ok or not continent or not pos then return nil end
  local north, west = pos:GetXY()
  if not north or not west then return nil end
  return continent, north, west
end

-- The player's own world position: continent, north, west (yards).
function WFR:PlayerWorldPos()
  local map = C_Map and C_Map.GetBestMapForUnit and C_Map.GetBestMapForUnit("player")
  if not map then return nil end
  local ok, pos = pcall(C_Map.GetPlayerMapPosition, map, "player")
  if not ok or not pos then return nil end
  local x, y
  if pos.GetXY then x, y = pos:GetXY() else x, y = pos.x, pos.y end
  if not x or not y or (x == 0 and y == 0) then return nil end
  return self:WorldPos(map, x, y)
end

function WFR:DistanceTo(step)
  if not step then return nil end
  local _, distance = self:BearingTo(step)
  return distance
end

function WFR:IsNear(step, yards)
  local distance = self:DistanceTo(step)
  return distance ~= nil and distance <= (yards or 35), distance
end

function WFR:Print(message)
  DEFAULT_CHAT_FRAME:AddMessage("|cffe3bc64Wayfarer|r " .. tostring(message))
end

function WFR:FormatDistance(distance)
  if not distance then return "Position unavailable" end
  return string.format("%d yd", math.floor(distance + 0.5))
end

function WFR:RefreshAll()
  if self.InvalidateNpcMarkers then self:InvalidateNpcMarkers() end
  if self.RefreshUI then self:RefreshUI() end
  if self.RefreshCompass then self:RefreshCompass() end
  if self.RefreshMapPins then self:RefreshMapPins() end
  if self.RefreshNpcMarkers then self:RefreshNpcMarkers() end
end

-- Prints what the compass sees, for when the arrow does not point anywhere.
function WFR:PrintDebug()
  local function safe(value)
    local ok, text = pcall(tostring, value)
    return ok and text or "<unreadable>"
  end
  local map
  local okMap, value = pcall(function()
    return C_Map and C_Map.GetBestMapForUnit and C_Map.GetBestMapForUnit("player")
  end)
  if okMap then map = value end
  self:Print("zone = " .. safe(GetZoneText and GetZoneText())
    .. "   realZone = " .. safe(GetRealZoneText and GetRealZoneText())
    .. "   subZone = " .. safe(GetSubZoneText and GetSubZoneText()))
  self:Print("map = " .. safe(map))
  if C_Map and C_Map.GetPlayerMapPosition and map then
    local ok, pos = pcall(C_Map.GetPlayerMapPosition, map, "player")
    self:Print("position call ok = " .. tostring(ok) .. ", pos = " .. safe(pos))
    if ok and pos then
      if pos.GetXY then
        local px, py = pos:GetXY()
        self:Print("GetXY = " .. safe(px) .. ", " .. safe(py))
      end
      self:Print("fields x/y = " .. safe(pos.x) .. ", " .. safe(pos.y))
    end
  end
  local zoneName, x, y = self:PlayerPos()
  self:Print("PlayerPos = " .. safe(zoneName) .. "  " .. safe(x) .. ", " .. safe(y))
  local step = self:CurrentStep()
  if step then
    self:Print("step = " .. safe(step.title) .. "  zone = " .. safe(step.zoneName)
      .. "  x,y = " .. safe(step.x) .. ", " .. safe(step.y))
    self:Print("step zone map = " .. safe(self:MapForZone(step.zoneName)))
    local pc, pn, pw = self:PlayerWorldPos()
    self:Print("player world = " .. safe(pc) .. "  north " .. safe(pn) .. "  west " .. safe(pw))
    local turn, distance, bearing = self:BearingTo(step)
    self:Print("turn = " .. safe(turn) .. "  distance = " .. safe(distance) .. "  bearing = " .. safe(bearing))
  else
    self:Print("no current step")
  end
  if self.CompassArrow then
    self:Print("arrow texture = " .. safe(self.CompassArrow.GetTexture and self.CompassArrow:GetTexture())
      .. "  shown = " .. tostring(self.CompassArrow:IsShown())
      .. "  alpha = " .. safe(self.CompassArrow:GetAlpha()))
  end
  if self.Compass then
    self:Print("compass shown = " .. tostring(self.Compass:IsShown()))
  end
end

function WFR:ResetProgress()
  local state = self:State()
  if not state then return end
  state.done = {}
  state.current = nil
  state.started = time()
  self:RefreshAll()
  self:Print("Progress reset.")
end

function WFR:RememberPosition(frame, key)
  local point, _, relativePoint, x, y = frame:GetPoint(1)
  -- SavedVariables cannot hold frame references: always anchor to UIParent.
  WayfarerDB.settings[key] = { point, "UIParent", relativePoint, x, y }
end

function WFR:RestorePosition(frame, key)
  local saved = WayfarerDB.settings[key]
  if saved and saved[1] then
    frame:ClearAllPoints()
    frame:SetPoint(saved[1], UIParent, saved[3] or saved[1], saved[4] or 0, saved[5] or 0)
  end
end
