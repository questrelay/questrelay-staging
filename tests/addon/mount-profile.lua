-- Exercise the profile actually written on logout and read by the desktop app.
dofile("tests/addon/frames.lua")
date, time = os.date, os.time
QuestRelay = {}
QuestRelayDB = {}
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Profile.lua")
local events, create = nil, CreateFrame
CreateFrame = function(...) events = create(...); return events end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame = create

local guid, build = "Player-1-New", 71139
local inspections = 0
local outside, instance, canIgnoreIndoor, collected = true, false, true, true
local canSummon, hidden, spell = true, false, 18990
UnitGUID = function() return guid end
UnitName = function() return "Rider" end
UnitRace = function() return "Tauren", "Tauren", 6 end
UnitClass = function() return "Warrior", "WARRIOR", 1 end
UnitLevel = function() return 49 end
GetRealmName = function() return "Forever" end
GetBuildInfo = function() return "1.60.1", tostring(build) end
IsOutdoors = function() return outside end
IsIndoors = function() return not outside end
IsInInstance = function() return instance, instance and "party" or "none" end
IsSwimming, IsFlying, UnitOnTaxi = function() return false end, function() return false end, function() return false end
C_MountJournal = {
  GetMountIDs = function() inspections=inspections+1; return {27} end,
  GetMountInfoByID = function() return "Brown Kodo", spell, nil, false, canSummon, nil, nil, nil, nil, hidden, collected end,
  GetMountUsabilityByID = function(_, checkIndoors)
    if checkIndoors then return outside and canSummon, "Unavailable here" end
    return canIgnoreIndoor
  end,
}
function QuestRelay:PlayerPos() return nil, 44.46, 59.10, 17 end
function QuestRelay:PlayerReady() return true end
for _,method in ipairs({"CompletedQuestIds", "Professions", "QuestLog", "Reputations", "EquippedTrinkets", "EquippedGear"}) do
  QuestRelay[method] = function() return {} end
end
local function exported()
  events:RunScript("OnEvent", "PLAYER_LOGOUT")
  assert(QuestRelayProfile.json == QuestRelayProfileJSON and QuestRelayProfileJSON:find('"zone":17',1,true))
  return QuestRelayProfileJSON:find('"usableMountSpells":[18990]',1,true) ~= nil
end
outside, canSummon = false, false
assert(not exported(), "a fresh indoor profile cannot discover a mount")
outside, canSummon = true, true
events:RunScript("OnEvent", "ZONE_CHANGED_INDOORS")
local scans = inspections
assert(scans == 1, "leaving the inn records outdoor proof during normal play")
events:RunScript("OnEvent", "ZONE_CHANGED")
assert(inspections == scans, "subsequent area changes do not rescan the collection")

outside, canSummon = false, false
assert(exported(), "a verified outdoor mount survives a later inn export when the journal confirms outdoor eligibility")
instance = true
assert(exported(), "the indoor logout retains eligible mounts for outdoor legs beyond the instance")
guid = "Player-1-Namesake"
assert(not exported(), "another character on the same account must establish its own outdoor proof")
guid, build = "Player-1-New", 71140
assert(not exported(), "a different client build needs fresh evidence")
build, canIgnoreIndoor = 71139, false
assert(not exported(), "an explicit current refusal never grants a speed")
canIgnoreIndoor, hidden = true, true
assert(not exported(), "a hidden entry cannot supply a speed")
outside, instance, hidden, canSummon = true, false, false, true
assert(exported())
outside, canSummon, collected = false, false, false
assert(not exported(), "the mount was removed from the collection")
collected = true
assert(not exported(), "regaining an entry requires observing it outdoors again")
outside, canSummon = true, true
assert(exported())
outside, canSummon, spell = false, false, 23249
assert(not exported(), "a changed journal mount-to-spell association cannot confer a faster speed")
print("Outdoor mount evidence, inn and dungeon profile export, ownership and current eligibility passed")
