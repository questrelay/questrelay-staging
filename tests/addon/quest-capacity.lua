-- Exercise NPC and item offers from a 2,037-step guide through native events.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
SlashCmdList={}
dofile("addon/QuestRelay_Guide/Commands.lua")
local events, create={}, CreateFrame
CreateFrame=function(...)
  local frame=create(...)
  function frame:RegisterEvent(key) events[key]=self end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
local function fire(event,...) events[event]:RunScript("OnEvent",event,...) end
time=os.time
function UnitName() return "Traveler" end
function GetRealmName() return "Forever" end
QuestRelay:InitDB()
QuestRelay.Frame=CreateFrame("Frame")
function QuestRelay:RefreshAll() end
function QuestRelay:RefreshUI() end
function QuestRelay:UpdateProfile() end
function QuestRelay:Print() end
function QuestRelay:RefreshNpcMarkers() end
function QuestRelay:InvalidateNpcMarkers() end
local held,shown,max=40,47,40
Constants={QuestLogConsts={MAXIMUM_NUM_QUESTS_LOG_CAN_ACCEPT=40}}
local offered,accepted,acks,selections,turnins,uses,clock=7341,0,0,0,0,0,0
local availableTurnIn=false
C_QuestLog={
  GetNumQuestLogEntries=function() return shown,held end,
  GetMaxNumQuestsCanAccept=function() return max end,
  GetInfo=function() return {title="Header",isHeader=true} end,
}
function GetQuestID() return offered end
function AcceptQuest() accepted=accepted+1 end -- no QUEST_ACCEPTED when the server refuses
function AcknowledgeAutoAcceptQuest() acks=acks+1 end
C_GossipInfo={
  GetAvailableQuests=function() return {{questID=offered}} end,
  SelectAvailableQuest=function() selections=selections+1 end,
  GetActiveQuests=function() return availableTurnIn and {{questID=123,isComplete=true}} or {} end,
  SelectActiveQuest=function(id) assert(id==123);turnins=turnins+1 end
}
function GetTime() return clock end
GetContainerNumSlots=function(bag) return bag==0 and 1 or 0 end
GetContainerItemID=function() return 11818 end
UseContainerItem=function() uses=uses+1 end

assert(QuestRelay:ImportGuideString([[QR1~Trade~48~60
trade~accept~1637~Orgrimmar~75.05~23.13~7341~A Fair Trade~Accept: A Fair Trade~From Bounty Hunter Kolark
shells~collect~1637~Orgrimmar~52~82~7341~A Fair Trade~Buy Thorium Shells ×200 at the auction house~For A Fair Trade]]))
for i=1,3 do fire("GOSSIP_SHOW"); fire("QUEST_DETAIL") end
assert(selections==0 and accepted==0 and not QuestRelay:IsDone("trade"),
  "a full log must leave the NPC offer alone instead of reselecting and accepting it")
availableTurnIn=true;fire("GOSSIP_SHOW");availableTurnIn=false
assert(turnins==1,"full logs must still permit a hand-in")
QuestGetAutoAccept=function() return true end
fire("QUEST_DETAIL")
assert(acks==1 and not QuestRelay:IsDone("trade"),"acknowledge the server's auto-accepted dialog even at capacity")
QuestGetAutoAccept=nil
held=39
fire("GOSSIP_SHOW");fire("QUEST_DETAIL");fire("QUEST_LOG_UPDATE")
assert(selections==1 and accepted==1 and QuestRelay:CurrentStep().id=="trade",
  "headers do not fill the log, and an unanswered request cannot unlock shopping")
fire("QUEST_ACCEPTED",13,7341)
assert(QuestRelay:CurrentStep().id=="shells","the actual acceptance event unlocks the shopping card")

local itemFields={"key","accept","51","Searing Gorge","43.12","40.37","4451","The Key to Freedom","Loot: The Key to Freedom","Kill Dark Iron Taskmaster, loot the quest starter, then use it to accept the quest"}
for i=11,15 do itemFields[i]="" end
itemFields[16]="11818"
assert(QuestRelay:ImportGuideString("QR1~Key~48~60\n"..table.concat(itemFields,"~")))
offered,held=4451,40
for i=1,3 do clock=i*9;fire("QUEST_LOG_UPDATE") end
assert(uses==0 and not QuestRelay:IsDone("key"),"a full quest log cannot keep opening the starter from your bags")
held=39
clock=45;fire("QUEST_LOG_UPDATE");assert(uses==1 and not QuestRelay:IsDone("key"))
fire("QUEST_ACCEPTED",14,4451);assert(QuestRelay:IsDone("key"))

-- A late quest-log update is equally valid proof if QUEST_ACCEPTED was missed.
assert(QuestRelay:ImportGuideString("QR1~Early login~48~60\n"..table.concat(itemFields,"~")))
held=40
C_QuestLog.GetInfo=function(slot) return slot==1 and {title="The Key to Freedom",questID=4451} or {title="Header",isHeader=true} end
fire("QUEST_LOG_UPDATE")
assert(QuestRelay:IsDone("key") and uses==1,"an existing quest is recognized even in a full log")

-- Older clients report a different capacity, or just a count of visible rows.
Constants=nil
C_QuestLog.GetNumQuestLogEntries=function() return 29 end
C_QuestLog.GetMaxNumQuestsCanAccept=nil
GetNumQuestLogEntries=function() return 29,20 end
MAX_QUESTS=20
assert(QuestRelay:QuestLogFull(),"a populated legacy count can fill gaps in the modern API")
GetNumQuestLogEntries=function() return 29,19 end
assert(not QuestRelay:QuestLogFull(),"visible rows and headings never consume an extra slot")
GetNumQuestLogEntries=function() return 29 end
assert(not QuestRelay:QuestLogFull(),"a missing actual count must leave the decision to the client")
MAX_QUESTS=nil
GetNumQuestLogEntries=function() return 45,40 end
assert(not QuestRelay:QuestLogFull(),"an unavailable log limit must not be guessed")

print("Full logs leave NPC and item offers manual; real acceptance alone advances the route")
