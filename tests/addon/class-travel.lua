dofile("tests/addon/frames.lua")
date, time = os.date, os.time
QuestRelay, QuestRelayDB = {}, {}
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Profile.lua")
local events, create = nil, CreateFrame
CreateFrame = function(...) events = create(...); return events end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame = create
UnitGUID = function() return "Player-1-Traveller" end
UnitName = function() return "Traveller" end
UnitRace = function() return "Tauren", "Tauren", 6 end
GetRealmName = function() return "Forever" end
local classId, level, build = 7, 35, 71139
local spell, cost, mana, cast, run = 2645, 100, 150, 1000, 7
local known, usable, cooldown, aura, outdoors, dead, mounted = true, true, 0, nil, true, false, false
local hidden = {}
issecretvalue = function(value) return rawequal(value, hidden) end
UnitClass = function() return "Shaman", "SHAMAN", classId end
UnitLevel = function() return level end
UnitPower = function(unit, type) assert(unit=="player" and type==0); return mana end
GetBuildInfo = function() return "1.60.1", tostring(build) end
IsOutdoors, IsMounted = function() return outdoors end, function() return mounted end
IsInInstance, IsFlying, IsSwimming, UnitOnTaxi, UnitInVehicle, UnitAffectingCombat = function() return false end, function() return false end, function() return false end, function() return false end, function() return false end, function() return false end
UnitIsDeadOrGhost = function() return dead end
GetUnitSpeed = function(unit) assert(unit=="player"); return 0, run, 7, 4 end
C_SpellBook = { IsSpellKnown=function(id) return id==spell and known end }
C_Spell = {
  GetSpellInfo=function(id) return {spellID=id,castTime=cast} end,
  IsSpellUsable=function(id) assert(id==spell); return usable, not usable end,
  GetSpellPowerCost=function() return {{type=0,cost=cost,minCost=cost,costPerSec=0,requiredAuraID=0}} end,
  GetSpellCooldown=function() return {isEnabled=true,startTime=0,duration=cooldown} end,
}
C_UnitAuras = {GetPlayerAuraBySpellID=function(id) assert(id==spell); return aura end}
local nativePosition = QuestRelay.PlayerPos
function QuestRelay:PlayerPos() return "The Barrens", 44, 59, 17 end
function QuestRelay:PlayerReady() return true end
for _,method in ipairs({"CompletedQuestIds", "Professions", "QuestLog", "Reputations", "EquippedTrinkets", "EquippedGear"}) do
  QuestRelay[method] = function() return {} end
end
local function snapshot()
  QuestRelayProfileJSON=nil
  events:RunScript("OnEvent","PLAYER_LOGOUT")
  assert(QuestRelayProfileJSON and QuestRelayProfileJSON==QuestRelayProfile.json)
  local json=QuestRelayProfileJSON:match('"classTravel":{([^}]*)}')
  if not json then return end
  local out={}
  for key,value in json:gmatch('"(%w+)":([^,}]+)') do
    if value=="true" or value=="false" then out[key]=value=="true" else out[key]=tonumber(value) end
  end
  return out
end
local s=assert(snapshot(),"learned, affordable Ghost Wolf must survive actual logout export")
assert(s.spellId==2645 and s.build==71139 and s.castMs==1000 and s.manaCost==100 and s.mana==150 and s.level==35 and s.canActivate and not s.active)
-- The same native logout snapshot cannot establish an indoor doorway and an outdoor cast.
do
  dofile("addon/QuestRelay_Guide/DungeonData.lua")
  local outdoorPosition, outside = QuestRelay.PlayerPos, IsInInstance
  QuestRelay.PlayerPos = nativePosition
  IsInInstance = function() return true end
  GetRealZoneText = function() return "Hache-tripes" end
  GetInstanceInfo = function() return "Hache-tripes","party",1,"",5,0,false,429 end
  UnitPosition = function() return -65.6559,159.561,-3.4647,429 end
  assert(not snapshot() and QuestRelayProfileJSON:find('"instanceExit":{"trigger":3190,"build":71139}',1,true))
  IsInInstance = outside
  assert(not snapshot() and not QuestRelayProfileJSON:find('"instanceExit"',1,true),
    "during a loading transition the indoor map has no outdoor departure to accelerate")
  QuestRelay.PlayerPos = outdoorPosition
  GetRealZoneText, GetInstanceInfo, UnitPosition = nil, nil, nil
  assert(snapshot(),"an outdoor logout must resume reporting the usable spell")
end
usable,mana=false,99
assert(not snapshot(),"insufficient mana cannot fund a first cast")
run=9.8
aura={spellId=2645,sourceUnit="player",isHelpful=true,duration=0,expirationTime=0}
s=assert(snapshot(),"already-active Ghost Wolf needs no new cast")
assert(s.active and not s.canActivate and s.mana==99)
run=7
assert(not snapshot(),"a slowed active form is not proven to deliver its bonus")
run=9.8
aura.sourceUnit="party1"
assert(not snapshot(),"another unit's aura cannot prove a travel form")
aura.sourceUnit="player"
aura.duration=15
assert(not snapshot(),"temporary effect cannot certify continuous movement")
aura=nil
usable,mana,run=true,150,7
classId,spell,cast,cost=11,783,0,86
s=assert(snapshot(),"a trained druid's actual percentage mana cost is used")
assert(s.manaCost==86 and s.castMs==0)
classId,spell,cast,cost=3,5118,0,40
s=assert(snapshot(),"a trained hunter can activate an affordable aspect")
assert(s.manaCost==40 and s.castMs==0)
C_MountJournal = {
  GetMountIDs=function() return {27} end,
  GetMountInfoByID=function() return "Brown Kodo",18990,nil,false,true,nil,nil,nil,nil,false,true end,
  GetMountUsabilityByID=function() return true end,
}
s=assert(snapshot())
assert(QuestRelayProfileJSON:find('"usableMountSpells":[18990]',1,true) and s.spellId==5118,
  "mount ownership is recorded independently from a presently usable class ability")
cooldown=1.5; assert(not snapshot(),"the current GCD blocks starting the spell immediately")
cooldown=0; known=false; assert(not snapshot(),"class and level do not prove training")
known=true; mounted=true; assert(not snapshot(),"a mount must not supply the evidence for class movement")
mounted=false; outdoors=false; assert(not snapshot(),"a town or instance snapshot supplies no active outdoor travel evidence")
outdoors=true; dead=true; assert(not snapshot(),"ghost movement speed is not a class travel mode")
dead=false; build=71140; assert(not snapshot(),"newer builds require new spell evidence")
build=71139; cost=0; assert(not snapshot(),"a temporary free cast is not repeatable proof")
cost=40; mana=hidden; assert(not snapshot(),"secret client values cannot be exported")
mana=150; C_UnitAuras.GetPlayerAuraBySpellID=nil; assert(not snapshot(),"unreadable aura status is not an inactive form")
print("Class travel profile, effective cast cost, active self-buff and unsafe states passed")
