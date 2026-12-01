-- Missing coordinates must survive a clipboard round trip without placing a pin.
dofile("addon/Wayfarer_Guide/Core.lua")
dofile("addon/Wayfarer_Guide/Compass.lua")
SlashCmdList = {}
dofile("addon/Wayfarer_Guide/Commands.lua")
time = os.time
WFR:InitDB()
function WFR:Print() end
function WFR:RefreshAll() end
function WFR:MapForZone() return 1 end
local added = 0
TomTom = { AddWaypoint = function(_, map, x, y, options)
  assert(map == 1 and x >= 0 and y <= 1 and options.title)
  added = added + 1
  return {}
end }

local header = "WAY1~Test~1~60\n"
local row = "s1~travel~1~Badlands~~~0~~Go to Badlands~"
for pass = 1, 2 do
  assert(WFR:ImportGuideString(header .. row))
  local guide = WayfarerDB.imported.Test
  local step = guide.steps[1]
  assert(step.x == nil and step.y == nil, "Missing waypoint became a fabricated destination")
  assert(WFR:StepPositionOnMap(step, 1) == nil)
  WFR:SetWaypoint(step)
  assert(added == 0)
  row = WFR:EncodeGuideText(guide):match("\n(.+)")
end

local edge = { id = "edge", zoneName = "Badlands", x = 0, y = 100 }
local x, y = WFR:StepPositionOnMap(edge, 1)
assert(x == 0 and y == 1)
WFR:SetWaypoint(edge)
assert(added == 1)
local invalid = {id = "invalid", zoneName = "Badlands", x = -1, y = 120}
assert(WFR:StepPositionOnMap(invalid, 1) == nil)
WFR:SetWaypoint(invalid)
assert(added == 1)
function WFR:CurrentStep() return invalid end
local message
function WFR:Print(text) message = text end
SlashCmdList.WAYFARER("way")
assert(message and not message:find("Waypoint set", 1, true), "The command announced a waypoint at an unknown position")

local replacement = {id = edge.id, zoneName = "Badlands", x = 41, y = 32}
WFR:SetWaypoint(edge)
WFR:SetWaypoint(replacement)
assert(added == 3, "Switching guides with shared step IDs kept the old destination")
WFR:SetWaypoint(replacement)
assert(added == 3, "The compass re-created the waypoint for the same step")
print("Waypoint validity and clipboard round trips passed")
