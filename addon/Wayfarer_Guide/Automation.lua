-- Wayfarer guide addon: events and automatic progress.

function WFR:CheckCurrentObjectives()
  if self:IsBrowsing() then return end
  local step = self:CurrentStep()
  if not step or not step.quest or not step.questName then return end
  if step.kind == "accept" then
    if self:QuestLogIndex(step.questName) then self:MarkAccept(step.quest) return end
    self:UseQuestStarter(step)
    return
  end
  if step.kind == "turnin" or step.kind == "travel" then return end
  local logIndex = self:QuestLogIndex(step.questName)
  if not logIndex then return end
  local objectives = self:QuestObjectives(step.quest, logIndex)
  if #objectives == 0 then return end
  local allDone = true
  for _, objective in ipairs(objectives) do
    if not objective.done then allDone = false break end
  end
  if allDone then
    -- All objectives are complete: completing the remaining objective steps is
    -- safe and keeps the guide moving until the turn-in.
    local state = self:State()
    if not state then return end
    for _, guideStep in ipairs(self:Steps()) do
      if guideStep.quest == step.quest and (guideStep.kind == "kill" or guideStep.kind == "collect" or guideStep.kind == "use" or guideStep.kind == "talk" or guideStep.kind == "explore") then
        state.done[guideStep.id] = true
      end
    end
    local nextStep = self:FirstUndone()
    state.current = nextStep and nextStep.id or nil
    self:RefreshAll()
    self:Print("Objectives complete: " .. (step.questName or "quest"))
  end
end

function WFR:CheckTravel()
  if self:IsBrowsing() then return end
  local step = self:CurrentStep()
  if not step then return end
  if step.kind == "travel" or step.kind == "transport" then
    local near = self:IsNear(step, 40)
    if near then self:MarkDone(step.id, true) end
  elseif step.kind == "fly" then
    -- Keep the fly step current until the flight is actually taken. AutoFly completes
    -- it when the player opens the flight map at the flight master.
  elseif step.kind == "accept" then
    if step.questName and self:QuestLogIndex(step.questName) then
      self:MarkAccept(step.quest)
    end
  end
end

-- Pick the guide's destination on the flight map. The taxi API differs between builds:
-- C_TaxiMap on Forever, the old TaxiNode functions on older clients.
function WFR:FlightSlot(step)
  if not step then return nil end
  local wantId = tonumber(step.flightTo)
  local wantName = step.title and step.title:match("^Fly to (.+)$") or nil

  if C_TaxiMap and C_TaxiMap.GetAllTaxiNodes and GetTaxiMapID and Enum and Enum.FlightPathState then
    local ok, nodes = pcall(C_TaxiMap.GetAllTaxiNodes, GetTaxiMapID())
    if ok and type(nodes) == "table" then
      local reachable = Enum.FlightPathState.Reachable
      local function usable(node)
        return node.state == reachable
      end
      if wantId and wantId > 0 then
        for _, node in ipairs(nodes) do
          if usable(node) and node.nodeID == wantId then return node.slotIndex end
        end
      end
      if wantName then
        for _, node in ipairs(nodes) do
          if usable(node) and node.name and node.name:find(wantName, 1, true) == 1 then
            return node.slotIndex
          end
        end
      end
    end
  end

  if NumTaxiNodes and TaxiNodeName and TaxiNodeGetType then
    local ok, count = pcall(NumTaxiNodes)
    if ok and type(count) == "number" then
      for slot = 1, count do
        local okType, kind = pcall(TaxiNodeGetType, slot)
        if okType and kind == "REACHABLE" then
          local okName, name = pcall(TaxiNodeName, slot)
          if okName and name and wantName and name:find(wantName, 1, true) == 1 then
            return slot
          end
        end
      end
    end
  end
  return nil
end

function WFR:AutoFly()
  if WayfarerDB.settings.autoFly == false then return end
  if IsShiftKeyDown and IsShiftKeyDown() then return end
  local step = self:CurrentStep()
  if not step or step.kind ~= "fly" then return end
  local slot = self:FlightSlot(step)
  if not slot then return end
  local ok = pcall(TakeTaxiNode, slot)
  if ok then
    self:MarkDone(step.id, true)
    self:Print("Flight taken: " .. (step.title or "next stop") .. ".")
  end
end

-- Binding at an inn completes a "Set hearthstone" step. The older hearthstone-use
-- steps have the same kind, so only the explicit "Set hearthstone" titles count.
function WFR:CheckHearthstoneBound()
  local step = self:CurrentStep()
  if not step or step.kind ~= "hearth" then return end
  if not step.title or not step.title:find("^Set hearthstone") then return end
  self:MarkDone(step.id, true)
  self:Print("Hearthstone bound: " .. (step.title or "step") .. ".")
end

-- Quest automation: guide quests are accepted or turned in in order. Any
-- completed quest is also turned in when its quest frame opens, and a quest
-- whose required items are already in the bags can be accepted even when it
-- is not on the route. Shift skips all of it.
function WFR:WantedQuest(questId)
  if not questId or questId <= 0 then return false end
  local step = self:CurrentStep()
  if not step then return false end
  if step.quest == questId then return true end
  if step.rewards then
    for _, reward in ipairs(step.rewards) do
      if reward.id == questId then return true end
    end
  end
  return false
end

-- True when the data addon knows this quest's item requirements and all are
-- in the bags. Used to accept off-route cloth/book hand-ins without opening
-- every available quest.
function WFR:HasItemsForQuest(questId)
  if not questId then return false end
  local requirements = WayfarerQuestItems and WayfarerQuestItems[questId]
  if not requirements or #requirements == 0 then return false end
  for _, requirement in ipairs(requirements) do
    local itemId = tonumber(requirement[1])
    local count = tonumber(requirement[2]) or 1
    if not itemId then return false end
    local have = 0
    if C_Item and C_Item.GetItemCount then
      local ok, value = pcall(C_Item.GetItemCount, itemId, false, false, false)
      if ok then have = tonumber(value) or 0 end
    end
    if have == 0 and GetItemCount then
      local ok, value = pcall(GetItemCount, itemId, false, false)
      if ok then have = tonumber(value) or 0 end
    end
    if have < count then return false end
  end
  return true
end

-- True when the quest frame's required items are all in the bags.
function WFR:HasRequiredQuestItems(questId)
  if questId and WayfarerQuestItems and WayfarerQuestItems[questId] then
    return self:HasItemsForQuest(questId)
  end
  local count = GetNumQuestItems and GetNumQuestItems() or 0
  if count <= 0 then return false end
  for index = 1, count do
    local link = GetQuestItemLink and GetQuestItemLink("required", index)
    local itemId = link and tonumber(link:match("item:(%d+)"))
    if not itemId then return false end
    local required = 1
    if GetQuestItemInfo then
      local _, _, amount = GetQuestItemInfo("required", index)
      required = tonumber(amount) or 1
    end
    local have = 0
    if C_Item and C_Item.GetItemCount then
      local ok, value = pcall(C_Item.GetItemCount, itemId, false, false, false)
      if ok then have = tonumber(value) or 0 end
    end
    if have == 0 and GetItemCount then
      local ok, value = pcall(GetItemCount, itemId, false, false)
      if ok then have = tonumber(value) or 0 end
    end
    if have < required then return false end
  end
  return true
end

function WFR:AutoQuestGossip()
  if IsShiftKeyDown and IsShiftKeyDown() then return end
  local autoTurnIn = WayfarerDB.settings.autoTurnIn ~= false
  local autoAccept = WayfarerDB.settings.autoAccept ~= false
  if not autoTurnIn and not autoAccept then return end

  if C_GossipInfo and C_GossipInfo.GetActiveQuests and C_GossipInfo.SelectActiveQuest and autoTurnIn then
    for _, quest in ipairs(C_GossipInfo.GetActiveQuests() or {}) do
      if quest.isComplete then
        C_GossipInfo.SelectActiveQuest(quest.questID)
        return
      end
    end
  end
  if C_GossipInfo and C_GossipInfo.GetAvailableQuests and C_GossipInfo.SelectAvailableQuest and autoAccept then
    for _, quest in ipairs(C_GossipInfo.GetAvailableQuests() or {}) do
      if self:WantedQuest(quest.questID) or self:HasItemsForQuest(quest.questID) then
        C_GossipInfo.SelectAvailableQuest(quest.questID)
        return
      end
    end
  end

  if autoTurnIn and GetNumActiveQuests and GetActiveTitle and SelectActiveQuest then
    for index = 1, GetNumActiveQuests() do
      local _, isComplete = GetActiveTitle(index)
      if isComplete then
        SelectActiveQuest(index)
        return
      end
    end
  end
  if autoAccept and GetNumAvailableQuests and GetAvailableQuestInfo and SelectAvailableQuest then
    for index = 1, GetNumAvailableQuests() do
      local _, _, _, _, questId = GetAvailableQuestInfo(index)
      local wanted = questId and (self:WantedQuest(questId) or self:HasItemsForQuest(questId))
      if wanted then
        SelectAvailableQuest(index)
        return
      end
    end
  end
end

function WFR:AutoQuestDetail()
  if IsShiftKeyDown and IsShiftKeyDown() then return end
  if WayfarerDB.settings.autoAccept == false then return end
  local questId = GetQuestID and GetQuestID()
  if not questId then return end
  if not self:WantedQuest(questId)
    and not self:HasRequiredQuestItems(questId)
    and not (IsQuestCompletable and IsQuestCompletable()) then return end
  if QuestGetAutoAccept and QuestGetAutoAccept() then
    if AcknowledgeAutoAcceptQuest then AcknowledgeAutoAcceptQuest() end
  else
    AcceptQuest()
  end
end

function WFR:AutoQuestProgress()
  if IsShiftKeyDown and IsShiftKeyDown() then return end
  if WayfarerDB.settings.autoTurnIn == false then return end
  local questId = GetQuestID and GetQuestID()
  if not questId then return end
  if IsQuestCompletable and IsQuestCompletable() then CompleteQuest() end
end

function WFR:AutoQuestComplete()
  if IsShiftKeyDown and IsShiftKeyDown() then return end
  if WayfarerDB.settings.autoTurnIn == false then return end
  local questId = GetQuestID and GetQuestID()
  if not questId then return end
  local choices = GetNumQuestChoices and GetNumQuestChoices() or 0
  if choices <= 1 then
    GetQuestReward(choices)
    return
  end
  if WayfarerDB.settings.autoReward == false then return end
  -- Prefer a real upgrade for the class, then fall back to the most valuable item.
  if self.BestUpgrade and WayfarerDB.settings.autoUpgrade ~= false then
    local upgrade = self:BestUpgrade(choices, self:ActiveSpec())
    if upgrade then
      GetQuestReward(upgrade)
      return
    end
  end
  local best, bestPrice = nil, -1
  for index = 1, choices do
    local link = GetQuestItemLink and GetQuestItemLink("choice", index)
    local price = link and select(11, GetItemInfo(link))
    -- Item data may not be cached yet; leave the choice to the player rather than
    -- picking blind.
    if not price then return end
    if price > bestPrice then best, bestPrice = index, price end
  end
  if best then GetQuestReward(best) end
end

function WFR:OnQuestAccepted(questId)
  if not questId then return end
  self:MarkAccept(questId)
  self:RefreshAll()
end

function WFR:OnQuestTurnedIn(questId)
  if not questId then return end
  WayfarerDB.completedQuestIds = WayfarerDB.completedQuestIds or {}
  WayfarerDB.completedQuestIds[questId] = true
  self:CompleteQuestSteps(questId)
  self:RefreshAll()
end

-- Killing the quest giver is not enough to advance an item-started quest, but
-- it is useful feedback: the next action is looting the starter.
function WFR:OnUnitDied(guid)
  local step = self:CurrentStep()
  if not step or step.kind ~= "accept" or not step.item or not step.npc then return end
  if self.killedStepId == step.id then return end
  if not strsplit then return end
  local ok, _, _, _, _, _, id = pcall(strsplit, "-", guid or "")
  if not ok or tonumber(id) ~= tonumber(step.npc) then return end
  self.killedStepId = step.id
  self:Print((step.npcName or "The target") .. " is dead. Loot the quest starter and use it to accept the quest.")
end

function WFR:ContinueAfterCombat()
  local frame = self.CombatFrame
  if not frame then
    frame = CreateFrame("Frame")
    self.CombatFrame = frame
  end
  frame:SetScript("OnEvent", function() WFR:HideBlizzardTracker() end)
  frame:RegisterEvent("PLAYER_REGEN_ENABLED")
end

-- Our guide replaces Blizzard's quest tracker, like Factoruide does. The old
-- QuestWatchFrame is laid out by the game, so it is made invisible instead of hidden:
-- hiding it from an addon taints the frame layout and blocks actions later.
function WFR:HideBlizzardTracker()
  local hide = WayfarerDB.settings.hideTracker ~= false

  local function trackers()
    local out = {}
    if _G.ObjectiveTrackerFrame then out[#out + 1] = _G.ObjectiveTrackerFrame end
    if _G.QuestWatchFrame then out[#out + 1] = _G.QuestWatchFrame end
    return out
  end

  if InCombatLockdown and InCombatLockdown() then
    for _, tracker in ipairs(trackers()) do
      if tracker ~= _G.QuestWatchFrame and tracker.IsProtected and tracker:IsProtected() then
        self:ContinueAfterCombat()
        return
      end
    end
  end

  for _, tracker in ipairs(trackers()) do
    if tracker == _G.QuestWatchFrame then
      tracker:SetAlpha(hide and 0 or 1)
      if tracker.EnableMouse then tracker:EnableMouse(not hide) end
    elseif hide then
      if tracker.Hide then tracker:Hide() end
    else
      if tracker.Show then tracker:Show() end
      if tracker.Update then tracker:Update() end
    end
  end

  if not self.TrackerHooked then
    self.TrackerHooked = true
    for _, tracker in ipairs(trackers()) do
      if tracker ~= _G.QuestWatchFrame and tracker.HookScript then
        -- Opening the quest log shows the tracker again.
        tracker:HookScript("OnShow", function()
          if WayfarerDB.settings.hideTracker ~= false then WFR:HideBlizzardTracker() end
        end)
      end
    end
  end
end

function WFR:ToggleBlizzardTracker()
  WayfarerDB.settings.hideTracker = not (WayfarerDB.settings.hideTracker ~= false)
  self:HideBlizzardTracker()
  self:Print(WayfarerDB.settings.hideTracker ~= false
    and "Blizzard's quest tracker hidden."
    or "Blizzard's quest tracker shown again.")
end

function WFR:CreateTicker()
  if self.Ticker then return end
  local ticker = CreateFrame("Frame")
  ticker.elapsed = 0
  ticker:SetScript("OnUpdate", function(self, elapsed)
    self.elapsed = self.elapsed + elapsed
    if self.elapsed >= 1 then
      self.elapsed = 0
      WFR:CheckTravel()
      if WFR.CheckCurrentObjectives then WFR:CheckCurrentObjectives() end
    end
  end)
  self.Ticker = ticker
end

local function containerSlots(bag)
  if GetContainerNumSlots then return GetContainerNumSlots(bag) end
  if C_Container and C_Container.GetContainerNumSlots then return C_Container.GetContainerNumSlots(bag) end
  return 0
end

local function containerLink(bag, slot)
  if GetContainerItemLink then return GetContainerItemLink(bag, slot) end
  if C_Container and C_Container.GetContainerItemLink then return C_Container.GetContainerItemLink(bag, slot) end
  return nil
end

local function containerItemId(bag, slot)
  if GetContainerItemID then return GetContainerItemID(bag, slot) end
  if C_Container and C_Container.GetContainerItemID then return C_Container.GetContainerItemID(bag, slot) end
  local link = containerLink(bag, slot)
  local id = link and link:match("item:(%d+)")
  return id and tonumber(id) or nil
end

local function containerInfo(bag, slot)
  if GetContainerItemInfo then return GetContainerItemInfo(bag, slot) end
  if C_Container and C_Container.GetContainerItemInfo then
    local info = C_Container.GetContainerItemInfo(bag, slot)
    if info then
      return info.iconFileID, info.stackCount, info.isLocked, info.quality, info.isReadable,
        info.hasLoot, info.hyperlink, info.isFiltered, info.hasNoValue, info.itemID, info.isBound
    end
  end
  return nil
end

local function containerQuestInfo(bag, slot)
  if GetContainerItemQuestInfo then return GetContainerItemQuestInfo(bag, slot) end
  if C_Container and C_Container.GetContainerItemQuestInfo then
    local info = C_Container.GetContainerItemQuestInfo(bag, slot)
    if info then return info.isQuestItem, info.questID, info.isActive end
  end
  return nil
end

local function useContainerItem(bag, slot)
  if UseContainerItem then return UseContainerItem(bag, slot) end
  if C_Container and C_Container.UseContainerItem then return C_Container.UseContainerItem(bag, slot) end
end

-- Item-started quests only enter the log after the starter is used. Use it as
-- soon as it is in the bags, under the same auto-accept setting as NPC quests.
function WFR:UseQuestStarter(step)
  local itemId = tonumber(step and step.item)
  if not itemId or itemId <= 0 then return false end
  if not WayfarerDB or WayfarerDB.settings.autoAccept == false then return false end
  if IsShiftKeyDown and IsShiftKeyDown() then return false end
  if InCombatLockdown and InCombatLockdown() then return false end
  local now = GetTime and GetTime() or 0
  self.questStarterUsed = self.questStarterUsed or {}
  local last = self.questStarterUsed[step.id]
  if last and now - last < 8 then return false end
  for bag = 0, 4 do
    local slots = containerSlots(bag)
    for slot = 1, slots do
      if containerItemId(bag, slot) == itemId then
        self.questStarterUsed[step.id] = now
        useContainerItem(bag, slot)
        self:Print("Using " .. (step.questName or step.title or "the quest starter") .. " to start the quest.")
        return true
      end
    end
  end
  return false
end

function WFR:SellJunk()
  if not WayfarerDB or WayfarerDB.settings.autoSellJunk == false then return end
  if not (_G.MerchantFrame and _G.MerchantFrame:IsShown()) then return end
  local sold = 0
  for bag = 0, 4 do
    local slots = containerSlots(bag)
    for slot = 1, slots do
      local link = containerLink(bag, slot)
      if link then
        local _, _, quality, _, _, _, _, _, _, _, sellPrice = GetItemInfo(link)
        local locked = select(3, containerInfo(bag, slot))
        local isQuestItem = containerQuestInfo(bag, slot)
        if quality == 0 and sellPrice and sellPrice > 0 and not locked and not isQuestItem then
          useContainerItem(bag, slot)
          sold = sold + 1
        end
      end
    end
  end
  if sold > 0 then
    self:Print("Sold " .. sold .. " junk item" .. (sold == 1 and "" or "s") .. ".")
  end
end

function WFR:ScheduleJunkSale()
  if self.junkSalePending then return end
  self.junkSalePending = true
  local function run()
    self.junkSalePending = false
    self:SellJunk()
  end
  if C_Timer and C_Timer.After then
    C_Timer.After(0.4, run)
  else
    run()
  end
end

function WFR:Init()
  self:InitDB()
  self:CreateUI()
  self:CreateCompass()
  self:CreateMapPins()
  self:CreateProfileTicker()
  self:CreateTicker()
  self:HideBlizzardTracker()
  self:UpdateProfile()
  self:RefreshAll()
  -- Open by itself: the first thing a player sees should be the guide or a
  -- clear starting point, not a command they have to remember.
  if WayfarerDB.settings.autoShow ~= false then
    self:ShowUI()
  end
  local guide = self:GetGuide()
  if guide then
    self:Print("|cffffffff" .. (guide.name or "Guide") .. "|r loaded.")
  else
    self:Print("No guide loaded yet. Use the Profile or Import buttons in the Wayfarer window.")
  end
end

local frame = CreateFrame("Frame")
frame:RegisterEvent("ADDON_LOADED")
frame:RegisterEvent("PLAYER_LOGIN")
frame:RegisterEvent("PLAYER_ENTERING_WORLD")
frame:RegisterEvent("ZONE_CHANGED")
frame:RegisterEvent("ZONE_CHANGED_NEW_AREA")
frame:RegisterEvent("QUEST_ACCEPTED")
frame:RegisterEvent("QUEST_TURNED_IN")
frame:RegisterEvent("QUEST_LOG_UPDATE")
frame:RegisterEvent("PLAYER_LEVEL_UP")
frame:RegisterEvent("PLAYER_LOGOUT")
frame:RegisterEvent("PLAYER_XP_UPDATE")
frame:RegisterEvent("TAXIMAP_OPENED")
frame:RegisterEvent("HEARTHSTONE_BOUND")
frame:RegisterEvent("GOSSIP_SHOW")
frame:RegisterEvent("QUEST_GREETING")
frame:RegisterEvent("QUEST_DETAIL")
frame:RegisterEvent("QUEST_PROGRESS")
frame:RegisterEvent("QUEST_COMPLETE")
frame:RegisterEvent("QUEST_FINISHED")
frame:RegisterEvent("UNIT_DIED")
frame:RegisterEvent("NAME_PLATE_UNIT_ADDED")
frame:RegisterEvent("PLAYER_TARGET_CHANGED")
frame:RegisterEvent("MERCHANT_SHOW")

frame:SetScript("OnEvent", function(_, event, arg1, arg2)
  if event == "ADDON_LOADED" then
    if arg1 == "Wayfarer_Guide" then
      WFR:Init()
    elseif arg1 == "Wayfarer_Data" and WFR.Frame then
      WFR:RefreshAll()
    elseif arg1 == "Blizzard_WorldMap" then
      WFR:CreateMapPins()
    end
  elseif event == "PLAYER_LOGIN" then
    if not WFR.Frame then WFR:Init() end
  elseif event == "PLAYER_ENTERING_WORLD" then
    if WFR.Frame then
      WFR:ResumeProgress()
      WFR:UpdateProfile()
      WFR:HideBlizzardTracker()
      WFR:RefreshAll()
      WFR:CheckTravel()
    end
  elseif event == "ZONE_CHANGED" or event == "ZONE_CHANGED_NEW_AREA" then
    if WFR.Frame then
      WFR:RefreshAll()
      WFR:CheckTravel()
    end
  elseif event == "QUEST_ACCEPTED" then
    if WFR.Frame then WFR:OnQuestAccepted(arg1) end
  elseif event == "QUEST_TURNED_IN" then
    if WFR.Frame then WFR:OnQuestTurnedIn(arg1) end
  elseif event == "QUEST_LOG_UPDATE" then
    if WFR.Frame then
      WFR:CheckCurrentObjectives()
      WFR:CheckTravel()
      if WFR.Frame:IsVisible() then WFR:RefreshUI() end
      if WFR.Compass and WFR.Compass:IsVisible() then WFR:RefreshCompass() end
      WFR:InvalidateNpcMarkers()
      WFR:RefreshNpcMarkers()
    end
  elseif event == "TAXIMAP_OPENED" then
    if WFR.Frame then WFR:AutoFly() end
  elseif event == "HEARTHSTONE_BOUND" then
    if WFR.Frame then WFR:CheckHearthstoneBound() end
  elseif event == "GOSSIP_SHOW" or event == "QUEST_GREETING" then
    if WFR.Frame then WFR:AutoQuestGossip() end
  elseif event == "QUEST_DETAIL" then
    if WFR.Frame then WFR:AutoQuestDetail() end
  elseif event == "QUEST_PROGRESS" then
    if WFR.Frame then WFR:AutoQuestProgress() end
  elseif event == "QUEST_COMPLETE" then
    if WFR.Frame then
      WFR:AutoQuestComplete()
      WFR:RefreshRewardMarks()
      -- Item links can arrive a frame after the reward window opens.
      if C_Timer and C_Timer.After then
        C_Timer.After(0.1, function() WFR:RefreshRewardMarks() end)
      end
    end
  elseif event == "QUEST_FINISHED" then
    if WFR.Frame then WFR:HideRewardMarks() end
  elseif event == "UNIT_DIED" then
    if WFR.Frame then WFR:OnUnitDied(arg1) end
  elseif event == "NAME_PLATE_UNIT_ADDED" then
    if WFR.Frame and arg1 then WFR:UpdateNpcMarker(arg1) end
  elseif event == "PLAYER_TARGET_CHANGED" then
    if WFR.Frame then WFR:RefreshNpcMarkers() end
  elseif event == "MERCHANT_SHOW" then
    if WFR.Frame then WFR:ScheduleJunkSale() end
  elseif event == "PLAYER_LEVEL_UP" then
    if WFR.Frame then WFR:RefreshAll() end
  elseif event == "PLAYER_XP_UPDATE" then
    if WFR.Frame then WFR:RefreshUI() end
  elseif event == "PLAYER_LOGOUT" then
    WFR:UpdateProfile()
  end
end)
