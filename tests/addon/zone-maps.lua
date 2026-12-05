-- The guide uses English area names. A localized client identifies maps by UI map ID.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/DungeonData.lua")
dofile("addon/QuestRelay_Guide/Compass.lua")
dofile("addon/QuestRelay_Guide/Profile.lua")

local currentMap, realName, inside = 1434, "Vallée de Strangleronce", false
local positions = {[1434]={0.42,0.63}, [9999]={0.80,0.10}}
local maps = {
  [1434]={name=realName,parentMapID=1415},
  [9999]={name="Sous-carte",parentMapID=1434},
  [10000]={name="Instance",parentMapID=1415},
}
C_Map = {
  GetBestMapForUnit=function() return currentMap end,
  GetMapInfo=function(id) return maps[id] end,
  GetPlayerMapPosition=function(id) local p=positions[id]; if p then return {x=p[1],y=p[2]} end end,
  GetMapChildrenInfo=function() return {} end,
}
GetRealZoneText=function() return realName end
IsInInstance=function() return inside end
UnitLevel=function() return 30 end
UnitName=function() return "Arin" end
UnitClass=function() return "Mage","MAGE",8 end
UnitRace=function() return "Human","Human",1 end
date=os.date
QuestRelay:InitDB()
function QuestRelay:QuestLog() return {} end
function QuestRelay:Professions() return {} end
local pin={zone=33,zoneName="Stranglethorn Vale",x=42,y=63}
local x,y=QuestRelay:StepPositionOnMap(pin,1434)
assert(x == .42 and y == .63, "English guide lost its waypoint on a localized map")
assert(QuestRelay:MapForZone(realName) == 1434, "older guides can resolve a localized map name")
local function captured()
  local name,px,py,area=QuestRelay:PlayerPos()
  return name,px,py,area
end
local name,px,py,area=captured()
assert(area == 33 and px == 42 and py == 63 and name == realName, "profile must export the area ID of its coordinates")
assert(QuestRelay:BuildProfile().zone == 33)
assert(QuestRelay:ProfileJSON():find('"zone":33,"zoneName":"Vallée de Strangleronce","x":42.00,"y":63.00',1,true))
currentMap=9999
name,px,py,area=captured()
assert(area == 33 and px == 42 and py == 63, "a sub-map's local coordinates cannot be used as outdoor coordinates")
positions[1434]=nil
name,px,py,area=captured()
assert(area == 33 and not px and not py, "an outdoor zone may be known even without its position")
currentMap,inside,realName=10000,true,"Instance"
positions[10000]={0.15,0.35}
name,px,py,area=captured()
assert(not area and not px and not py and name == realName, "a dungeon floor must stay separate from its outdoor map")
GetInstanceInfo = function() return realName, "party", 0, "", 5, 0, false, 2959 end
name,px,py,area=captured()
assert(area == 16544 and name == realName and not px and not py, "the City of Dalaran must retain its identity across languages")
assert(QuestRelay:ProfileJSON():find('"zone":16544,"zoneName":"Instance","x":null,"y":null',1,true))
currentMap, inside, realName=1434,false,"Tram des profondeurs"
do
  local run = {id="run1",kind="dungeon",title="Run Uldaman",dungeonId=1337}
  local active, browsing, dead, instanceWorld = run, false, false, 70
  local oldCurrent, oldBrowsing, oldDone = QuestRelay.CurrentStep, QuestRelay.IsBrowsing, QuestRelay.IsDone
  QuestRelay.CurrentStep = function() return active end
  QuestRelay.IsBrowsing = function() return browsing end
  QuestRelay.IsDone = function() return false end
  UnitIsDeadOrGhost = function() return dead end
  GetInstanceInfo = function() return "Uldaman","party",0,"",5,0,false,instanceWorld end
  assert(not QuestRelay:InsidePlannedDungeon(run), "an exterior entrance is not an arrival")
  inside = true
  assert(QuestRelay:InsidePlannedDungeon(run) and QuestRelay:DisplayStepTitle(run) == "Inside Uldaman")
  instanceWorld = 189
  assert(not QuestRelay:InsidePlannedDungeon(run), "another instance does not count")
  instanceWorld, run.dungeonId, run.title = 429, 10022, "Run Dire Maul"
  assert(not QuestRelay:InsidePlannedDungeon(run), "the shared map cannot establish a particular wing")
  run.dungeonId,run.title = 1337,"Run Uldaman"
  instanceWorld,dead = 70,true
  assert(not QuestRelay:InsidePlannedDungeon(run), "a ghost has not arrived for a run")
  dead,browsing = false,true
  assert(not QuestRelay:InsidePlannedDungeon(run), "preview never reports arrival")
  browsing = false
  active = {id="run2",kind="dungeon",title="Run Uldaman",dungeonId=1337}
  assert(not QuestRelay:InsidePlannedDungeon(run) and QuestRelay:InsidePlannedDungeon(active))
  active.dungeonId = nil
  assert(not QuestRelay:InsidePlannedDungeon(active), "old guides need an explicit ID")
  inside = false
  active.dungeonId = 1337
  assert(QuestRelay:DisplayStepTitle(active) == "Run Uldaman", "outdoors restores the entrance guidance")
  QuestRelay.CurrentStep, QuestRelay.IsBrowsing, QuestRelay.IsDone = oldCurrent, oldBrowsing, oldDone
  UnitIsDeadOrGhost = nil
end
GetInstanceInfo = function() return realName, "none", 0, "", 0, 0, false, 369 end
name,px,py,area=captured()
assert(area == 2257 and not px and not py, "the tram interior cannot reuse outdoor coordinates")
local function tramPosition(north, west, z, world)
  UnitPosition = function() return north, west, z, world end
  return QuestRelay:ProfileJSON()
end
assert(tramPosition(76.03,10.50,-4.30,369):find('"tramPlatform":1537',1,true), "the Ironforge platform is identified inside the tram")
assert(tramPosition(80.16,2490.88,-1.86,369):find('"tramPlatform":1519',1,true), "the Stormwind platform is identified inside the tram")
assert(not tramPosition(0,0,0,369):find('"tramPlatform"',1,true), "the missing-position sentinel is not a platform")
assert(not tramPosition(4.5,2490.8,0,369):find('"tramPlatform"',1,true), "a tram car near the Stormwind station cannot confirm an exit")
assert(not tramPosition(76,1250,-4,369):find('"tramPlatform"',1,true), "no city can be inferred midway through a trip")
assert(not tramPosition(76,10,-4,0):find('"tramPlatform"',1,true), "a position on another physical map cannot identify a platform")
UnitPosition = function() error("not available here") end
assert(not QuestRelay:ProfileJSON():find('"tramPlatform"',1,true), "a restricted API must not interrupt profile capture")
-- Localized instance name, no outdoor percentages. Only this build's mapped floor is evidence.
inside,realName=true,"Une aile de donjon"
local map, build=189,"71139"
GetInstanceInfo=function() return realName,"party",1,"",5,0,false,map end
GetBuildInfo=function() return "1.60.1",build end
local function at(n,w,z,world)
  UnitPosition=function() return n,w,z,world end
  return QuestRelay:ProfileJSON():match('"instanceExit":{"trigger":(%d+),"build":71139}')
end
local tested={
  {189,602,1687.57,1040.09,20.9829,1687.27,1050.09,18.6773},
  {189,604,853.679,1308.1,19.6714,853.179,1319.18,18.6714},
  {189,606,1608.65,-308.97,20.7824,1608.1,-318.919,18.6714},
  {189,608,253.601,-196.804,21.0385,253.672,-206.624,18.6773},
  {429,3190,-55.9658,159.867,-3.46206,-65.6559,159.561,-3.4647},
  {429,3193,255.249,-9.05606,-2.58737,254.92,-19.463,-2.5596},
}
for _,d in ipairs(tested) do
  map=d[1]
  assert(tonumber(at(d[3],d[4],d[5],map))==d[2],"missing verified exit "..d[2])
  assert(tonumber(at(d[6],d[7],d[8],map))==d[2],"missing arrival at the inside of the doorway "..d[2])
  assert(not at(d[3],d[4],d[5]+8,map),"another floor coincides in XY")
  assert(not at(d[4],d[3],d[5],map),"swapped world axes cannot match")
  assert(not at(d[3],d[4],d[5],189+429-map),"position belongs to a different world")
end
-- Native map ID, physical position, instance type and localized name must describe the same frame.
map=189
local nativeInfo=GetInstanceInfo
inside=false
assert(not at(1687.57,1040.09,20.9829,map),"stale world ID during transition from a party instance")
inside=true
GetInstanceInfo=function() return realName,"none",0,"",0,0,false,map end
assert(not at(1687.57,1040.09,20.9829,map),"incomplete native party type")
GetInstanceInfo=function() return "Scholomance","party",1,"",5,0,false,map end
assert(not at(1687.57,1040.09,20.9829,map),"mix of old and new localized instance names")
GetInstanceInfo=nativeInfo
-- Even a position on the right floor cannot choose between overlapping records.
map=189
local doors=QuestRelay.InstanceDoors[map].doors
table.insert(doors,doors[1])
assert(not at(1687.57,1040.09,20.9829,map))
table.remove(doors)
map=429
assert(not at(24.56,159.45,-3.47,429),"Dire Maul 3191 has no certified exterior approach")
map=70
assert(not at(-228.193,34.1602,-39.2339,70) and not at(-213.72,370.607,-35.3887,70),
  "neither Classic Uldaman doorway has a matched trigger in this Forever build")
map,build=189,"80000"
assert(not at(1687.57,1040.09,20.9829,189),"a different client build cannot inherit a doorway")
build="71139"
assert(not at(nil,0,0,189))
assert(not at(0/0,1040.09,20.9829,189))
UnitPosition=function() error("protected position") end
assert(not QuestRelay:ProfileJSON():find('"instanceExit"',1,true))
-- Resume the regular outdoor-map tests below.
inside=false
GetInstanceInfo=nil
currentMap,realName=10000,"Vallée de Strangleronce"
name,px,py,area=captured()
assert(not area and not px and not py, "unidentified floor coordinates cannot be interpreted as percentages of Stranglethorn")
local savedMap=C_Map
C_Map=nil
QuestRelay.mapIndex=nil
assert(not QuestRelay:MapForZone(realName))
C_Map=savedMap
currentMap=1434
assert(QuestRelay:MapForZone(realName)==1434, "a map lookup during loading cannot poison the legacy name index")
currentMap=nil
WorldMapFrame={IsShown=function() return true end}
GetPlayerMapPosition=function() return .05,.06 end
name,px,py,area=captured()
assert(not px and not py, "the global currently browsed map cannot supply an unconfirmed player position")
print("Guide pins and character locations use their own map coordinate system")
