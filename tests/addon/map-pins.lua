-- Run from the project root with luajit tests/addon/map-pins.lua.
dofile("tests/addon/frames.lua")
WFR = {MapPinsHooked = true}
dofile("addon/Wayfarer_Guide/Compass.lua")

WayfarerDB = { settings = { mapPins = true, mapRoute = false } }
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
function WFR:MapForZone(name) return name == "Badlands" and 1 or 2 end
function WFR:CurrentStep() return steps[1] end
function WFR:StepIndex() return 1 end
function WFR:Steps() return steps end
local browsingCompleted = false
function WFR:IsDone(id) return browsingCompleted and id == steps[1].id end

WFR:RefreshMapPins()
local first, second = unpack(WFR.Pins)
assert(first.step == steps[1] and second.step == steps[2])
assert(first:GetFrameLevel() > second:GetFrameLevel(), "A later quest at the same NPC covers the current step")
assert(first.ring:IsShown() and not second.ring:IsShown(), "Only the current pin should have an outer ring")
assert(first.ring:GetWidth() > first:GetWidth(), "The ring should extend beyond the marker")

mapID = 2
WFR:RefreshMapPins()
assert(first.step == steps[3] and first.text:GetText() == "3", "A projected pin must retain its route number")
assert(not first.ring:IsShown(), "A reused pin kept the previous map's current-step ring")
assert(first:GetFrameLevel() <= second:GetFrameLevel(), "A reused pin kept the current-step priority")
assert(not second:IsShown(), "Surplus pins should be hidden on a map change")

mapID = 1
WFR:RefreshMapPins()
assert(first.ring:IsShown() and first:GetFrameLevel() > second:GetFrameLevel())
browsingCompleted = true
WFR:RefreshMapPins()
assert(first.step == steps[1] and first.ring:IsShown(), "Browsing a completed step should highlight the selected stop")
print("World-map pin stacking and ring reuse passed")
