-- Exercise the same taxi map event used for discovery and automatic flights.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/DungeonData.lua")
dofile("addon/QuestRelay_Guide/Profile.lua")
dofile("addon/QuestRelay_Guide/Automation.lua")
local player = "Hunter"
UnitName = function() return player end
GetRealmName = function() return "Forever" end
QuestRelayDB = { settings = { autoFly = false } }
function QuestRelay:UpdateProfile() end
function QuestRelay:IsBrowsing() return false end
local step = { id = "discovery", kind = "talk", flightTo = 22, title = "Learn flight point: Thunder Bluff" }
function QuestRelay:CurrentStep() return step end
function QuestRelay:MarkDone(id) self.finished = id end
local rows = {
  { name = "Crossroads, Barrens", state = 0, nodeID = 25, slotIndex = 1 },
  { name = "Thunder Bluff, Mulgore", state = 2, nodeID = 22 },
  { nodeID = 777, state = 1, isMapLayerTransition = true },
}
GetTaxiMapID = function() return 1 end
C_TaxiMap = { GetAllTaxiNodes = function() return rows end }
QuestRelay:OnFlightMapOpened()
local points = QuestRelay:FlightKnowledge()
assert(#points.known == 1 and points.known[1] == 25 and points.unavailable[1] == 22)
assert(not QuestRelay.finished, "opening a different master must not complete discovery")

-- The slot reported by the native taxi interface wins over the map's slots
-- when matching by name. Only genuinely available slots can be selected.
local legacy = { { "Thunder Bluff, Mulgore", "CURRENT" }, { "Crossroads, Barrens", "REACHABLE" } }
NumTaxiNodes = function() return #legacy end
TaxiNodeName = function(slot) return legacy[slot][1] end
TaxiNodeGetType = function(slot) return legacy[slot][2] end
QuestRelay:OnFlightMapOpened()
points = QuestRelay:FlightKnowledge()
assert(QuestRelay.finished == "discovery" and #points.known == 2 and #points.unavailable == 0)
assert(QuestRelay:FlightSlot({ kind = "fly", flightTo = 25 }) == 2)
legacy[2][2] = "DISTANT"
QuestRelay:OnFlightMapOpened()
points = QuestRelay:FlightKnowledge()
assert(#points.known == 2 and points.unavailableFrom[1][1] == 22 and points.unavailableFrom[1][2] == 25)
legacy[2][2] = "REACHABLE"
QuestRelay:OnFlightMapOpened()
assert(#QuestRelay:FlightKnowledge().unavailableFrom == 0)
legacy = { { "Thunder Bluff, Mulgore", "DISTANT" } }
C_TaxiMap = nil
QuestRelay:OnFlightMapOpened()
assert(QuestRelay:FlightKnowledge().known[1] == 22, "a partial map cannot erase an observed discovery")
player = "Mage"
assert(not QuestRelay:FlightKnowledge(), "alts cannot inherit another character's taxi network")
legacy = { { "Booty Bay, Stranglethorn", "CURRENT" }, { "Crossroads, Barrens", "NONE" } }
QuestRelay:OnFlightMapOpened()
points = QuestRelay:FlightKnowledge()
assert(points.known[1] == "Booty Bay, Stranglethorn" and points.unavailable[1] == "Crossroads, Barrens")
legacy = {}
QuestRelay:OnFlightMapOpened()
assert(#QuestRelay:FlightKnowledge().known == 1, "an empty result must not erase other maps")
-- Verify the profile format actually consumed by the desktop app and the
-- online import. Legacy names survive until the app can resolve the catalog.
function QuestRelay:PlayerPos() return "Barrens", 50, 50 end
function QuestRelay:CompletedQuestIds() return {} end
function QuestRelay:QuestLog() return {} end
function QuestRelay:Professions() return {} end
function QuestRelay:RaceID() return 6 end
function QuestRelay:ClassID() return 1 end
UnitLevel = function() return 60 end
date = os.date
assert(not QuestRelay:ProfileJSON():find('"playerGuid"', 1, true))
UnitGUID = function(unit) assert(unit == "player"); return "Player-1-ACDC" end
assert(QuestRelay:ProfileJSON():find('"playerGuid":"Player-1-ACDC"', 1, true))
assert(QuestRelay:ProfileJSON():find('"flightPoints":{"known":["Booty Bay, Stranglethorn"],"unavailable":["Crossroads, Barrens"]}', 1, true))
player = "Hunter"
assert(QuestRelay:ProfileJSON():find('"known":[22,25]', 1, true))
player = "Unobserved"
assert(not QuestRelay:ProfileJSON():find('"flightPoints"', 1, true))
print("flight observations and discovery passed")

player = "Tower visitor"
rows = {
  { name = "Plaguewood Tower", state = 0, nodeID = 84, slotIndex = 1 },
  { name = "Eastwall Tower", state = 1, nodeID = 86, slotIndex = 2 },
  { name = "Northpass Tower", state = 1, nodeID = 85, slotIndex = 3 },
}
C_TaxiMap = { GetAllTaxiNodes = function() return rows end }
QuestRelay:OnFlightMapOpened()
assert(#QuestRelay:FlightKnowledge().availableFrom == 0, "a map snapshot does not prove a native offer")
legacy = { { "Plaguewood Tower", "CURRENT" }, { "Eastwall Tower", "REACHABLE" } }
QuestRelay:OnFlightMapOpened()
local offered = QuestRelay:FlightKnowledge().availableFrom
assert(#offered == 1 and offered[1][1] == 84 and offered[1][2] == 86, "only the offered native destination qualifies")
assert(QuestRelay:ProfileJSON():find('"availableFrom":[[84,86]]', 1, true))
player = "Other tower visitor"
assert(not QuestRelay:FlightKnowledge(), "the other faction and other characters cannot inherit a native offer")
player = "Tower visitor"
legacy[2][2] = "DISTANT"
QuestRelay:OnFlightMapOpened()
assert(#QuestRelay:FlightKnowledge().availableFrom == 0, "a withdrawn flight fails closed")
assert(not QuestRelay:ProfileJSON():find('"availableFrom"', 1, true))
print("Scripted taxi overrides require an actual reachable slot at that same flight master")
