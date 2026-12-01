WFR = {}
dofile("addon/Wayfarer_Guide/Profile.lua")
assert(WFR:BagItems() == nil)

NUM_BAG_SLOTS = 1
C_Container = {
  GetContainerNumSlots = function(bag)
    assert(bag == 0 or bag == 1, "only carried containers should be scanned")
    return 2
  end,
  GetContainerItemInfo = function(bag, slot)
    if slot == 1 then return { itemID = 3829, stackCount = bag + 1 } end
  end,
}
assert(WFR:BagItems()[3829] == 3)
C_Container.GetContainerNumFreeSlots = function(bag) return 1, bag == 0 and 0 or 32 end
C_Item = { GetItemInfo = function(id) assert(id == 3829); return "Frost Oil", nil, nil, nil, nil, nil, nil, 5 end }
local _, free, stacks = WFR:BagItems()
assert(free == 1 and stacks[3829] == 5, "specialty bags must not contribute free slots")
C_Container.GetContainerNumFreeSlots = function() return 0, 0 end
_, free = WFR:BagItems()
assert(free == 0, "full bags have known zero capacity")
C_Container.GetContainerNumFreeSlots = function() return 1 end
_, free = WFR:BagItems()
assert(free == nil, "unknown bag type must leave capacity unavailable")
C_Item = nil
C_Container.GetContainerItemInfo = function() return { stackCount = 1 } end
assert(WFR:BagItems() == nil, "unavailable item ID must invalidate a partial snapshot")

C_Container = nil
GetContainerNumSlots = function() return 1 end
GetContainerItemInfo = function() return 111, 2, nil, nil, nil, nil, "|Hitem:4389:0|h[Gyrochronatom]|h" end
assert(WFR:BagItems()[4389] == 4)
GetContainerItemInfo = function() return nil end
assert(next(WFR:BagItems()) == nil, "known empty bags have a valid empty snapshot")

local profile = { questsDone = {}, questLog = {}, professions = {}, reputations = {} }
UnitRace = function() return "Skyborne", "Skyborne" end
UnitFactionGroup = function() return "Horde" end
assert(WFR:RaceID() == 96, "older race API identifies a Windshaper by faction")
UnitFactionGroup = function() return "Alliance" end
assert(WFR:RaceID() == 95, "older race API identifies a High Order Skyborne by faction")
UnitRace = function() return "localized", "Skyborne", 96 end
assert(WFR:RaceID() == 96, "prefer the numeric client race ID")
function WFR:BuildProfile() return profile end
profile.moneyCopper = 0
assert(WFR:ProfileJSON():find('"moneyCopper":0', 1, true))
profile.moneyCopper = 123456
assert(WFR:ProfileJSON():find('"moneyCopper":123456', 1, true))
do
  local previousTime = GetTime
  GetTime = function() return 100 end
  C_Container = { GetItemCooldown = function(id) assert(id == 6948); return 50, 120, 1 end }
  profile.hearthCooldownSeconds = WFR:HearthCooldownSeconds()
  assert(profile.hearthCooldownSeconds == 70 and WFR:ProfileJSON():find('"hearthCooldownSeconds":70', 1, true))
  C_Container = nil
  GetItemCooldown = function() return 0, 0, 1 end
  assert(WFR:HearthCooldownSeconds() == 0)
  GetItemCooldown = nil
  assert(WFR:HearthCooldownSeconds() == nil)
  GetTime = previousTime
end
assert(not WFR:ProfileJSON():find('"bagItems"', 1, true))
profile.bagItems = {}
assert(WFR:ProfileJSON():find('"bagItems":{}', 1, true))
profile.bagItems = { [4389] = 4, [3829] = 3 }
assert(WFR:ProfileJSON():find('"bagItems":{"3829":3,"4389":4}', 1, true))
profile.bagFreeSlots, profile.bagStackSizes = 0, { [4389] = 5 }
assert(WFR:ProfileJSON():find('"bagFreeSlots":0', 1, true))
assert(WFR:ProfileJSON():find('"bagStackSizes":{"4389":5}', 1, true))
dofile("tests/addon/frames.lua")
dofile("addon/Wayfarer_Guide/Core.lua")
dofile("addon/Wayfarer_Guide/Automation.lua")
local player = "First"
UnitName = function() return player end
GetRealmName = function() return "Forever" end
WayfarerDB = { completedQuestIds = { [999] = true } }
WFR:InitDB()
WFR:OnQuestTurnedIn(348)
player = "Second"
C_QuestLog = { GetAllCompletedQuestIDs = function() return { 123 } end }
local done = WFR:CompletedQuestIds()
assert(#done == 1 and done[1] == 123, "an alt must export only its own quest history")
C_QuestLog.GetAllCompletedQuestIDs = nil
player = "First"
done = WFR:CompletedQuestIds()
assert(#done == 1 and done[1] == 348, "the original character retains observed turn-ins without client history")
WayfarerGuides = { route = { steps = {
  { questName = "Stranglethorn Fever", quest = 348 }, { questName = "Stranglethorn Fever", quest = 349 },
} } }
C_QuestLog.GetNumQuestLogEntries = function() return 1 end
C_QuestLog.GetInfo = function() return { title = "Stranglethorn Fever" } end
local entry = WFR:QuestLog()[1]
assert(entry.title == "Stranglethorn Fever" and not entry.questId, "a title-only export leaves the quest ID for the catalog to resolve")
dofile("addon/Wayfarer_Guide/DungeonData.lua")
profile.knownSpells = { 1229432, 1230171 }
assert(WFR:ProfileJSON():find('"knownSpells":[1229432,1230171]', 1, true), "learned quest recipes must reach the desktop profile")
C_SpellBook = { IsSpellKnown = function(id) return id == 1229432 end }
IsPlayerSpell = function(id) return id == 1230171 end
IsSpellKnown = function() error("unavailable") end
local spells, checked = WFR:KnownQuestSpells()
assert(#spells == 2 and spells[1] == 1229432 and spells[2] == 1230171, "only confirmed spells from the quest gates are reported")
profile.checkedSpells = checked
assert(#checked == #WFR.QuestGateSpells and WFR:ProfileJSON():find('"checkedSpells":[', 1, true))
C_SpellBook, IsPlayerSpell = nil, nil
assert(WFR:QuestSpellKnown(20219) == nil, "an unavailable spellbook cannot establish an unlearned school")
print("Bag snapshots and profile export passed")
do
  C_QuestLog.GetInfo = function() return { title = "Pyrewood Ambush", questID = 452 } end
  C_QuestLog.IsFailed = function(id) return id == 452 end
  profile.questLog = WFR:QuestLog()
  assert(profile.questLog[1].failed and WFR:ProfileJSON():find('"failed":true', 1, true),
    "a failed encounter must be exported for route planning")
  assert(not WFR:QuestLogIndex("Pyrewood Ambush", 452), "a failed attempt cannot advance a guide objective")
  C_QuestLog.IsFailed, C_QuestLog.GetInfo = nil, nil
  GetQuestLogTitle = function() return "Pyrewood Ambush", 18, nil, 0, false, false, -1, 0, 452 end
  assert(WFR:QuestLog()[1].failed, "legacy -1 marks a failed attempt")
  GetQuestLogTitle = nil
end
do
  function WFR:QuestLogCount() return 1 end
  function WFR:QuestLogInfo() return {questID=3364,title="Scalding Mornbrew Delivery"} end
  function WFR:QuestObjectives() return {} end
  function WFR:QuestReadyForTurnIn() return false end
  C_QuestLog.GetTimeAllowed = function(id) assert(id == 3364); return 300, 293 end
  profile.questLog = WFR:QuestLog()
  assert(profile.questLog[1].timeLeftSeconds == 7)
  assert(WFR:ProfileJSON():find('"timeLeftSeconds":7', 1, true))
  C_QuestLog.GetTimeAllowed = nil
  GetQuestLogTimeLeft = function(index) assert(index == 1); return 4 end
  assert(WFR:QuestLog()[1].timeLeftSeconds == 4)
  GetQuestLogTimeLeft = nil
  assert(WFR:QuestLog()[1].timeLeftSeconds == nil)
end
