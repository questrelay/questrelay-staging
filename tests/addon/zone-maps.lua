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
