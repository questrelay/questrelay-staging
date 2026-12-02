-- Missing coordinates must survive a clipboard round trip without placing a pin.
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Compass.lua")
SlashCmdList = {}
dofile("addon/QuestRelay_Guide/Commands.lua")
assert(SLASH_QUESTRELAY1 == "/qr" and SLASH_QUESTRELAY2 == "/questrelay")
assert(SLASH_QUESTRELAY3 == nil, "Only the two Quest Relay commands should be registered")
time = os.time
QuestRelay:InitDB()
function QuestRelay:Print() end
function QuestRelay:RefreshAll() end
local nativeMapForZone = QuestRelay.MapForZone
function QuestRelay:MapForZone() return 1 end
local added = 0
TomTom = { AddWaypoint = function(_, map, x, y, options)
  assert(map == 1 and x >= 0 and y <= 1 and options.title)
  added = added + 1
  return {}
end }

local header = "QR1~Test~1~60\n"
local row = "s1~travel~1~Badlands~~~0~~Go to Badlands~"
for pass = 1, 2 do
  assert(QuestRelay:ImportGuideString(header .. row))
  local guide = QuestRelayDB.imported.Test
  local step = guide.steps[1]
  assert(step.x == nil and step.y == nil, "Missing waypoint became a fabricated destination")
  assert(QuestRelay:StepPositionOnMap(step, 1) == nil)
  QuestRelay:SetWaypoint(step)
  assert(added == 0)
  row = QuestRelay:EncodeGuideText(guide):match("\n(.+)")
end

local escortRow = "e1~explore~33~Stranglethorn Vale~~~97331~Zimmix's Great Escape~Escort Zimmix Sputterspark to safety~~0~0~0~0~~0~97331:1:Escort Zimmix Sputterspark to safety"
assert(QuestRelay:ImportGuideString(header .. escortRow))
local escort = QuestRelayDB.imported.Test.steps[1]
assert(escort.objectives[1].quest == 97331 and escort.objectives[1].index == 1)
assert(escort.x == nil and escort.y == nil and QuestRelay:BearingTo(escort) == nil)
assert(QuestRelay:StepPositionOnMap(escort, 1) == nil and not QuestRelay:SetWaypoint(escort) and added == 0,
  "the escort's zone and objective reference cannot supply a pin or compass bearing")

local edge = { id = "edge", zoneName = "Badlands", x = 0, y = 100 }
local x, y = QuestRelay:StepPositionOnMap(edge, 1)
assert(x == 0 and y == 1)
QuestRelay:SetWaypoint(edge)
assert(added == 1)
local invalid = {id = "invalid", zoneName = "Badlands", x = -1, y = 120}
assert(QuestRelay:StepPositionOnMap(invalid, 1) == nil)
QuestRelay:SetWaypoint(invalid)
assert(added == 1)
function QuestRelay:CurrentStep() return invalid end
local message
function QuestRelay:Print(text) message = text end
SlashCmdList.QUESTRELAY("way")
assert(message and not message:find("Waypoint set", 1, true), "The command announced a waypoint at an unknown position")

local replacement = {id = edge.id, zoneName = "Badlands", x = 41, y = 32}
QuestRelay:SetWaypoint(edge)
QuestRelay:SetWaypoint(replacement)
assert(added == 3, "Switching guides with shared step IDs kept the old destination")
QuestRelay:SetWaypoint(replacement)
assert(added == 3, "The compass re-created the waypoint for the same step")
local firstTurn = {mapID=1415, x=0.51, y=0.47}
local secondTurn = {mapID=1415, x=0.50, y=0.48}
local turn = firstTurn
function QuestRelay:WalkingTarget() return turn end
local placed, removed = {}, {}
TomTom = {
  AddWaypoint = function(_, map, x, y)
    placed[#placed + 1] = { map, x, y }
    return placed[#placed]
  end,
  RemoveWaypoint = function(_, uid) removed[#removed + 1] = uid end,
}
QuestRelay:SetWaypoint(edge)
assert(#placed == 1 and placed[1][1] == 1415 and placed[1][2] == firstTurn.x, "the external waypoint should point at the terrain turn")
QuestRelay:SetWaypoint(edge)
assert(#placed == 1, "the same turn must not create duplicate waypoints")
turn = secondTurn
QuestRelay:SetWaypoint(edge)
assert(#placed == 2 and removed[#removed] == placed[1], "passing a corner replaces the addon's previous turn marker")
function QuestRelay:WalkingTarget() return nil, nil, nil, "In transit" end
assert(not QuestRelay:SetWaypoint(edge) and removed[#removed] == placed[2] and #placed == 2, "boarding clears our walking waypoint")
function QuestRelay:WalkingTarget() return firstTurn end
function CreateVector2D(x, y) return {GetXY=function() return x, y end} end
C_Map = {
  GetBestMapForUnit = function() return 1434 end,
  GetWorldPosFromMapPos = function(map, pos) assert(map == 1415); return 0, pos end,
  GetMapPosFromWorldPos = function(instance, pos, map)
    assert(instance == 0 and map == 1434)
    return map, CreateVector2D(.34, .89)
  end,
}
QuestRelay:SetWaypoint(edge)
assert(placed[3][1] == 1434 and placed[3][2] == .34 and placed[3][3] == .89, "use the player's zone map for a turn in that zone")

-- A single long walking segment can cross a zone boundary. Its endpoint
-- starts on the continent map, then belongs to the player's local zone.
local playerMap = 1434
C_Map.GetBestMapForUnit = function() return playerMap end
C_Map.GetMapPosFromWorldPos = function(_, _, map)
  if map == 1435 then return map, CreateVector2D(.27, .61) end
  return map, CreateVector2D(1.2, .1)
end
QuestRelay:ClearNavigationWaypoint()
local boundary = {mapID=1415,x=.51,y=.52}
assert(QuestRelay:SetWaypoint(edge, boundary, nil, true) and placed[#placed][1] == 1415)
local continentPin = placed[#placed]
playerMap = 1435
assert(QuestRelay:SetWaypoint(edge, boundary, nil, true) and placed[#placed][1] == 1435 and placed[#placed][2] == .27,
  "the same turn must be projected again when the player enters its zone")
assert(removed[#removed] == continentPin)
local count = #placed
assert(QuestRelay:SetWaypoint(edge, boundary, nil, true) and #placed == count, "a stationary player keeps one waypoint")

-- A temporarily unavailable map API must not make the waypoint disappear
-- until a later step. Retry automatically without calling on each UI tick.
QuestRelay:ClearNavigationWaypoint()
TomTom = nil
local now, attempts, available = 10, 0, false
GetTime = function() return now end
UiMapPoint = {CreateFromCoordinates=function(map,x,y) return {uiMapID=map,position=CreateVector2D(x,y)} end}
C_Map.SetUserWaypoint = function(point)
  attempts = attempts + 1
  assert(point.uiMapID == 1435)
  return available
end
assert(not QuestRelay:SetWaypoint(edge, boundary, nil, true) and attempts == 1)
now = now + .1
assert(not QuestRelay:SetWaypoint(edge, boundary, nil, true) and attempts == 1)
now, available = now + 5, true
assert(QuestRelay:SetWaypoint(edge, boundary, nil, true) and attempts == 2, "retry a failed game waypoint after the map loads")
assert(QuestRelay:SetWaypoint(edge, boundary, nil, true) and attempts == 2)

-- Ordinary NPC cards can have an outdoor pin without a terrain polyline.
-- Entering an instance must retire that external marker until the player exits.
dofile("addon/QuestRelay_Guide/DungeonData.lua")
dofile("addon/QuestRelay_Guide/Walking.lua")
local inside, native = false, nil
IsInInstance = function() return inside end
C_Map.SetUserWaypoint = function(point) native = point end
C_Map.GetUserWaypoint = function() return native end
C_Map.ClearUserWaypoint = function() native = nil end
local npc = {id="mining", kind="collect", zone=33, zoneName="Stranglethorn Vale", x=41.55, y=43.48}
assert(QuestRelay:SetWaypoint(npc) and native)
inside = true
local _, _, _, reason = QuestRelay:WalkingTarget(npc)
assert(reason == "Inside instance" and not QuestRelay:SetWaypoint(npc) and not native, "an outdoor NPC still has a waypoint inside the dungeon")
inside = false
assert(QuestRelay:SetWaypoint(npc) and native, "leaving the instance restores the current objective's waypoint")
-- With the compass hidden the player may still set Quest Relay's waypoint by
-- command. At a portal, zone events call RefreshCompass without an OnUpdate.
QuestRelay.Compass = {Hide=function() end}
QuestRelayDB.settings.compass=false
QuestRelay:RefreshCompass()
assert(native, "a hidden compass must preserve an explicit outdoor waypoint")
inside=true
QuestRelay:RefreshCompass()
assert(not native, "retire a hidden compass's outdoor waypoint when entering the dungeon")
inside=false
assert(QuestRelay:SetWaypoint(npc))
local other=UiMapPoint.CreateFromCoordinates(1,.25,.75)
native=other
inside=true
QuestRelay:RefreshCompass()
assert(native==other, "preserve the replacement set by the player")
inside=false
local uid, removed={},nil
TomTom = {AddWaypoint=function() return uid end, RemoveWaypoint=function(_,key) removed=key end}
assert(QuestRelay:SetWaypoint(npc))
inside=true
QuestRelay:RefreshCompass()
assert(removed==uid and native==other, "remove only Quest Relay's TomTom pin across the portal")
-- QR1 also accepts a zone name without an area ID. Its native map can still
-- resolve to Feralas while the player is inside and the API caches the exterior.
TomTom=nil
QuestRelay.MapForZone=nativeMapForZone
QuestRelay.mapIndex={Feralas=QuestRelay.ZoneMaps[357]}
assert(QuestRelay:ImportGuideString("QR1~Old route~1~60\ns1~turnin~~Feralas~76.18~43.83~4120~The Strength of Corruption~Turn in: The Strength of Corruption~To Talo Thornhoof"))
local handin=QuestRelayDB.imported["Old route"].steps[1]
assert(handin.zone==0 and handin.zoneName=="Feralas")
assert(not QuestRelay:SetWaypoint(handin) and native==other, "name-only outdoor steps must respect the instance boundary")
local _,_,_,why=QuestRelay:BearingTo(handin)
assert(why=="Inside instance")
inside=false
assert(QuestRelay:SetWaypoint(handin) and native.uiMapID==QuestRelay.ZoneMaps[357], "the native outdoor waypoint must resume on exit")
inside=true
QuestRelay:RefreshCompass()
assert(native==nil, "a hidden legacy waypoint must also be retired")
print("Waypoint validity, portal cleanup and clipboard round trips passed")
