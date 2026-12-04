-- Run from the project root with luajit tests/addon/map-pins.lua.
dofile("tests/addon/frames.lua")
QuestRelay = {MapPinsHooked = true}
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Compass.lua")

QuestRelayDB = { settings = { mapPins = true, mapRoute = false } }
WorldMapFrame = CreateFrame("Frame", nil, UIParent)
local canvas = CreateFrame("Frame", nil, WorldMapFrame)
canvas:SetSize(900, 600)
local mapID = 1
function WorldMapFrame:GetCanvas() return canvas end
function WorldMapFrame:GetMapID() return mapID end
local steps = {
  { id = "one", title = "Turn in Mirage Mirror", zoneName = "Badlands", x = 25, y = 63 },
  { id = "two", title = "Accept a follow-up", zoneName = "Badlands", x = 25, y = 63 },
  { id = "three", title = "Visit Booty Bay", zoneName = "Stranglethorn Vale", x = 28, y = 77 },
}
function QuestRelay:MapForZone(name) return name == "Badlands" and 1 or 2 end
function QuestRelay:CurrentStep() return steps[1] end
function QuestRelay:StepIndex() return 1 end
function QuestRelay:Steps() return steps end
local browsingCompleted = false
function QuestRelay:IsDone(id) return browsingCompleted and id == steps[1].id end
local draws = 0
function QuestRelay:RefreshWorldWalk(parent, map, width, height, scale)
  assert(parent == canvas and map == mapID and width == 900 and height == 600 and scale == canvas:GetScale())
  draws = draws + 1
end
function QuestRelay:HideWorldWalk() end

QuestRelay:RefreshMapPins()
local first, second = unpack(QuestRelay.Pins)
assert(first.step == steps[1] and second.step == steps[2])
assert(first:GetFrameLevel() > second:GetFrameLevel(), "A later quest at the same NPC covers the current step")
assert(first.ring:IsShown() and not second.ring:IsShown(), "Only the current pin should have an outer ring")
assert(first.ring:GetWidth() > first:GetWidth(), "The ring should extend beyond the marker")

-- WoW interprets a region's SetPoint offsets in that region's scaled units.
-- These two stops and the route dot between them share the same map landmark.
QuestRelayDB.settings.mapRoute = true
UIParent:SetScale(0.8)
local function checkLandmark(region, canvasLeft, canvasTop, expectedX, expectedY)
  local point, anchor, relativePoint, x, y = region:GetPoint()
  assert(point == "CENTER" and anchor == canvas and relativePoint == "TOPLEFT")
  local scale = region:GetEffectiveScale()
  local screenX, screenY = canvasLeft + x * scale, canvasTop + y * scale
  assert(math.abs(screenX - expectedX) < 0.001 and math.abs(screenY - expectedY) < 0.001,
    string.format("Map marker drifted from its landmark: got (%.1f, %.1f), expected (%.1f, %.1f)",
      screenX, screenY, expectedX, expectedY))
end
for _, view in ipairs({
  -- zoom, panned canvas origin in screen pixels, landmark at 25%, 63%
  {1, 100, 700, 280, 397.6},
  {2, -150, 820, 210, 215.2},
  {1.25, 50, 680, 275, 302},
}) do
  local zoom, left, top, x, y = unpack(view)
  canvas:SetScale(zoom)
  QuestRelay:RefreshMapPins()
  checkLandmark(first, left, top, x, y)
  checkLandmark(second, left, top, x, y)
  assert(draws > 0 and not QuestRelay.RouteDots, "map refresh must use exported walking paths instead of drawing lines between unrelated pins")
  assert(math.abs(first:GetWidth() * first:GetEffectiveScale() - 16) < 0.001,
    "Zoom changed the on-screen size of the numbered marker")
end

mapID = 2
QuestRelay:RefreshMapPins()
assert(first.step == steps[3] and first.text:GetText() == "3", "A projected pin must retain its route number")
assert(not first.ring:IsShown(), "A reused pin kept the previous map's current-step ring")
assert(first:GetFrameLevel() <= second:GetFrameLevel(), "A reused pin kept the current-step priority")
assert(not second:IsShown(), "Surplus pins should be hidden on a map change")

mapID = 1
QuestRelay:RefreshMapPins()
assert(first.ring:IsShown() and first:GetFrameLevel() > second:GetFrameLevel())
browsingCompleted = true
QuestRelay:RefreshMapPins()
assert(first.step == steps[1] and first.ring:IsShown(), "Browsing a completed step should highlight the selected stop")
print("World-map pin placement across zooms, stacking and ring reuse passed")
