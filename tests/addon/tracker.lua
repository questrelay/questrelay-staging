-- Exercise the actual tracker creation, disclosure, navigation and refresh paths.
dofile("tests/addon/frames.lua")
WayfarerDB = { settings = { scale = 1 } }
WFR = {}
dofile("addon/Wayfarer_Guide/Core.lua")
dofile("addon/Wayfarer_Guide/UI.lua")
local guide = { id = "test", name = "Badlands route", startLevel = 42 }
local fly = { id = "s1", kind = "fly", title = "Fly to Booty Bay", detail = "From Kargath · about 6 min", zoneName = "Badlands" }
local collect = { id = "s2", kind = "collect", title = "Collect Crag Coyote Fangs ×10", quest = 1, questName = "Badlands Reagent Run", zoneName = "Badlands" }
local quests = { { questID = 1, title = collect.questName } }
local live = {
  { { text = "Crag Coyote Fangs", numFulfilled = 6, numRequired = 10 }, { text = "Rock Elemental Shard", numFulfilled = 0, numRequired = 5 } },
  { { text = "Buzzard Gizzard", numFulfilled = 2, numRequired = 5 } },
}
C_QuestLog = {
  GetNumQuestLogEntries = function() return #quests end,
  GetInfo = function(i) return quests[i] end,
  GetQuestObjectives = function(id) return live[id] end,
}
local step = fly
function WFR:GetGuide() return guide end
function WFR:CurrentStep() return step end
function WFR:Progress() return 0, 5 end
function WFR:StepIndex() return 1 end
function WFR:DistanceTo() return nil end
function WFR:RestorePosition() end
function WFR:NextSteps() return step and { { id = "next", title = "Visit the auction house" } } or {} end
function WFR:SetCurrent(id) self.jumped = id end

local function find(parent, text)
  if parent:IsVisible() then
    if parent.text == text then return parent end
    for _, child in ipairs(parent.children) do
      local match = find(child, text)
      if match then return match end
    end
  end
end
local function visible(text) return find(WFR.Frame, text) end
WFR:CreateUI()
WFR:ShowUI()
assert(WFR.Frame:GetHeight() < 215, "travel should shrink around its actual content")
assert(visible(fly.title) and visible(fly.detail), "travel instruction and boarding point")
assert(not visible("Visit the auction house"), "up next is disclosed on request")
assert(visible("Details"), "travel details control")
WFR.DetailsButton:RunScript("OnClick")
assert(WFR.NextLines[1]:IsVisible(), "upcoming step opens")
WFR.NextLines[1]:RunScript("OnClick")
assert(WFR.jumped == "next", "upcoming steps still navigate")

step = collect
WFR:RefreshUI()
local full = WFR.Frame:GetHeight()
for _, minimal in ipairs({false, true}) do
  WFR:SetMinimal(minimal)
  local label, count = visible("Collect Crag Coyote Fangs"), visible("6/10")
  assert(label and count, "focused label and count in both modes")
  assert(label:GetParent() == count:GetParent() and label.points[1][5] == count.points[1][5], "count aligned to its objective")
  assert(not visible("Rock Elemental Shard"), "unrelated row collapsed")
  if minimal then assert(WFR.Frame:GetHeight() < full, "minimal mode keeps a smaller header") end
  WFR.DetailsButton:RunScript("OnClick")
  assert(visible("Rock Elemental Shard") and visible("0/5"), "other objective remains accessible")
  live[1][1].numFulfilled = 7
  WFR:RefreshUI()
  assert(visible("7/10") and visible("Rock Elemental Shard"), "live progress preserves open disclosure")
  live[1][1].numFulfilled = 6
  WFR.DetailsButton:RunScript("OnClick")
end

collect.title = "Collect fangs and gizzards"
collect.objectives = { { quest = 1, index = 1, name = "Crag Coyote Fangs" }, { quest = 2, index = 1, name = "Buzzard Gizzard" } }
WFR:RefreshUI()
assert(visible("Crag Coyote Fangs") and visible("6/10"), "a partial batch count labels the known objective, not the whole batch")
quests[2] = { questID = 2, title = "Other errand" }
WFR:RefreshUI()
assert(visible("Badlands Reagent Run · Crag Coyote Fangs") and visible("Other errand · Buzzard Gizzard"), "batch rows identify their quests")
assert(visible("6/10") and visible("2/5"), "each batch objective keeps its own total")
quests[2] = nil
live[1][1].numFulfilled = nil
WFR:RefreshUI()
assert(not visible("0/10") and not WFR.ObjectiveBar:IsShown(), "unknown counts never become zero-filled progress")

local dungeon = { id = "s3", kind = "dungeon", title = "Run the instance", rewards = {}, xp = 300 }
for i = 1, 40 do dungeon.rewards[i] = { name = "Dungeon quest " .. i, xp = 100, money = 550 } end
step = dungeon
WFR:SetMinimal(false)
UIParent:SetHeight(480)
WFR.Frame:SetScale(1.6)
WFR:RefreshUI()
WFR.DetailsButton:RunScript("OnClick")
assert(WFR.Frame:GetHeight() * WFR.Frame:GetScale() <= UIParent:GetHeight(), "scaled tracker stays on screen")
assert(WFR.TrackerScroll:GetVerticalScrollRange() > 0, "long details are scrollable")
assert(visible("Dungeon quest 40"), "last reward remains in scroll content")
WFR.TrackerScroll:RunScript("OnMouseWheel", -1)
assert(WFR.TrackerScroll:GetVerticalScroll() > 0, "scroll wheel moves through reward rows")
assert(WFR.Buttons.done:IsVisible() and WFR.Buttons.settings:IsVisible(), "controls stay available")
step = { id = "s4", kind = "grind", title = "Grind to level 43", detail = "Defeat the remaining coyotes", xp = 800 }
WFR:RefreshUI()
assert(visible(step.detail) and visible("+800 XP"), "grind guidance and XP survive the layout change")
assert(WFR.TrackerScroll:GetVerticalScroll() == 0 and not visible("Dungeon quest 40"), "changing steps clears old scroll and rows")
step = nil
WFR:RefreshUI()
assert(not WFR.DetailsButton:IsVisible(), "guide completion clears disclosure")
guide = nil
WFR:RefreshUI()
assert(WFR.Buttons.import:IsVisible() and WFR.Buttons.profile:IsVisible() and not WFR.Buttons.done:IsVisible())

-- Deliver the actual game event. Gathering quest items can update progress
-- without giving XP or otherwise refreshing the tracker.
local eventFrame, createFrame = nil, CreateFrame
CreateFrame = function(...)
  eventFrame = createFrame(...)
  return eventFrame
end
dofile("addon/Wayfarer_Guide/Automation.lua")
CreateFrame = createFrame
local browsing = false
function WFR:IsBrowsing() return browsing end
guide = { id = "live", name = "Badlands route" }
step = collect
collect.title = "Collect Crag Coyote Fangs ×10"
collect.objectives = { { quest = 1, index = 1, name = "Crag Coyote Fangs" } }
live[1][1].numFulfilled = 6
for i = 3, 30 do live[1][i] = { text = "Another objective " .. i, numFulfilled = 0, numRequired = 5 } end
WFR:RefreshUI()
WFR.DetailsButton:RunScript("OnClick")
WFR.TrackerScroll:SetVerticalScroll(16)
for _, value in ipairs({ 7, 8 }) do
  browsing = value == 8
  live[1][1].numFulfilled = value
  eventFrame:RunScript("OnEvent", "QUEST_LOG_UPDATE")
  assert(visible(value .. "/10"), "quest log event must refresh partial progress while following or browsing")
  assert(WFR.TrackerExpanded and WFR.TrackerScroll:GetVerticalScroll() == 16, "partial progress preserves open, scrolled Details")
end
dofile("addon/Wayfarer_Guide/Compass.lua")
WayfarerDB.settings.compass = true
function WFR:Steps() return { collect } end
WFR:CreateCompass()
WFR:RefreshCompass()
WFR:HideUI()
assert(WFR.Compass:IsVisible() and WFR.CompassSub:GetText():find("8/10", 1, true))
live[1][1].numFulfilled = 9
eventFrame:RunScript("OnEvent", "QUEST_LOG_UPDATE")
assert(WFR.CompassSub:GetText():find("9/10", 1, true), "visible compass progress must update with the tracker closed")
print("tracker layout tests passed")
