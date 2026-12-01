-- Exercise the actual compass frame and navigation updates with WoW world axes.
dofile("tests/addon/frames.lua")
dofile("addon/Wayfarer_Guide/Core.lua")
dofile("addon/Wayfarer_Guide/UI.lua")
dofile("addon/Wayfarer_Guide/Compass.lua")
WayfarerDB = { settings = { compass = true } }
function GetLocale() return "enUS" end
local fly = { id = "fly", kind = "fly", title = "Fly to Booty Bay", detail = "From Kargath · about 6 min", zoneName = "Badlands", x = 5, y = 10 }
local steps, active = { fly }, fly
local pc, north, west, facing = 1, 0, 0, 0
local tc, tn, tw = 1, 0, -1200
local lookups = 0
function GetPlayerFacing() return facing end
function WFR:RestorePosition() end
function WFR:Steps() return steps end
function WFR:CurrentStep() lookups = lookups + 1; return active end
function WFR:Progress() error("A compass refresh must not enumerate every completed step") end
function WFR:PlayerWorldPos() return pc, north, west end
function WFR:MapForZone(zone) if zone == "Badlands" then return 3 end end
function WFR:WorldPos(map, x, y)
  assert(map == 3 and x == 0.05 and y == 0.10, "guide coordinates must be normalized")
  return tc, tn, tw
end
function WFR:SetWaypoint() end
local function contains(text, needle) return text and text:find(needle, 1, true) end
local function check(value, message) assert(value, message) end
WFR:CreateCompass()
WFR:RefreshCompass()
check(WFR:FormatDistance(1200) == "1200 yd", "world units must be reported in yards")
check(WFR.CompassDistance.text == "1200 yd" and WFR.CompassDirection.text == "east", "dedicated distance and cardinal bearing")
check(WFR.CompassArrow.shown and math.abs(WFR.CompassArrow.rotation - 1.5 * math.pi) < .001, "relative bearing")
check(WFR.CompassMain.text == fly.title and contains(WFR.CompassSub.text, "Kargath") and contains(WFR.CompassContext.text, "Board in Badlands"), "flight destination and boarding point")
check(WFR.CompassCount.text == "Step 1 / 1", "step count")
do
  local original = WFR.WorldPos
  local path = {{mapID=1415, x=.20, y=.50}, {mapID=1415, x=.21, y=.50}}
  function WFR:WalkingTarget() return path[1], 1, path, nil, "approach" end
  function WFR:WorldPos(map, x, y)
    if map == 1415 and x == .20 and y == .50 then return 1, 35, 0 end
    return original(self, map, x, y)
  end
  WFR:RefreshCompass()
  check(WFR.CompassDistance.text == "35 yd" and WFR.CompassDirection.text == "Next turn",
    "the compass directs the player toward the next terrain corner")
  check(WFR:DistanceTo(fly) == 1200 and not WFR:IsNear(fly, 40), "reaching a corner must not complete an objective")
  function WFR:WalkingTarget() return nil, nil, nil, "In transit" end
  WFR:UpdateCompassBearing(fly)
  check(not WFR.CompassArrow:IsShown() and WFR.CompassDistance.text == "In transit", "hide walking directions while riding")
  WFR.WorldPos, WFR.WalkingTarget = original, nil
  WFR:RefreshCompass()
end
do
  local grind = { id = "s2", kind = "reputation", npc = 4723, npcName = "Foreman Cozzle",
    title = "Grind 660 Foreman Cozzle", zoneName = "Stranglethorn Vale",
    detail = "Booty Bay +16,500 rep. Kill rewards, rank caps and spillover use Classic VMaNGOS estimates." }
  local recorded, mixedKills, progress = 0, 1, WFR.GrindKillProgress
  function WFR:GrindKillProgress(step, target)
    if target then return mixedKills, target.count, target.name end
    if step == grind then return recorded, 660, step.npcName end
  end
  active, steps = grind, { fly, grind }
  WFR:RefreshCompass()
  check(WFR.CompassMain.text == "Kill Foreman Cozzle" and WFR.CompassFocusCount.text == "0/660",
    "grinds show an action and the number killed out of the target")
  check(not WFR.CompassSub:IsShown() and WFR.CompassContext.text == "Stranglethorn Vale",
    "the zone stays visible without the planner explanation")
  recorded = 12
  WFR:RefreshCompass()
  check(WFR.CompassFocusCount.text == "12/660" and contains(grind.detail, "Booty Bay"), "refresh shows new progress and retains full guide notes")
  local liveFarm, current = WFR.ReputationFarmProgress, 8995
  grind.reputationTarget = { faction = 21, points = 9000, name = "Booty Bay" }
  function WFR:ReputationFarmProgress(s)
    if s.reputationTarget then return current, s.reputationTarget.points, s.reputationTarget.name end
  end
  WFR:RefreshCompass()
  check(WFR.CompassSub.text == "Booty Bay · 5 rep left · Friendly 5,995 to Honored" and WFR.CompassFocusCount.text == "12/660",
    "a farm shows live standing across a rank boundary alongside its kill counter")
  current = nil
  WFR:RefreshCompass()
  check(WFR.CompassSub.text == "Booty Bay · Goal Honored", "an unavailable standing still shows the expected rank")
  active = { kind = "reputation", title = "Farm the camp", detail = grind.detail,
    killTargets = { {npc = 4723, name = "Foreman Cozzle", count = 1}, {npc = 674, name = "Miner", count = 5} } }
  WFR:RefreshCompass()
  check(WFR.CompassMain.text == active.title and not WFR.CompassSub:IsShown(), "mixed farms show the camp action")
  check(WFR.CompassRows[1].label.text == "Foreman Cozzle" and WFR.CompassRows[1].count.text == "1/1"
    and WFR.CompassRows[2].label.text == "Miner" and WFR.CompassRows[2].count.text == "1/5", "mixed farms show every target's live quota")
  active.reputationTarget = { faction = 21, points = 7245, name = "Booty Bay" }
  current = 4510
  WFR:RefreshCompass()
  check(WFR.CompassSub.text == "Booty Bay · 2,735 rep left · Friendly 1,510 to 4,245" and WFR.CompassRows[2].count.text == "1/5",
    "mixed farms show a shared reputation goal above the individual mobs")
  active = {
    kind = "reputation", title = "Farm Gadgetzan reputation in Stranglethorn Vale", zoneName = "Stranglethorn Vale",
    reputationTarget = { faction = 369, points = 6260, name = "Gadgetzan" },
    killTargets = {
      { npc = 2551, name = "Brutus", count = 12 }, { npc = 2547, name = "Ironpatch", count = 15 },
      { npc = 2549, name = "Garr Salthoof", count = 12 }, { npc = 2550, name = "Captain Stillwater", count = 12 },
      { npc = 2548, name = "Captain Keelhaul", count = 15 }, { npc = 4505, name = "Bloodsail Deckhand", count = 135 },
      { npc = 1563, name = "Bloodsail Swashbuckler", count = 12 }, { npc = 1564, name = "Bloodsail Warlock", count = 30 },
      { npc = 1565, name = "Bloodsail Sea Dog", count = 73 },
    },
    detail = "Brutus ×12 (12 rep/kill), Ironpatch ×15 (12 rep/kill), Garr Salthoof ×12 (12 rep/kill), "
      .. "Captain Stillwater ×12 (12 rep/kill), Captain Keelhaul ×15 (12 rep/kill), Bloodsail Deckhand ×135 (2.5 rep/kill), "
      .. "Bloodsail Swashbuckler ×12 (2.5 rep/kill), Bloodsail Warlock ×30 (2.5 rep/kill), Bloodsail Sea Dog ×73 (2.5 rep/kill).",
  }
  local settings = WayfarerDB.settings
  local savedSize, savedWidth, savedFace = settings.compassFontSize, settings.compassWidth, settings.compassFontFace
  settings.compassFontSize, settings.compassWidth, settings.compassFontFace = 12, 530, "friz"
  current = 5206
  local kills = { [2551] = 3, [4505] = 8 }
  function WFR:GrindKillProgress(step, target)
    if target then return kills[target.npc] or 0, target.count, target.name end
    return progress(self, step)
  end
  WFR:RefreshCompass()
  check(WFR.CompassMain.text == active.title and WFR.CompassSub.text == "Gadgetzan · 1,054 rep left · Friendly 2,206 to 3,260",
    "the installed Gadgetzan step keeps its live reputation target")
  local named, crew = WFR.CompassRows[1], WFR.CompassRows[2]
  local header = WFR.CompassFarmHeader
  check(header and header.label:IsVisible() and header.label.text == "Kill any mix"
    and header.killed:IsVisible() and header.killed.text == "Killed"
    and header.count:IsVisible() and header.count.text == "Est. kills left", "mixed farms explain their three columns once")
  check(contains(named.label.text, "Bloodsail") and named.killed.text == "3" and named.count.text == "88"
    and contains(crew.label.text, "Bloodsail") and not crew.label.text:match("^or ")
    and crew.killed.text == "8" and crew.count.text == "422",
    "the nine-target guide shows recorded kills and how many of each group alone would finish the step")
  check((not WFR.CompassRows[3] or not WFR.CompassRows[3].label:IsVisible()) and WFR.CompassScroll:GetVerticalScrollRange() == 0,
    "both payout groups fit in the saved compass without scrolling")
  local farmRows = WFR:CompassObjectives(active)
  check(farmRows[1].objective.need == 66 and farmRows[1].objective.farmKillsLeft == 88
    and farmRows[2].objective.need == 250 and farmRows[2].objective.farmKillsLeft == 422,
    "both groups retain numeric estimates and the suggested mix accounts for all nine mobs")
  for _, size in ipairs({ { 12, 530 }, { 22, 360 } }) do
    settings.compassFontSize, settings.compassWidth = size[1], size[2]
    WFR:RefreshCompass()
    check(WFR.Compass:GetWidth() <= size[2] and WFR.CompassMain.fontSize == size[1], "farm tables honor the saved width and font size")
    local edges = {}
    local bottom = -select(5, WFR.CompassSub:GetPoint()) + WFR.CompassSub:GetHeight()
    for _, row in ipairs({ header, named, crew }) do
      local top = -select(5, row.label:GetPoint())
      check(top >= bottom, "each farm group clears the preceding text")
      local right = -1
      for _, key in ipairs({ "label", "killed", "count" }) do
        local cell = row[key]
        local _, _, _, x, y = cell:GetPoint()
        check(cell:IsVisible() and x > right and -y == top and cell:GetHeight() >= cell:GetStringHeight(),
          "the three table cells fit side by side and allow their text to wrap")
        right = x + cell:GetWidth()
        check(right <= WFR.CompassBody:GetWidth() + 1 and cell.fontFace == "Fonts\\FRIZQT__.TTF",
          "each farm table cell uses the selected font and fits in the compass")
        if key ~= "label" then
          check(cell:GetJustifyH() == "RIGHT" and (not edges[key] or math.abs(edges[key] - right) <= 1),
            "each numeric column aligns to the right edge of its heading")
          check(row == header or cell:GetWidth() >= cell:GetStringWidth(), "each kill count fits on one line")
          edges[key] = right
        end
        bottom = math.max(bottom, top + cell:GetHeight())
      end
    end
    check(bottom <= WFR.CompassBody:GetHeight() + 1, "the final farm group is reachable at both text sizes")
  end
  current = 6200
  WFR:RefreshCompass()
  check(named.killed.text == "3" and named.count.text == "5" and crew.killed.text == "8" and crew.count.text == "24",
    "reputation from another source immediately lowers both estimates and preserves the kills recorded")
  current = nil
  WFR:RefreshCompass()
  check(named.count.text == "3/66" and crew.count.text == "8/250", "an unavailable standing restores each group's planned quota")
  check(not header.label:IsVisible() and not header.killed:IsVisible() and not header.count:IsVisible()
    and not named.killed:IsVisible() and not crew.killed:IsVisible(), "the quota view clears the estimate header and recorded-kill column")
  WFR.GrindKillProgress = progress

  -- Older camps without payout data still need a readable, scrollable layout for every target.
  active = { kind = "reputation", title = "Farm the camp", killTargets = {} }
  for i, name in ipairs({"Scout", "Pathfinder", "Shadow Hunter", "Fire Caller", "Skullsplitter", "Bonecaster", "Mystic", "Witch Doctor"}) do
    active.killTargets[i] = { npc = 1100 + i, name = name, count = 12 + i }
  end
  local function checkFarmLayout(compact)
    local cells, lines, countEdges = {}, {}, {}
    local lineCount = 0
    for i, target in ipairs(active.killTargets) do
      local label, count = WFR.CompassRows[i].label, WFR.CompassRows[i].count
      check(label:IsVisible() and label.text == target.name and count:IsVisible() and count.text == "0/" .. target.count,
        "each target with an unknown payout keeps its live quota")
      local _, _, _, x, y = label:GetPoint()
      local _, _, _, countX, countY = count:GetPoint()
      local right = countX + count:GetWidth()
      local top, bottom = -y, -y + math.max(label:GetHeight(), count:GetHeight())
      check(x >= 0 and y == countY and x + label:GetWidth() < countX and right <= WFR.CompassBody:GetWidth() + 1,
        "each label and count fit side by side inside the objective area")
      check(label:GetHeight() >= label:GetStringHeight() and count:GetWidth() >= count:GetStringWidth(),
        "the full target name and quota are readable")
      for _, cell in ipairs(cells) do
        check(bottom <= cell.top or cell.bottom <= top or right < cell.left or cell.right < x,
          "farm targets do not overlap neighboring names or counters")
      end
      cells[i] = { left = x, right = right, top = top, bottom = bottom }
      if not lines[y] then lines[y], lineCount = true, lineCount + 1 end
      if compact then
        check(label:GetStringHeight() == label.fontSize, "short target names stay on one line when there is room")
        check(not countEdges[x] or math.abs(countEdges[x] - right) <= 1, "farm quotas align down each column")
        countEdges[x] = right
      end
    end
    return lineCount
  end
  for _, choice in ipairs({ { 12, 530 }, { 11, 460 }, { 13, 560 } }) do
    settings.compassFontSize, settings.compassWidth = choice[1], choice[2]
    WFR:RefreshCompass()
    check(checkFarmLayout(true) <= 4, "the farm uses the available width to show targets side by side")
    check(WFR.CompassScroll:GetVerticalScrollRange() == 0 and not WFR.CompassScroll.ScrollBar:IsShown(),
      "all eight targets are visible without scrolling")
    check(WFR.Compass:GetWidth() <= choice[2] and WFR.Compass:GetScale() == 1 and WFR.CompassMain.fontSize == choice[1]
      and WFR.CompassMain.fontFace == "Fonts\\FRIZQT__.TTF", "farm layout honors the chosen width, scale and font")
  end
  settings.compassFontSize, settings.compassWidth = 22, 360
  active.killTargets[3].name = "Shadow Hunter and the Skullsplitter officers of Stranglethorn Vale"
  WFR:RefreshCompass()
  check(checkFarmLayout(false) > 4 and WFR.Compass:GetWidth() <= 360 and WFR.CompassMain.fontSize == 22,
    "large lettering and long names reflow the list within a narrow compass")
  local longLabel = WFR.CompassRows[3].label
  check(longLabel:GetStringHeight() > longLabel.fontSize and longLabel:GetWidth() > WFR.CompassBody:GetWidth() / 2,
    "a long target can wrap across a full row")
  active.killTargets[3].name = "Shadow Hunter"
  WFR.ReputationFarmProgress = liveFarm
  active.reputationTarget = nil
  settings.compassFontSize, settings.compassWidth, settings.compassFontFace = savedSize, savedWidth, savedFace
  for i = 9, 32 do active.killTargets[i] = {npc = 1000 + i, name = "Camp mob " .. i, count = i} end
  WFR:RefreshCompass()
  local range = WFR.CompassScroll:GetVerticalScrollRange()
  check(range > 0 and WFR.CompassScroll.ScrollBar:IsShown(), "a long farm target list can scroll")
  WFR.CompassScroll:SetVerticalScroll(range)
  local last = WFR.CompassRows[32]
  local bottom = -select(5, last.label:GetPoint()) + last.label:GetHeight()
  check(last.count.text == "0/32" and bottom - range <= WFR.CompassScroll:GetHeight() + 1,
    "the last target and its quota can be brought fully into view")
  active = { kind = "collect", title = "Collect Heart of Mokk", detail = "Loot from Mokk the Savage · Quest: Stranglethorn Fever" }
  WFR:RefreshCompass()
  check(WFR.CompassSub.text == "Loot from Mokk the Savage", "only the useful pickup instruction is shown")
  for _, row in ipairs(WFR.CompassRows) do
    check(not row.label:IsShown() and not row.count:IsShown() and (not row.killed or not row.killed:IsShown()), "leaving a farm clears every column")
  end
  check(WFR.CompassScroll:GetVerticalScroll() == 0, "leaving a long farm clears its scroll offset")
  active = { kind = "note", title = "Reach level 60", detail = "The planner reached its search limit." }
  WFR:RefreshCompass()
  check(not WFR.CompassSub:IsShown() and not WFR.CompassFocusCount:IsShown(), "notes do not show commentary or leftover progress")
  active, steps, WFR.GrindKillProgress = fly, { fly }, progress
  WFR:RefreshCompass()
  check(WFR.CompassSub.text == "From Kargath", "flight boarding point is shown without time estimates")
end
function WFR:Prev() self.lastNav = "prev" end
function WFR:Next() self.lastNav = "next" end
WFR.CompassPrev:RunScript("OnClick"); check(WFR.lastNav == "prev", "previous")
WFR.CompassNext:RunScript("OnClick"); check(WFR.lastNav == "next", "next")

local reads = lookups
tw, facing = -10, nil
WFR.Compass:RunScript("OnUpdate", 0.2)
check(not WFR.CompassArrow.shown and WFR.CompassDistance.text == "10 yd" and WFR.CompassDirection.text == "east", "unknown facing retains absolute distance and bearing")
check(reads == lookups, "movement tick should only update navigation")
tw, facing = -2, 0
WFR.Compass:RunScript("OnUpdate", 0.2)
check(not WFR.CompassArrow.shown and WFR.CompassDirection.text == "At boarding point", "boarding is distinct from arrival at the flight destination")
fly.kind = "travel"
WFR:RefreshCompass()
check(not WFR.CompassArrow.shown and WFR.CompassDirection.text == "Arrived", "no arbitrary bearing on arrival")
fly.kind = "fly"
tc = 2
WFR:RefreshCompass()
check(not WFR.CompassArrow.shown and WFR.CompassDistance.text == "Position unavailable" and contains(WFR.CompassDirection.text, "continent"), "cross-continent navigation")
check(contains(WFR.CompassContext.text, "Badlands"), "boarding destination on a different continent")
tc, pc = 1, nil
WFR:RefreshCompass()
check(not WFR.CompassArrow.shown and WFR.CompassDistance.text == "Position unavailable", "missing player position")
pc = 1
for _, value in ipairs({false, "invalid", -2, 101}) do
  fly.x = value or nil
  WFR:RefreshCompass()
  check(not WFR.CompassArrow.shown and WFR.CompassDistance.text == "Position unavailable", "missing or invalid target")
end
active = nil
WFR:RefreshCompass()
check(not WFR.Compass.shown, "no active step")
for _, scale in ipairs({0.75, 1, 1.5}) do
  WFR.Compass = nil
  WayfarerDB.settings.compassScale = scale
  active, fly.x, pc = fly, 5, nil
  WFR:CreateCompass()
  WFR:RefreshCompass()
  local frame = WFR.Compass
  check(frame:GetHeight() >= 60 and frame:GetHeight() <= 90, "a short travel instruction stays compact")
  check(frame:GetScale() == scale, "saved compass scale")
  check(WFR.CompassDistance:GetStringHeight() <= frame:GetHeight() / 2, "unavailable label fits at configured scale")
end

local caught = { id = "s28", kind = "kill", quest = 4449, questName = "Caught!", title = "Kill Dark Iron Geologist ×8",
  zoneName = "Searing Gorge", detail = "Quest: Caught!" }
local log = { { text = "Silk Cloth: 6/15" }, { text = "0/8 Dark Iron Geologist slain" } }
C_QuestLog = {
  GetNumQuestLogEntries = function() return 1 end,
  GetInfo = function() return { title = "Caught!", questID = 4449 } end,
  GetQuestObjectives = function() return log end,
}
steps = {}
for i = 1, 2245 do steps[i] = { id = "s" .. i } end
active, steps[28] = caught, caught
WFR:RefreshCompass()
local cloth = WFR.CompassRows[1]
check(contains(WFR.CompassContext.text, "Caught!") and contains(WFR.CompassContext.text, "Searing Gorge"), "quest and zone in header")
check(WFR.CompassMain.text == "Kill Dark Iron Geologist" and WFR.CompassFocusCount.text == "0/8", "current task has its own single live counter")
check(cloth.label:IsVisible() and cloth.label.text == "Silk Cloth" and cloth.count.text == "6/15", "other quest objective and count visible on the compass")
check(WFR.CompassMain.fontSize == 13 and cloth.label.fontSize == 12 and WFR.CompassContext.fontSize == 11, "distinct, restrained text sizes")
check(WFR.CompassMain.fontFace == "Fonts\\ARIALN.TTF" and cloth.label.fontFace == WFR.CompassMain.fontFace, "clean HUD typeface on English clients")
check(WFR.CompassCount.text == "Step 28 / 2245" and WFR.CompassCount:GetWidth() >= WFR.CompassCount:GetStringWidth(), "large step counter stays on one line")
check(WFR.CompassScroll:GetVerticalScrollRange() == 0, "both Caught! counters fit without scrolling")
local caughtWidth = WFR.Compass:GetWidth()
check(caughtWidth < WFR:CompassWidth() and WFR.Compass:GetHeight() >= 78, "a short quest fits its contents inside the chosen width limit")
local function checkCountGap(label, counter)
  local x = select(4, counter:GetPoint())
  check(x >= label:GetStringWidth() and x - label:GetStringWidth() <= 14, "each count sits beside its own label")
end
checkCountGap(WFR.CompassMain, WFR.CompassFocusCount)
checkCountGap(cloth.label, cloth.count)
local contextX = select(4, WFR.CompassContext:GetPoint())
local bodyX = select(4, WFR.CompassScroll:GetPoint())
check(contextX == bodyX, "quest context and instruction share their left edge")
WFR.Compass:RunScript("OnUpdate", 0.2)
check(WFR.Compass:GetWidth() == caughtWidth, "movement cannot change panel width")
local defaultHeight = WFR.Compass:GetHeight()
WayfarerDB.settings.compassWidth = 360
WFR:RefreshCompass()
check(WFR.Compass:GetWidth() == 360 and WFR.CompassMain.fontSize == 13, "panel width is independent of font size")
check(WFR.CompassScroll:GetVerticalScrollRange() == 0 and cloth.count.text == "6/15", "both counters fit the narrow width")
WayfarerDB.settings.compassWidth = 700
UIParent:SetWidth(720)
WFR:RefreshCompass()
check(WFR.Compass:GetWidth() <= UIParent:GetWidth() / WFR.Compass:GetScale() - 12, "custom width fits the scaled viewport")
check(WayfarerDB.settings.compassWidth == 700, "a small viewport preserves the preferred width")
WayfarerDB.settings.compassWidth = nil
UIParent:SetWidth(1024)
WFR:RefreshCompass()
check(WFR.Compass:GetHeight() == defaultHeight, "restoring width restores the layout")
log[1].text = "Silk Cloth: 9/15"
WFR:RefreshCompass()
check(cloth.count.text == "9/15" and WFR.CompassRows[1] == cloth, "live change updates existing row")
local twoRows = WFR.Compass:GetHeight()
WayfarerDB.settings.compassFontFace = "friz"
WayfarerDB.settings.compassTextScale = 0.85
WFR:RefreshCompass()
check(WFR.CompassMain.fontFace == "Fonts\\FRIZQT__.TTF" and cloth.count.fontFace == "Fonts\\FRIZQT__.TTF",
  "changing the compass typeface restyles the headline and the existing quest counter")
check(WFR.CompassMain.fontSize == 11 and cloth.label.fontSize == 10 and WFR.Compass:GetWidth() <= caughtWidth
  and WFR.Compass:GetHeight() == twoRows, "smaller lettering preserves compass size for a normal quest")
caught.title = "Defeat the attackers"
caught.objectives = { { quest = 4449, index = 1, name = "Dark Iron Geologist" } }
WFR:RefreshCompass()
check(not WFR.CompassFocusCount:IsShown() and cloth.label.text == "Dark Iron Geologist slain"
  and cloth.count.text == "0/8" and WFR.CompassRows[2].label.text == "Silk Cloth", "generic instructions keep both named quest objectives")
caught.title = "Kill Dark Iron Geologist ×8"
for i = 3, 15 do log[i] = { text = string.rep("Very long objective ", 5) .. i .. ": 2/3" } end
WFR:RefreshCompass()
check(WFR.Compass:GetHeight() > twoRows and WFR.CompassScroll:GetVerticalScrollRange() > 0, "long objective lists can scroll")
check(WFR.Compass:GetWidth() == WFR:CompassWidth() and WFR.Compass:GetWidth() > caughtWidth
  and WFR.CompassRows[3].label.fontSize == 10, "long objectives use the available width and inherit the chosen lettering")
check(WFR.CompassRows[3].label.fontFace == "Fonts\\FRIZQT__.TTF", "new objective labels inherit the selected typeface")
WayfarerDB.settings.compassTextScale = 1.2
WFR:RefreshCompass()
check(WFR.CompassRows[3].label.fontSize == 15 and WFR.CompassMain.fontSize == 16, "existing rows respond to text size changes")
WFR.CompassScroll:RunScript("OnMouseWheel", -1)
check(WFR.CompassScroll:GetVerticalScroll() > 0 and WFR.CompassPrev:IsVisible(), "scroll retains access to navigation")
active = fly
WFR:RefreshCompass()
check(not cloth.label:IsShown() and not cloth.count:IsShown() and not WFR.CompassFocusCount:IsShown(), "switching steps clears old counters")
check(WFR.CompassScroll:GetVerticalScroll() == 0 and not WFR.CompassScroll.ScrollBar:IsShown(), "travel resets list scrolling")

WayfarerDB.settings.compassFontSize = 22
for _, choice in ipairs({
  { "morpheus", "Fonts\\MORPHEUS.ttf" }, { "skurri", "Fonts\\skurri.ttf" },
  { "arial", "Fonts\\ARIALN.TTF" }, { "friz", "Fonts\\FRIZQT__.TTF" },
  { "unknown", "Fonts\\ARIALN.TTF" }, { "auto", "Fonts\\ARIALN.TTF" },
}) do
  WayfarerDB.settings.compassFontFace = choice[1]
  WFR:RefreshCompass()
  for _, text in ipairs({ WFR.CompassMain, WFR.CompassDistance, WFR.CompassDirection, WFR.CompassSub,
      WFR.CompassFocusCount, WFR.CompassContext, WFR.CompassCount, cloth.label, cloth.count,
      WFR.CompassPrev.label, WFR.CompassNext.label }) do
    check(text.fontFace == choice[2], "live compass typeface " .. choice[1] .. " applies to every text role")
  end
end
check(WFR.CompassMain.fontSize == 22 and cloth.label.fontSize == 20 and WFR.CompassContext.fontSize == 19
  and WFR.CompassPrev.label.fontSize == 19, "explicit size overrides the old multiplier and preserves relative sizes")
WayfarerDB.settings.compassWidth = 360
WFR:RefreshCompass()
for _, button in ipairs({ WFR.CompassPrev, WFR.CompassNext }) do
  check(button:GetWidth() >= button.label:GetStringWidth() + 8, "large navigation labels fit their buttons")
end
local contextTop = -select(5, WFR.CompassContext:GetPoint())
check(contextTop >= 5 + WFR.CompassNext:GetHeight(), "at a narrow width the quest header clears the large navigation controls")

do
  local frame, disc = WFR.Compass, WFR.CompassDisc
  local distance, direction = WFR.CompassDistance, WFR.CompassDirection
  local columnWidth = select(4, WFR.CompassScroll:GetPoint()) - 12
  local function checkCentered(inset, withArrow)
    local _, _, _, textLeft, textY = distance:GetPoint()
    local dirAnchor, relativeTo, relativePoint, dx, dy = direction:GetPoint()
    check(dirAnchor == "TOPLEFT" and relativeTo == distance and relativePoint == "BOTTOMLEFT" and dx == 0,
      "navigation labels form a vertical stack")
    local left, right = textLeft, textLeft + math.max(math.min(distance:GetWidth(), distance:GetStringWidth()),
      math.min(direction:GetWidth(), direction:GetStringWidth()))
    local top, bottom = -textY, -textY + distance:GetStringHeight()
    if direction:GetText() ~= "" then bottom = bottom - dy + direction:GetStringHeight() end
    check(disc:IsShown() == withArrow and WFR.CompassArrow:IsShown() == withArrow, "only a visible arrow reserves its disc")
    if withArrow then
      check(distance:GetJustifyH() == "LEFT" and direction:GetJustifyH() == "LEFT", "bearings line up beside the arrow")
      local _, _, _, iconLeft, iconY = disc:GetPoint()
      check(iconLeft + disc:GetWidth() < textLeft, "disc clears the distance label")
      left, top = iconLeft, math.min(top, -iconY - disc:GetHeight() / 2)
      bottom = math.max(bottom, -iconY + disc:GetHeight() / 2)
    else
      for _, label in ipairs({ distance, direction }) do
        check(label:GetJustifyH() == "CENTER" and math.abs(textLeft + label:GetWidth() / 2 - columnWidth / 2) <= 1,
          "each text-only navigation line is centered within the column")
      end
      right = textLeft + distance:GetWidth()
    end
    check(left > 0 and math.abs(left - (columnWidth - right)) <= 1, "visible navigation has equal side margins")
    check(top >= inset and math.abs((top - inset) - (frame:GetHeight() - bottom)) <= 1,
      "visible navigation has equal space above and below")
  end

  local settings = WayfarerDB.settings
  local savedSize, savedWidth, savedDetail = settings.compassFontSize, settings.compassWidth, fly.detail
  local savedPC, savedNorth, savedWest, savedFacing = pc, tn, tw, facing
  settings.compassFontSize, settings.compassWidth = 13, 460
  active, pc, tw, facing = fly, 1, -10, 0
  WFR:RefreshCompass()
  checkCentered(0, true)
  local shortHeight = frame:GetHeight()
  fly.detail = string.rep("Follow the road to Booty Bay. ", 60)
  WFR:RefreshCompass()
  check(frame:GetHeight() > shortHeight, "long directions expand the panel")
  checkCentered(0, true)

  facing = nil
  frame:RunScript("OnUpdate", 0.2)
  checkCentered(0, false)

  settings.compassFontSize, settings.compassWidth, pc = 22, 360, nil
  WFR:RefreshCompass()
  check(distance:GetStringHeight() > distance.fontSize, "large unavailable-position label wraps")
  checkCentered(5 + WFR.CompassNext:GetHeight(), false)
  pc, tn, tw, facing = 1, -12345, -12345, 0
  frame:RunScript("OnUpdate", 0.2)
  check(direction:GetStringHeight() > direction.fontSize, "a large diagonal bearing wraps beside the arrow")
  checkCentered(5 + WFR.CompassNext:GetHeight(), true)
  settings.compassFontSize, settings.compassWidth, fly.detail = savedSize, savedWidth, savedDetail
  pc, tn, tw, facing = savedPC, savedNorth, savedWest, savedFacing
  WFR:RefreshCompass()
end

-- On a localized client, selecting Automatic or an unavailable file restores the inherited face.
local savedLocale, savedStandard, savedSettings = GetLocale, STANDARD_TEXT_FONT, WayfarerDB.settings
function GetLocale() return "koKR" end
STANDARD_TEXT_FONT = "Fonts\\2002.TTF"
WayfarerDB.settings = { compass = true, compassFontFace = "morpheus", compassFontSize = 9 }
WFR.Compass = nil
WFR:CreateCompass()
check(WFR.CompassMain.fontFace == "Fonts\\MORPHEUS.ttf" and WFR.CompassMain.fontSize == 9,
  "recreating the compass loads the saved typeface and size")
WayfarerDB.settings.compassFontFace = "auto"
WFR:RefreshCompass()
check(WFR.CompassMain.fontFace == STANDARD_TEXT_FONT and WFR.CompassNext.label.fontFace == STANDARD_TEXT_FONT,
  "automatic typeface restores the localized font after a live change")
local setFont = WFR.CompassMain.SetFont
function WFR.CompassMain:SetFont(face, size, flags)
  if face == "Fonts\\skurri.ttf" then return false end
  return setFont(self, face, size, flags)
end
WayfarerDB.settings.compassFontFace, WayfarerDB.settings.compassFontSize = "skurri", 17
WFR:RefreshCompass()
check(WFR.CompassMain.fontFace == STANDARD_TEXT_FONT and WFR.CompassMain.fontSize == 17,
  "an unavailable font still applies the chosen size using the locale font")
GetLocale, STANDARD_TEXT_FONT, WayfarerDB.settings = savedLocale, savedStandard, savedSettings
print("Compass navigation, readable live objectives, sizing and scrolling passed")
