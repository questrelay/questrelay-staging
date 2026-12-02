-- Replay a same-zone hearth with a guide exported before this fix.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Compass.lua")
SlashCmdList = {}
dofile("addon/QuestRelay_Guide/Commands.lua")

local frames, createFrame = {}, CreateFrame
CreateFrame = function(...)
  local frame = createFrame(...)
  frame.events = {}
  function frame:RegisterEvent(event) self.events[event] = true end
  function frame:RegisterUnitEvent(event, unit) self.events[event] = unit end
  frames[#frames + 1] = frame
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
local function fire(event, ...)
  for _, frame in ipairs(frames) do
    local registered = frame.events[event]
    if registered == true or (registered and registered == (...)) then frame:RunScript("OnEvent", event, ...) end
  end
end

time = os.time
QuestRelay:InitDB()
QuestRelay.Frame = CreateFrame("Frame")
function QuestRelay:Print() end
function QuestRelay:RefreshAll() end
function QuestRelay:UpdateProfile() end
QuestRelayDB.settings.minimapRoute, QuestRelayDB.settings.minimapFarmAreas = false, false
QuestRelay:CreateTicker()

local region = "Stranglethorn Vale"
local place, bind, x, y, onTaxi = "Nesingwary's Expedition", "Grom'gol Base Camp", 0.355, 0.105, false
GetRealZoneText = function() return region end
GetSubZoneText = function() return place end
GetZoneText = GetRealZoneText
GetBindLocation = function() return bind end
UnitOnTaxi = function() return onTaxi end
CreateVector2D = function(px, py)
  return { GetXY = function() return px, py end }
end
C_Map = {
  GetBestMapForUnit = function() return 1434 end,
  GetMapChildrenInfo = function() return {} end,
  GetMapInfo = function(map) if map == 1434 then return { name = "Stranglethorn Vale" } end end,
  GetPlayerMapPosition = function() if x and y then return CreateVector2D(x, y) end end,
  GetWorldPosFromMapPos = function(_, pos)
    local px, py = pos:GetXY()
    return 0, CreateVector2D(px * 6000, py * 6000)
  end,
}

local guide = [[QR1~Booty Bay route~40~60
return~hearth~33~Stranglethorn Vale~27.04~77.31~0~~Hearth to Booty Bay in Stranglethorn Vale~Inn: Skindle · 60 min cooldown
bind~hearth~33~Stranglethorn Vale~27.04~77.31~0~~Set hearthstone: Booty Bay~Bind at the inn in Stranglethorn Vale, then return to the route
flight~fly~33~Stranglethorn Vale~27.04~77.31~0~~Fly to Kargath~From Booty Bay]]
assert(QuestRelay:ImportGuideString(guide))

onTaxi, place, x, y = true, "Booty Bay", 0.2704, 0.7731
fire("ZONE_CHANGED")
QuestRelay.Ticker:RunScript("OnUpdate", 1)
assert(not QuestRelay:IsDone("return"), "passing over the inn on a taxi must leave the return pending")
onTaxi, place, x, y = false, "Nesingwary's Expedition", 0.355, 0.105
fire("HEARTHSTONE_BOUND")
fire("UNIT_SPELLCAST_SUCCEEDED", "player", "wrong-inn", 8690)
place, x, y = "Grom'gol Base Camp", 0.322, 0.293
fire("ZONE_CHANGED")
QuestRelay.Ticker:RunScript("OnUpdate", 1)
assert(not QuestRelay:IsDone("return"), "hearth to a different inn in the same zone must stay pending")

bind = "Booty Bay"
fire("UNIT_SPELLCAST_START", "player", "interrupted", 8690)
fire("UNIT_SPELLCAST_INTERRUPTED", "player", "interrupted", 8690)
fire("UNIT_SPELLCAST_SUCCEEDED", "party1", "party-hearth", 8690)
fire("UNIT_SPELLCAST_SUCCEEDED", "player", "unrelated-spell", 133)
assert(not QuestRelay:IsDone("return"), "interrupted and unrelated casts cannot complete a return")

fire("UNIT_SPELLCAST_SUCCEEDED", "player", "booty-bay-hearth", 8690)
assert(not QuestRelay:IsDone("return"), "the cast finishing before the player changes position is not arrival")
place, x, y = "Booty Bay", 0.2704, 0.7731
fire("ZONE_CHANGED")
QuestRelay.Ticker:RunScript("OnUpdate", 1)
assert(QuestRelay:IsDone("return") and QuestRelay:CurrentStep().id == "bind",
  "a successful Hearthstone trip to Booty Bay within Stranglethorn Vale must advance the imported route")
fire("HEARTHSTONE_BOUND")
assert(QuestRelay:IsDone("bind") and QuestRelay:CurrentStep().id == "flight", "the innkeeper completes the separate bind step")
fire("ZONE_CHANGED")
QuestRelay.Ticker:RunScript("OnUpdate", 1)
assert(not QuestRelay:IsDone("flight"), "standing at the boarding point must leave the flight pending")

-- A guide stuck on the old version must recover after an addon reload at the inn.
QuestRelayDB.progress["Booty Bay route"] = nil
assert(QuestRelay:ImportGuideString(guide))
place, x, y = "", nil, nil
fire("PLAYER_ENTERING_WORLD")
assert(not QuestRelay:IsDone("return"), "an unknown position during loading is not an arrival")
x, y = 0.2704, 0.7731
QuestRelay.Ticker:RunScript("OnUpdate", 1)
assert(QuestRelay:IsDone("return") and QuestRelay:CurrentStep().id == "bind",
  "once position is available the existing hearth step should recover without another cast")

QuestRelayDB.progress["Booty Bay route"] = nil
assert(QuestRelay:ImportGuideString(guide))
region, place, x, y = "Badlands", "Booty Bay", nil, nil
fire("ZONE_CHANGED_NEW_AREA")
assert(not QuestRelay:IsDone("return"), "a matching settlement name in another region cannot confirm a return")
region = "Stranglethorn Vale"
fire("ZONE_CHANGED_NEW_AREA")
assert(QuestRelay:IsDone("return"), "Booty Bay in the expected region must confirm arrival even without indoor coordinates")

local zoneOnly = guide:gsub("Hearth to Booty Bay in Stranglethorn Vale", "Hearth to Stranglethorn Vale")
assert(QuestRelay:ImportGuideString(zoneOnly))
place = "Stranglethorn Vale"
fire("ZONE_CHANGED")
QuestRelay.Ticker:RunScript("OnUpdate", 1)
assert(not QuestRelay:IsDone("return"), "a zone-only destination still needs evidence of arrival at the inn")

-- Card s2117 from the exported 2,037-step guide, followed by its next step.
-- Both settlements have an inn in Stranglethorn Vale.
local savedBind = [[QR1~Confirm the inn~46~60
s2117~hearth~33~Stranglethorn Vale~27.04~77.31~0~~Set hearthstone: Booty Bay~Bind at the inn in Stranglethorn Vale, then return to the route
s775~fly~33~Stranglethorn Vale~26.82~77~0~~Fly to Thorium Point~From Booty Bay via Kargath · about 8 min~0~~75]]
function UnitName() return "Traveler" end
function GetRealmName() return "Forever" end
local function open(label)
  assert(QuestRelay:ImportGuideString(savedBind:gsub("Confirm the inn",label)))
  assert(QuestRelay:CurrentStep().id=="s2117")
end
open("Wrong inn")
region,place,bind,x,y="Stranglethorn Vale","Grom'gol Base Camp","Grom'gol Base Camp",.322,.293
fire("HEARTHSTONE_BOUND")
assert(not QuestRelay:IsDone("s2117"), "binding at Grom'gol must not complete the Booty Bay goal")
bind = "Booty Bay" -- an old bind can still be exposed while the interaction changes
fire("HEARTHSTONE_BOUND")
assert(not QuestRelay:IsDone("s2117"), "the old bind cannot override a different physical inn")
place,x,y = "Booty Bay",.2704,.7731
fire("ZONE_CHANGED");QuestRelay.Ticker:RunScript("OnUpdate",1)
assert(not QuestRelay:IsDone("s2117"),"moving through the already-bound inn does not confirm a new bind")
region,place,bind="Vallée de Strangleronce","Baie-du-Butin","Baie-du-Butin"
QuestRelay.ZoneMaps={[33]=1434}
fire("HEARTHSTONE_BOUND")
assert(QuestRelay:IsDone("s2117"), "a successful bind at the planned map position must work on a localized client")
open("No location")
region,place,bind,x,y=nil,nil,nil,nil,nil
fire("HEARTHSTONE_BOUND")
assert(not QuestRelay:IsDone("s2117"),"an unlocated bind must remain manual")
region,place,bind="Stranglethorn Vale","Booty Bay","Booty Bay"
QuestRelay:SetCurrent("s2117",true)
fire("HEARTHSTONE_BOUND")
assert(not QuestRelay:IsDone("s2117"),"browsing an unfinished step cannot mark it complete")
QuestRelay:SetCurrent("s2117",false)
fire("HEARTHSTONE_BOUND")
assert(QuestRelay:IsDone("s2117"),"the matching named inn and region can confirm a bind when indoor coordinates are missing")
assert(QuestRelay:ImportGuideString(savedBind:gsub("Confirm the inn","Historical bind"):gsub("Set hearthstone: Booty Bay","Set hearthstone")))
fire("HEARTHSTONE_BOUND")
assert(not QuestRelay:IsDone("s2117"), "a vague historical instruction with no position stays manual")
place, x, y = "Booty Bay",.2704,.7731
fire("HEARTHSTONE_BOUND")
assert(QuestRelay:IsDone("s2117"), "the correct coordinates still confirm an old unlabelled bind")
print("hearthstone travel, named and localized bindings, and wrong-inn protection passed")
