-- Exercise the actual compass frame and navigation updates with WoW world axes.
dofile("tests/addon/frames.lua")
dofile("addon/Wayfarer_Guide/Core.lua")
dofile("addon/Wayfarer_Guide/Compass.lua")
WayfarerDB = { settings = { compass = true } }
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
check(WFR.CompassMain.text == fly.title and contains(WFR.CompassSub.text, "Kargath") and contains(WFR.CompassSub.text, "Badlands"), "flight destination and boarding point")
check(WFR.CompassCount.text == "step 1 / 1", "step count")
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
check(contains(WFR.CompassSub.text, "Badlands"), "boarding destination on a different continent")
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
  check(frame:GetHeight() >= 64 and frame:GetHeight() <= 70, "compact compass height")
  check(frame:GetScale() == scale, "saved compass scale")
  check(WFR.CompassDistance:GetStringHeight() <= frame:GetHeight() / 2, "unavailable label fits at configured scale")
  local _, titleAnchor, _, titleRight = WFR.CompassMain:GetPoint(2)
  check(titleAnchor == frame and titleRight >= -12, "headline extends above both buttons")
  local _, countAnchor = WFR.CompassCount:GetPoint()
  check(countAnchor == WFR.CompassNext, "counter stays with the navigation buttons")
end
print("Compass bearing, position fallbacks, boarding, yards and navigation passed")
