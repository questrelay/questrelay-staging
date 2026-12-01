-- Exercise the same taxi map event used for discovery and automatic flights.
dofile("tests/addon/frames.lua")
dofile("addon/Wayfarer_Guide/Core.lua")
dofile("addon/Wayfarer_Guide/Profile.lua")
dofile("addon/Wayfarer_Guide/Automation.lua")
local player = "Hunter"
UnitName = function() return player end
GetRealmName = function() return "Forever" end
WayfarerDB = { settings = { autoFly = false } }
function WFR:UpdateProfile() end
function WFR:IsBrowsing() return false end
local step = { id = "discovery", kind = "talk", flightTo = 22, title = "Learn flight point: Thunder Bluff" }
function WFR:CurrentStep() return step end
function WFR:MarkDone(id) self.finished = id end
local rows = {
  { name = "Crossroads, Barrens", state = 0, nodeID = 25, slotIndex = 1 },
  { name = "Thunder Bluff, Mulgore", state = 2, nodeID = 22 },
  { nodeID = 777, state = 1, isMapLayerTransition = true },
}
GetTaxiMapID = function() return 1 end
C_TaxiMap = { GetAllTaxiNodes = function() return rows end }
WFR:OnFlightMapOpened()
local points = WFR:FlightKnowledge()
assert(#points.known == 1 and points.known[1] == 25 and points.unavailable[1] == 22)
assert(not WFR.finished, "opening a different master must not complete discovery")

-- The slot reported by the native taxi interface wins over the map's slots
-- when matching by name. Only genuinely available slots can be selected.
local legacy = { { "Thunder Bluff, Mulgore", "CURRENT" }, { "Crossroads, Barrens", "REACHABLE" } }
NumTaxiNodes = function() return #legacy end
TaxiNodeName = function(slot) return legacy[slot][1] end
TaxiNodeGetType = function(slot) return legacy[slot][2] end
WFR:OnFlightMapOpened()
points = WFR:FlightKnowledge()
assert(WFR.finished == "discovery" and #points.known == 2 and #points.unavailable == 0)
assert(WFR:FlightSlot({ kind = "fly", flightTo = 25 }) == 2)
legacy[2][2] = "DISTANT"
WFR:OnFlightMapOpened()
points = WFR:FlightKnowledge()
assert(#points.known == 2 and points.unavailableFrom[1][1] == 22 and points.unavailableFrom[1][2] == 25)
legacy[2][2] = "REACHABLE"
WFR:OnFlightMapOpened()
assert(#WFR:FlightKnowledge().unavailableFrom == 0)
legacy = { { "Thunder Bluff, Mulgore", "DISTANT" } }
C_TaxiMap = nil
WFR:OnFlightMapOpened()
assert(WFR:FlightKnowledge().known[1] == 22, "a partial map cannot erase an observed discovery")
player = "Mage"
assert(not WFR:FlightKnowledge(), "alts cannot inherit another character's taxi network")
legacy = { { "Booty Bay, Stranglethorn", "CURRENT" }, { "Crossroads, Barrens", "NONE" } }
WFR:OnFlightMapOpened()
points = WFR:FlightKnowledge()
assert(points.known[1] == "Booty Bay, Stranglethorn" and points.unavailable[1] == "Crossroads, Barrens")
legacy = {}
WFR:OnFlightMapOpened()
assert(#WFR:FlightKnowledge().known == 1, "an empty result must not erase other maps")
-- Verify the profile format actually consumed by the desktop app and the
-- online import. Legacy names survive until the app can resolve the catalog.
function WFR:PlayerPos() return "Barrens", 50, 50 end
function WFR:CompletedQuestIds() return {} end
function WFR:QuestLog() return {} end
function WFR:Professions() return {} end
function WFR:RaceID() return 6 end
function WFR:ClassID() return 1 end
UnitLevel = function() return 60 end
date = os.date
assert(WFR:ProfileJSON():find('"flightPoints":{"known":["Booty Bay, Stranglethorn"],"unavailable":["Crossroads, Barrens"]}', 1, true))
player = "Hunter"
assert(WFR:ProfileJSON():find('"known":[22,25]', 1, true))
player = "Unobserved"
assert(not WFR:ProfileJSON():find('"flightPoints"', 1, true))
print("flight observations and discovery passed")
