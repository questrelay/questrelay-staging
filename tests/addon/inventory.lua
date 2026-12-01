QuestRelay = {}
dofile("addon/QuestRelay_Guide/Profile.lua")
assert(QuestRelay:BagItems() == nil)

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
assert(QuestRelay:BagItems()[3829] == 3)
C_Container.GetContainerNumFreeSlots = function(bag) return 1, bag == 0 and 0 or 32 end
C_Item = { GetItemInfo = function(id) assert(id == 3829); return "Frost Oil", nil, nil, nil, nil, nil, nil, 5 end }
local _, free, stacks = QuestRelay:BagItems()
assert(free == 1 and stacks[3829] == 5, "specialty bags must not contribute free slots")
C_Container.GetContainerNumFreeSlots = function() return 0, 0 end
_, free = QuestRelay:BagItems()
assert(free == 0, "full bags have known zero capacity")
C_Container.GetContainerNumFreeSlots = function() return 1 end
_, free = QuestRelay:BagItems()
assert(free == nil, "unknown bag type must leave capacity unavailable")
C_Item = nil
C_Container.GetContainerItemInfo = function() return { stackCount = 1 } end
assert(QuestRelay:BagItems() == nil, "unavailable item ID must invalidate a partial snapshot")

C_Container = nil
GetContainerNumSlots = function() return 1 end
GetContainerItemInfo = function() return 111, 2, nil, nil, nil, nil, "|Hitem:4389:0|h[Gyrochronatom]|h" end
assert(QuestRelay:BagItems()[4389] == 4)
GetContainerItemInfo = function() return nil end
assert(next(QuestRelay:BagItems()) == nil, "known empty bags have a valid empty snapshot")

local profile = { questsDone = {}, questLog = {}, professions = {}, reputations = {} }
UnitRace = function() return "Skyborne", "Skyborne" end
UnitFactionGroup = function() return "Horde" end
assert(QuestRelay:RaceID() == 96, "older race API identifies a Windshaper by faction")
UnitFactionGroup = function() return "Alliance" end
assert(QuestRelay:RaceID() == 95, "older race API identifies a High Order Skyborne by faction")
UnitRace = function() return "localized", "Skyborne", 96 end
assert(QuestRelay:RaceID() == 96, "prefer the numeric client race ID")
function QuestRelay:BuildProfile() return profile end
profile.moneyCopper = 0
assert(QuestRelay:ProfileJSON():find('"moneyCopper":0', 1, true))
profile.moneyCopper = 123456
assert(QuestRelay:ProfileJSON():find('"moneyCopper":123456', 1, true))
do
  local previousTime = GetTime
  GetTime = function() return 100 end
  C_Container = { GetItemCooldown = function(id) assert(id == 6948); return 50, 120, 1 end }
  profile.hearthCooldownSeconds = QuestRelay:HearthCooldownSeconds()
  assert(profile.hearthCooldownSeconds == 70 and QuestRelay:ProfileJSON():find('"hearthCooldownSeconds":70', 1, true))
  C_Container = nil
  GetItemCooldown = function() return 0, 0, 1 end
  assert(QuestRelay:HearthCooldownSeconds() == 0)
  GetItemCooldown = nil
  assert(QuestRelay:HearthCooldownSeconds() == nil)
  GetTime = previousTime
end
assert(not QuestRelay:ProfileJSON():find('"bagItems"', 1, true))
profile.bagItems = {}
assert(QuestRelay:ProfileJSON():find('"bagItems":{}', 1, true))
profile.bagItems = { [4389] = 4, [3829] = 3 }
assert(QuestRelay:ProfileJSON():find('"bagItems":{"3829":3,"4389":4}', 1, true))
profile.bagFreeSlots, profile.bagStackSizes = 0, { [4389] = 5 }
assert(QuestRelay:ProfileJSON():find('"bagFreeSlots":0', 1, true))
assert(QuestRelay:ProfileJSON():find('"bagStackSizes":{"4389":5}', 1, true))
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Automation.lua")
local player = "First"
UnitName = function() return player end
GetRealmName = function() return "Forever" end
QuestRelayDB = { completedQuestIds = { [999] = true } }
QuestRelay:InitDB()
QuestRelay:OnQuestTurnedIn(348)
player = "Second"
C_QuestLog = { GetAllCompletedQuestIDs = function() return { 123 } end }
local done = QuestRelay:CompletedQuestIds()
assert(#done == 1 and done[1] == 123, "an alt must export only its own quest history")
C_QuestLog.GetAllCompletedQuestIDs = nil
player = "First"
done = QuestRelay:CompletedQuestIds()
assert(#done == 1 and done[1] == 348, "the original character retains observed turn-ins without client history")
QuestRelayGuides = { route = { steps = {
  { questName = "Stranglethorn Fever", quest = 348 }, { questName = "Stranglethorn Fever", quest = 349 },
} } }
C_QuestLog.GetNumQuestLogEntries = function() return 1 end
C_QuestLog.GetInfo = function() return { title = "Stranglethorn Fever" } end
local entry = QuestRelay:QuestLog()[1]
assert(entry.title == "Stranglethorn Fever" and not entry.questId, "a title-only export leaves the quest ID for the catalog to resolve")
dofile("addon/QuestRelay_Guide/DungeonData.lua")
profile.knownSpells = { 1229432, 1230171 }
assert(QuestRelay:ProfileJSON():find('"knownSpells":[1229432,1230171]', 1, true), "learned quest recipes must reach the desktop profile")
C_SpellBook = { IsSpellKnown = function(id) return id == 1229432 end }
IsPlayerSpell = function(id) return id == 1230171 end
IsSpellKnown = function() error("unavailable") end
local spells, checked = QuestRelay:KnownQuestSpells()
assert(#spells == 2 and spells[1] == 1229432 and spells[2] == 1230171, "only confirmed spells from the quest gates are reported")
profile.checkedSpells = checked
assert(#checked == #QuestRelay.QuestGateSpells and QuestRelay:ProfileJSON():find('"checkedSpells":[', 1, true))
C_SpellBook, IsPlayerSpell = nil, nil
assert(QuestRelay:QuestSpellKnown(20219) == nil, "an unavailable spellbook cannot establish an unlearned school")
print("Bag snapshots and profile export passed")
do
  local open = false
  GetProfessions = function() return nil, 12, nil, 15 end
  GetProfessionInfo = function(i)
    if i == 12 then return "Dépeçage", nil, 300, 300, nil, nil, 393, 10 end
    return "Fishing", nil, 220, 225, nil, nil, 356
  end
  SKINNING = "Dépeçage"
  GetNumSkillLines = function() return open and 4 or 1 end
  ExpandSkillHeader = function(i) assert(i == 1); open = true end
  CollapseSkillHeader = function(i) assert(i == 1); open = false end
  GetSkillLineInfo = function(i)
    if i == 1 then return "Professions", true, open end
    if i == 2 then return "Dépeçage", false, nil, 300, 70, 10, 300 end
    if i == 3 then return "Fishing", false, nil, 220, 70, 25, 225 end
    return "Mining", false, nil, 150, 70, -5, 225
  end
  local function byID()
    local rows = QuestRelay:Professions()
    assert(#rows == 3 and not open, "merge both APIs and restore the skills pane")
    local result = {}
    for _, p in ipairs(rows) do result[p.id] = p end
    return result, rows
  end
  local p, rows = byID()
  assert(p[393].bonus == 10 and p[393].skill == 300 and p[356].bonus == 25 and p[186].bonus == -5)
  profile.professions = rows
  assert(QuestRelay:ProfileJSON():find('"bonus":10', 1, true))
  GetProfessions, GetProfessionInfo = nil, nil
  p = byID()
  assert(p[393].bonus == 10 and p[393].name == "Dépeçage" and p[356].bonus == 25)
  GetNumSkillLines, GetSkillLineInfo, ExpandSkillHeader, CollapseSkillHeader, SKINNING = nil, nil, nil, nil, nil
  GetProfessions = function() return { 1 } end
  GetProfessionInfo = function() return "Skinning", nil, 300, 300 end
  local unknown = QuestRelay:Professions()[1]
  assert(unknown.id == 393 and unknown.bonus == nil and unknown.skill == 300)
  GetProfessions, GetProfessionInfo = nil, nil
end
do
  C_QuestLog.GetInfo = function() return { title = "Pyrewood Ambush", questID = 452 } end
  C_QuestLog.IsFailed = function(id) return id == 452 end
  profile.questLog = QuestRelay:QuestLog()
  assert(profile.questLog[1].failed and QuestRelay:ProfileJSON():find('"failed":true', 1, true),
    "a failed encounter must be exported for route planning")
  assert(not QuestRelay:QuestLogIndex("Pyrewood Ambush", 452), "a failed attempt cannot advance a guide objective")
  C_QuestLog.IsFailed, C_QuestLog.GetInfo = nil, nil
  GetQuestLogTitle = function() return "Pyrewood Ambush", 18, nil, 0, false, false, -1, 0, 452 end
  assert(QuestRelay:QuestLog()[1].failed, "legacy -1 marks a failed attempt")
  GetQuestLogTitle = nil
end
do
  function QuestRelay:QuestLogCount() return 1 end
  function QuestRelay:QuestLogInfo() return {questID=3364,title="Scalding Mornbrew Delivery"} end
  function QuestRelay:QuestObjectives() return {} end
  function QuestRelay:QuestReadyForTurnIn() return false end
  C_QuestLog.GetTimeAllowed = function(id) assert(id == 3364); return 300, 293 end
  profile.questLog = QuestRelay:QuestLog()
  assert(profile.questLog[1].timeLeftSeconds == 7)
  assert(QuestRelay:ProfileJSON():find('"timeLeftSeconds":7', 1, true))
  C_QuestLog.GetTimeAllowed = nil
  GetQuestLogTimeLeft = function(index) assert(index == 1); return 4 end
  assert(QuestRelay:QuestLog()[1].timeLeftSeconds == 4)
  GetQuestLogTimeLeft = nil
  assert(QuestRelay:QuestLog()[1].timeLeftSeconds == nil)
end
