-- Missing coordinates must survive a clipboard round trip without placing a pin.
dofile("addon/Wayfarer_Guide/Core.lua")
dofile("addon/Wayfarer_Guide/Compass.lua")
SlashCmdList = {}
dofile("addon/Wayfarer_Guide/Commands.lua")
local aliases = {}
local index = 1
while _G["SLASH_WAYFARER" .. index] do
  aliases[_G["SLASH_WAYFARER" .. index]] = true
  index = index + 1
end
for _, command in ipairs({ "/qr", "/questrelay", "/way", "/wayfarer", "/wfr", "/wf" }) do
  assert(aliases[command], "Missing guide command " .. command)
end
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

local escortRow = "e1~explore~33~Stranglethorn Vale~~~97331~Zimmix's Great Escape~Escort Zimmix Sputterspark to safety~~0~0~0~0~~0~97331:1:Escort Zimmix Sputterspark to safety"
assert(WFR:ImportGuideString(header .. escortRow))
local escort = WayfarerDB.imported.Test.steps[1]
assert(escort.objectives[1].quest == 97331 and escort.objectives[1].index == 1)
assert(escort.x == nil and escort.y == nil and WFR:BearingTo(escort) == nil)
assert(WFR:StepPositionOnMap(escort, 1) == nil and not WFR:SetWaypoint(escort) and added == 0,
  "the escort's zone and objective reference cannot supply a pin or compass bearing")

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
local firstTurn = {mapID=1415, x=0.51, y=0.47}
local secondTurn = {mapID=1415, x=0.50, y=0.48}
local turn = firstTurn
function WFR:WalkingTarget() return turn end
local placed, removed = {}, {}
TomTom = {
  AddWaypoint = function(_, map, x, y)
    placed[#placed + 1] = { map, x, y }
    return placed[#placed]
  end,
  RemoveWaypoint = function(_, uid) removed[#removed + 1] = uid end,
}
WFR:SetWaypoint(edge)
assert(#placed == 1 and placed[1][1] == 1415 and placed[1][2] == firstTurn.x, "the external waypoint should point at the terrain turn")
WFR:SetWaypoint(edge)
assert(#placed == 1, "the same turn must not create duplicate waypoints")
turn = secondTurn
WFR:SetWaypoint(edge)
assert(#placed == 2 and removed[#removed] == placed[1], "passing a corner replaces the addon's previous turn marker")
function WFR:WalkingTarget() return nil, nil, nil, "In transit" end
assert(not WFR:SetWaypoint(edge) and removed[#removed] == placed[2] and #placed == 2, "boarding clears our walking waypoint")
function WFR:WalkingTarget() return firstTurn end
function CreateVector2D(x, y) return {GetXY=function() return x, y end} end
C_Map = {
  GetBestMapForUnit = function() return 1434 end,
  GetWorldPosFromMapPos = function(map, pos) assert(map == 1415); return 0, pos end,
  GetMapPosFromWorldPos = function(instance, pos, map)
    assert(instance == 0 and map == 1434)
    return map, CreateVector2D(.34, .89)
  end,
}
WFR:SetWaypoint(edge)
assert(placed[3][1] == 1434 and placed[3][2] == .34 and placed[3][3] == .89, "use the player's zone map for a turn in that zone")
print("Waypoint validity and clipboard round trips passed")
