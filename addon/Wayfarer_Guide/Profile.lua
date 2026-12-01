-- Wayfarer guide addon: character profile export.
-- The app reads WayfarerProfileJSON from SavedVariables.

local RACE_IDS = {
  Human = 1, Orc = 2, Dwarf = 3, ["Night Elf"] = 4, Undead = 5,
  Tauren = 6, Gnome = 7, Troll = 8,
}

local CLASS_IDS = {
  WARRIOR = 1, PALADIN = 2, HUNTER = 3, ROGUE = 4, PRIEST = 5,
  SHAMAN = 7, MAGE = 8, WARLOCK = 9, DRUID = 11,
}

local PROFESSION_NAMES = {
  alchemy = true, blacksmithing = true, enchanting = true, engineering = true,
  herbalism = true, inscription = true, jewelcrafting = true, leatherworking = true,
  mining = true, skinning = true, tailoring = true, cooking = true, fishing = true,
  ["first aid"] = true,
}

local function jsonString(value)
  if value == nil then return "null" end
  value = tostring(value)
  value = value:gsub("\\", "\\\\")
  value = value:gsub('"', '\\"')
  value = value:gsub("\n", "\\n")
  value = value:gsub("\r", "\\r")
  value = value:gsub("\t", "\\t")
  value = value:gsub("[%z\1-\31]", function(c)
    return string.format("\\u%04x", string.byte(c))
  end)
  return '"' .. value .. '"'
end

function WFR:QuestIdByTitle(title)
  if not title or title == "" then return nil end
  if not self.questTitleMap then
    self.questTitleMap = {}
    for _, guide in pairs(WayfarerGuides or {}) do
      for _, step in ipairs(guide.steps or {}) do
        if step.questName and step.quest and step.quest > 0 then
          self.questTitleMap[step.questName] = step.quest
        end
      end
    end
    for _, guide in pairs(WayfarerDB.imported or {}) do
      for _, step in ipairs(guide.steps or {}) do
        if step.questName and step.quest and step.quest > 0 then
          self.questTitleMap[step.questName] = step.quest
        end
      end
    end
  end
  return self.questTitleMap[title]
end

function WFR:RaceID()
  local race, _, raceID = UnitRace("player")
  return raceID or RACE_IDS[race] or 0
end

function WFR:ClassID()
  local _, classFile, classID = UnitClass("player")
  return classID or CLASS_IDS[classFile] or 0
end

function WFR:CompletedQuestIds()
  local out = {}
  local seen = {}

  local function add(id)
    id = tonumber(id)
    if id and id > 0 and not seen[id] then
      seen[id] = true
      out[#out + 1] = id
    end
  end

  -- Forever and retail expose the whole history as a list of quest IDs. This is the
  -- only way to know about quests finished before the addon was installed.
  if C_QuestLog and C_QuestLog.GetAllCompletedQuestIDs then
    local ok, ids = pcall(C_QuestLog.GetAllCompletedQuestIDs)
    if ok and type(ids) == "table" then
      for key, value in pairs(ids) do
        if type(value) == "number" then add(value)
        elseif value and type(key) == "number" then add(key) end
      end
    end
  end

  -- Classic Era fills a table keyed by quest ID; some builds return the table instead.
  if #out == 0 and GetQuestsCompleted then
    local filled = {}
    local ok = pcall(GetQuestsCompleted, filled)
    if ok then
      for id, done in pairs(filled) do
        if done then add(id) end
      end
    end
    if #out == 0 then
      local ok2, value = pcall(GetQuestsCompleted)
      if ok2 and type(value) == "table" then
        for id, done in pairs(value) do
          if done then add(id) end
        end
      end
    end
  end

  -- Quests this addon saw turned in, in case the client exposes no history at all.
  for id in pairs(WayfarerDB.completedQuestIds or {}) do
    add(id)
  end

  table.sort(out)
  return out
end

function WFR:QuestLog()
  local out = {}
  for index = 1, self:QuestLogCount() do
    local info = self:QuestLogInfo(index)
    if info and not info.isHeader and info.title then
      local title = info.title
      local questId = info.questID
      if not questId or questId == 0 then questId = self:QuestIdByTitle(title) end
      local objectives = {}
      for _, objective in ipairs(self:QuestObjectives(questId, index)) do
        objectives[#objectives + 1] = { text = objective.text, done = objective.done }
      end
      out[#out + 1] = {
        title = title,
        questId = questId or self:QuestIdByTitle(title),
        objectives = objectives,
      }
    end
  end
  return out
end

function WFR:Professions()
  local out = {}
  local seen = {}
  local function add(name, rank, maxRank)
    if type(name) ~= "string" or name == "" then return end
    local key = name:lower()
    if seen[key] then return end
    seen[key] = true
    out[#out + 1] = { id = 0, name = name, skill = tonumber(rank) or 0, max = tonumber(maxRank) or 0 }
  end

  -- Forever returns the profession indices as several values, not a table. The
  -- table constructor keeps all of them; some clients return a table instead.
  if GetProfessions and GetProfessionInfo then
    local ok, list = pcall(function() return { GetProfessions() } end)
    if ok and type(list) == "table" then
      if #list == 1 and type(list[1]) == "table" then list = list[1] end
      for _, index in pairs(list) do
        if index ~= nil then
          local infoOk, name, _, rank, maxRank = pcall(GetProfessionInfo, index)
          if infoOk then add(name, rank, maxRank) end
        end
      end
      if #out > 0 then return out end
    end
  end

  -- Older clients only expose the skill lines. Collapsed headers hide their
  -- children from the scan, so expand them first (as the skills UI does).
  if GetNumSkillLines and GetSkillLineInfo and ExpandSkillHeader then
    local okCount, count = pcall(GetNumSkillLines)
    count = okCount and tonumber(count) or 0
    for index = count, 1, -1 do
      local okRow, _, isHeader = pcall(GetSkillLineInfo, index)
      if okRow and isHeader then pcall(ExpandSkillHeader, index) end
    end
  end
  if GetNumSkillLines and GetSkillLineInfo then
    local ok, count = pcall(GetNumSkillLines)
    count = ok and tonumber(count) or 0
    -- Match by the skills pane's own grouping when possible. That keeps the
    -- scan working even if a profession's localized name differs.
    local professionHeader = _G.PROFESSIONS or "Professions"
    local secondaryHeader = _G.SECONDARY_SKILLS or "Secondary Skills"
    local category
    for index = 1, count do
      local infoOk, name, isHeader, _, rank, _, _, maxRank = pcall(GetSkillLineInfo, index)
      local key = type(name) == "string" and name:lower() or nil
      if infoOk then
        if isHeader then
          category = name
        elseif key and (category == professionHeader or category == secondaryHeader or PROFESSION_NAMES[key]) then
          add(name, rank, maxRank)
        end
      end
    end
  end
  return out
end

-- Saved so a failed export can be inspected from the app or the log.
function WFR:SkillDebug()
  local out = { api = {}, lines = {}, professions = {} }
  if GetProfessions then
    local ok, a, b, c, d, e, f = pcall(GetProfessions)
    out.api.professionsOk = ok and true or false
    out.api.professionsValues = { tostring(a), tostring(b), tostring(c), tostring(d), tostring(e), tostring(f) }
  else
    out.api.professionsOk = false
  end
  if GetNumSkillLines and GetSkillLineInfo then
    local ok, count = pcall(GetNumSkillLines)
    count = ok and tonumber(count) or 0
    out.api.skillLineCount = count
    for index = 1, count do
      local rowOk, name, isHeader, isExpanded, rank, _, _, maxRank = pcall(GetSkillLineInfo, index)
      out.lines[#out.lines + 1] = {
        index = index,
        ok = rowOk and true or false,
        name = tostring(name),
        header = isHeader and true or false,
        expanded = isExpanded and true or false,
        rank = tostring(rank),
        max = tostring(maxRank),
      }
    end
  else
    out.api.skillLineCount = 0
  end
  out.professions = self:Professions()
  return out
end

-- The reputation pane's rows. Forever exposes C_Reputation; older clients only the
-- globals. Collapsed headers hide their factions, so they are opened for the read and
-- closed again unless the player has the pane open.
function WFR:Reputations()
  local out = {}
  local countFn, rowFn, expandFn, collapseFn
  if C_Reputation and C_Reputation.GetNumFactions and C_Reputation.GetFactionDataByIndex then
    countFn = function() return C_Reputation.GetNumFactions() end
    rowFn = function(index)
      local ok, data = pcall(C_Reputation.GetFactionDataByIndex, index)
      if not ok or type(data) ~= "table" then return nil end
      return {
        id = data.factionID,
        name = data.name,
        standing = data.reaction,
        value = data.currentStanding,
        min = data.currentReactionThreshold,
        max = data.nextReactionThreshold,
        atWar = data.atWar,
        header = data.isHeader,
        hasRep = data.isHeaderWithRep,
        collapsed = data.isCollapsed,
      }
    end
    expandFn = C_Reputation.ExpandFactionHeader
    collapseFn = C_Reputation.CollapseFactionHeader
  elseif GetNumFactions and GetFactionInfo then
    countFn = function() return GetNumFactions() end
    rowFn = function(index)
      local ok, name, _, standing, barMin, barMax, barValue, atWar, _, header, collapsed, hasRep, _, _, id = pcall(GetFactionInfo, index)
      if not ok or not id then return nil end
      return {
        id = id,
        name = name,
        standing = standing,
        value = barValue,
        min = barMin,
        max = barMax,
        atWar = atWar,
        header = header,
        hasRep = hasRep,
        collapsed = collapsed,
      }
    end
    expandFn = ExpandFactionHeader
    collapseFn = CollapseFactionHeader
  end
  if not countFn then return out end

  local function factionCount()
    local ok, value = pcall(countFn)
    return ok and tonumber(value) or 0
  end

  local panelOpen = _G.ReputationFrame and _G.ReputationFrame:IsVisible()
  local opened = {}
  if expandFn and collapseFn and not panelOpen then
    -- Opening a header changes the row count, so restart the scan after each one.
    for _ = 1, 20 do
      local count = factionCount()
      local expanded = false
      for index = 1, count do
        local row = rowFn(index)
        if row and row.header and row.collapsed then
          local ok = pcall(expandFn, index)
          if ok then
            opened[#opened + 1] = row.name or index
            expanded = true
            break
          end
        end
      end
      if not expanded then break end
    end
  end

  local count = factionCount()
  for index = 1, count do
    local row = rowFn(index)
    if row and row.id and (not row.header or row.hasRep) then
      out[#out + 1] = {
        id = row.id,
        name = row.name or ("Faction " .. tostring(row.id)),
        standing = math.max(1, math.min(8, math.floor(tonumber(row.standing) or 4))),
        value = math.floor(tonumber(row.value) or 0),
        min = math.floor(tonumber(row.min) or 0),
        max = math.floor(tonumber(row.max) or 0),
        atWar = row.atWar and true or false,
      }
    end
  end

  if collapseFn and not panelOpen then
    for openedIndex = #opened, 1, -1 do
      local want = opened[openedIndex]
      local total = factionCount()
      for index = total, 1, -1 do
        local row = rowFn(index)
        if row and row.header and not row.collapsed and row.name == want then
          pcall(collapseFn, index)
          break
        end
      end
    end
  end

  table.sort(out, function(a, b) return a.name < b.name end)
  return out
end

-- The player unit is not populated on the loading and logout screens: UnitLevel reports
-- 1, XP reports 0/0 and the map position is 0,0. Writing a profile then would replace a
-- good one with a level 1 character, so only build it when the unit looks real.
function WFR:PlayerReady()
  if UnitExists and not UnitExists("player") then return false end
  local name = UnitName and UnitName("player")
  if not name or name == "" then return false end
  local level = UnitLevel and UnitLevel("player") or 0
  if not level or level < 1 then return false end
  if level < 60 then
    local xpMax = UnitXPMax and UnitXPMax("player") or 0
    if not xpMax or xpMax <= 0 then return false end
  end
  return true
end

function WFR:BuildProfile()
  local zoneName, x, y = self:PlayerPos()
  local level = UnitLevel("player") or 1
  local xp = UnitXP and UnitXP("player") or 0
  local xpMax = UnitXPMax and UnitXPMax("player") or 0
  local rested = GetXPExhaustion and GetXPExhaustion() or 0
  local hearth = GetBindLocation and GetBindLocation() or nil
  -- A reputation API that misbehaves must not stop the rest of the profile from being
  -- written; the app simply shows no standings until the next sync.
  local okReputations, reputations = pcall(function() return self:Reputations() end)
  if not okReputations or type(reputations) ~= "table" then reputations = {} end
  local profile = {
    name = UnitName("player") or "Character",
    realm = GetRealmName and GetRealmName() or nil,
    race = self:RaceID(),
    class = self:ClassID(),
    level = level,
    xp = xp,
    xpMax = xpMax,
    rested = rested,
    hearth = hearth,
    zone = nil,
    x = x,
    y = y,
    questsDone = self:CompletedQuestIds(),
    questLog = self:QuestLog(),
    professions = self:Professions(),
    reputations = reputations,
    source = "addon",
    updatedAt = date("!%Y-%m-%dT%H:%M:%SZ"),
  }
  -- The app resolves the zone by name when it cannot map the client's zone ID.
  profile.zoneName = zoneName
  return profile
end

function WFR:ProfileJSON()
  local profile = self:BuildProfile()
  local parts = {}
  parts[#parts + 1] = "{"
  parts[#parts + 1] = '"name":' .. jsonString(profile.name) .. ","
  parts[#parts + 1] = '"realm":' .. jsonString(profile.realm) .. ","
  parts[#parts + 1] = '"race":' .. tostring(profile.race or 0) .. ","
  parts[#parts + 1] = '"class":' .. tostring(profile.class or 0) .. ","
  parts[#parts + 1] = '"level":' .. tostring(profile.level or 1) .. ","
  parts[#parts + 1] = '"xp":' .. tostring(profile.xp or 0) .. ","
  parts[#parts + 1] = '"xpMax":' .. tostring(profile.xpMax or 0) .. ","
  parts[#parts + 1] = '"rested":' .. tostring(profile.rested or 0) .. ","
  parts[#parts + 1] = '"zone":null,"zoneName":' .. jsonString(profile.zoneName) .. ","
  -- Unknown position stays null so the app can start from the zone centre instead of
  -- the map corner.
  parts[#parts + 1] = '"x":' .. (profile.x and string.format("%.2f", profile.x) or "null") .. ","
  parts[#parts + 1] = '"y":' .. (profile.y and string.format("%.2f", profile.y) or "null") .. ","
  parts[#parts + 1] = '"hearth":' .. jsonString(profile.hearth) .. ","

  parts[#parts + 1] = '"questsDone":['
  for index, id in ipairs(profile.questsDone) do
    if index > 1 then parts[#parts + 1] = "," end
    parts[#parts + 1] = tostring(id)
  end
  parts[#parts + 1] = "],"

  parts[#parts + 1] = '"questLog":['
  for index, quest in ipairs(profile.questLog) do
    if index > 1 then parts[#parts + 1] = "," end
    parts[#parts + 1] = '{"title":' .. jsonString(quest.title) .. ',"questId":' .. tostring(quest.questId or 0) .. ',"objectives":['
    for objectiveIndex, objective in ipairs(quest.objectives or {}) do
      if objectiveIndex > 1 then parts[#parts + 1] = "," end
      parts[#parts + 1] = '{"text":' .. jsonString(objective.text) .. ',"done":' .. (objective.done and "true" or "false") .. "}"
    end
    parts[#parts + 1] = "]}"
  end
  parts[#parts + 1] = "],"

  parts[#parts + 1] = '"professions":['
  for index, profession in ipairs(profile.professions) do
    if index > 1 then parts[#parts + 1] = "," end
    parts[#parts + 1] = '{"id":' .. tostring(profession.id or 0) .. ',"name":' .. jsonString(profession.name) .. ',"skill":' .. tostring(profession.skill or 0) .. ',"max":' .. tostring(profession.max or 0) .. "}"
  end
  parts[#parts + 1] = "],"

  parts[#parts + 1] = '"reputations":['
  for index, reputation in ipairs(profile.reputations or {}) do
    if index > 1 then parts[#parts + 1] = "," end
    parts[#parts + 1] = '{"id":' .. tostring(reputation.id or 0)
      .. ',"name":' .. jsonString(reputation.name)
      .. ',"standing":' .. tostring(reputation.standing or 4)
      .. ',"value":' .. tostring(reputation.value or 0)
      .. ',"min":' .. tostring(reputation.min or 0)
      .. ',"max":' .. tostring(reputation.max or 0)
      .. ',"atWar":' .. (reputation.atWar and "true" or "false") .. "}"
  end
  parts[#parts + 1] = "],"
  parts[#parts + 1] = '"source":"addon",'
  parts[#parts + 1] = '"updatedAt":' .. jsonString(profile.updatedAt)
  parts[#parts + 1] = "}"
  return table.concat(parts)
end

function WFR:PrintSkillsDebug()
  local debug = self:SkillDebug()
  self:Print("Profession scan:")
  self:Print("GetProfessions ok=" .. tostring(debug.api.professionsOk) .. " values=" .. table.concat(debug.api.professionsValues or {}, ", "))
  self:Print("Skill lines: " .. tostring(debug.api.skillLineCount or 0))
  for _, line in ipairs(debug.lines or {}) do
    self:Print(string.format(" %d: %s%s rank=%s max=%s", line.index, line.name, line.header and " [header]" or "", line.rank, line.max))
  end
  self:Print("Professions(): " .. tostring(#(debug.professions or {})))
  for _, profession in ipairs(debug.professions or {}) do
    self:Print(" - " .. profession.name .. " " .. tostring(profession.skill) .. "/" .. tostring(profession.max))
  end
end

function WFR:UpdateProfile()
  if not self:PlayerReady() then return end
  local ok, value = pcall(function() return self:ProfileJSON() end)
  if ok and value then
    WayfarerProfileJSON = value
    WayfarerProfile = { json = value }
  end
  local debugOk, debug = pcall(function() return self:SkillDebug() end)
  if debugOk then WayfarerSkillsDebug = debug end
end

function WFR:PrintProfile()
  WFR:UpdateProfile()
  local text = WayfarerProfileJSON or ""
  self:Print("Profile JSON follows. Copy it into the app's Addon page, or use the desktop app's automatic sync.")
  local chunk = 220
  for index = 1, #text, chunk do
    DEFAULT_CHAT_FRAME:AddMessage("|cff9dc2ff" .. text:sub(index, index + chunk - 1) .. "|r")
  end
end

function WFR:CreateProfileTicker()
  if self.ProfileTicker then return end
  local ticker = CreateFrame("Frame")
  ticker.elapsed = 0
  ticker:SetScript("OnUpdate", function(self, elapsed)
    self.elapsed = self.elapsed + elapsed
    if self.elapsed >= 60 then
      self.elapsed = 0
      WFR:UpdateProfile()
    end
  end)
  self.ProfileTicker = ticker
end
