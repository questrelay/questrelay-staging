-- Two real turn-in receipts for Stormwind's Additional Runecloth must complete
-- one batched visit, even when the same exchange appears at a later visit.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
local create, events = CreateFrame, {}
CreateFrame = function(...)
  local frame = create(...)
  function frame:RegisterEvent(event) events[event] = self end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame = create
SlashCmdList = {}
dofile("addon/QuestRelay_Guide/Commands.lua")
time, GetTime = os.time, os.clock
function GetRealmName() return "Realm" end
local player = "Donor"
function UnitName(unit) if unit == "player" then return player end end
QuestRelay:InitDB()
QuestRelay.Frame = CreateFrame("Frame")
QuestRelay.RefreshAll = function() end
QuestRelay.Print = function() end
QuestRelay.RepeatableQuests = {[7796]=true}
local function send(event, id) events[event]:RunScript("OnEvent",event,id) end
local base = "Additional Runecloth"
local function card(id, count)
  return {id=id, kind="reputation", quest=7796, questName=base, title="Turn in "..base.." ×"..count}
end
local first, nextVisit = card("visit1",2),card("visit2",3)
local heading = {id="intro",kind="reputation",quest=0,title="Level 60 reputation: Stormwind to Exalted",
  detail="41,900 / 42,000 reputation."}
local guide = {id="donations",name="Stormwind donations",steps={heading,first,{id="later",kind="travel"},nextVisit}}
QuestRelayGuides, QuestRelayActive = {[guide.name]=guide},guide.name
local function count(step, have, needed)
  local progress, target = QuestRelay:DeliveryProgress(step)
  assert(progress == have and target == needed, tostring(progress).."/"..tostring(target))
  local rows = QuestRelay:CompassObjectives(step)
  assert(QuestRelay:ObjectiveCountText(rows[1].objective) == have.."/"..needed)
end
send("QUEST_TURNED_IN",7825) -- another capital's quest has exactly the same title
assert(QuestRelay:CurrentStep() == heading and not QuestRelay:IsDone("visit1"))
send("QUEST_TURNED_IN",7796)
assert(QuestRelay:CurrentStep() == first and QuestRelay:IsDone("intro"))
assert(not QuestRelay:IsDone("visit1"),"one of two deliveries should keep this visit open")
count(first,1,2)
player = "Alt"; count(first,0,2); player = "Donor"
QuestRelay:InitDB()
send("UPDATE_FACTION")
QuestRelay:CheckCurrentObjectives(true)
count(first,1,2)
QuestRelay:SetCurrent("visit2",true) -- browsing should not steal a receipt
send("QUEST_TURNED_IN",7796)
assert(QuestRelay:CurrentStep() == nextVisit and QuestRelay:IsBrowsing())
assert(QuestRelay:FirstUndone().id == "later")
count(nextVisit,0,3)
QuestRelay:SetCurrent("later")
assert(QuestRelay:IsDone("visit1"),"two observed Stormwind runecloth donations must complete the first visit")
assert(QuestRelay:CurrentStep().id == "later" and not QuestRelay:IsDone("visit2"))

send("QUEST_TURNED_IN",7796) -- a further hand-in during travel does not pre-pay a later visit
count(nextVisit,0,3)
QuestRelay:MarkDone("later",true)
send("QUEST_TURNED_IN",7796)
count(nextVisit,1,3)
QuestRelay:ResetProgress()
count(first,0,2); count(nextVisit,0,3)
assert(not QuestRelay:DeliveryCount({kind="reputation",quest=7796,questName=base,title="Farm "..base.." ×2"}))
assert(not QuestRelay:DeliveryCount({kind="turnin",quest=7796,deliveryCount=2}))
assert(QuestRelay:DeliveryCount({kind="reputation",quest=7796,questName=base,title="Turn in "..base}) == 1)

-- Import an older QR1, partially finish it and import the same itinerary with
-- the new structured field. Progress and the character-owned guide survive.
local raw = "QR1~Imported donations~60~60~1\ns1~reputation~1519~Stormwind~44~73~7796~"..base.."~Turn in "..base.." ×2~"
assert(QuestRelay:ImportGuideString(raw))
local imported = QuestRelay:GetGuide().steps[1]
assert(not imported.deliveryCount)
send("QUEST_TURNED_IN",7796)
count(imported,1,2)
local encoded = QuestRelay:EncodeGuideText(QuestRelay:GetGuide())
assert(encoded:match("~2$") and QuestRelay:ImportGuideString(encoded))
assert(QuestRelay:GetGuide().steps[1] == imported and imported.deliveryCount == 2)
send("QUEST_TURNED_IN",7796)
assert(QuestRelay:IsDone("s1"))
QuestRelay:Unmark("s1")
count(imported,0,2)

-- A typed exchange does not depend on the title's language or its punctuation.
imported.title = "Stoff abgeben"
send("QUEST_TURNED_IN",7796)
count(imported,1,2)
-- Render both actual in-game views from the partially completed exchange.
dofile("addon/QuestRelay_Guide/Profile.lua")
dofile("addon/QuestRelay_Guide/UI.lua")
dofile("addon/QuestRelay_Guide/Compass.lua")
QuestRelay.Frame = nil
QuestRelay:CreateUI()
QuestRelay:CreateCompass()
QuestRelay:RefreshUI()
QuestRelay:RefreshCompass()
assert(QuestRelay.FocusCount.text == "1/2" and QuestRelay.CompassFocusCount.text == "1/2")
assert(not QuestRelay:DeliveryCount({kind="reputation",quest=7796,questName=base,title="Turn in "..base.." at the bank"}))
-- An explicit standing goal remains an alternative when reputation comes from elsewhere.
imported.reputationTarget = {faction=72,name="Stormwind",points=42000}
function QuestRelay:LiveFactionStanding(faction) assert(faction == 72); return 42000 end
send("UPDATE_FACTION")
assert(QuestRelay:IsDone("s1"))
count(imported,1,2)
print("Batched hand-ins follow actual quest receipts and preserve each visit across reloads and imports")
