-- Exercise NPC and item offers from a saved guides through native events.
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
local offered,accepted,acks,selections,turnins,uses,clock=606,0,0,0,0,0,0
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

-- Scaring Shaky (606) is a normal type-2 NPC offer in the Forever quest packet.
local npcPickup=[=[pickup~accept~33~Stranglethorn Vale~27.78~77.07~606~Scaring Shaky~Accept: Scaring Shaky~From "Sea Wolf" MacKinley]=]
local giblets="giblets~collect~33~Stranglethorn Vale~33.48~65.45~606~Scaring Shaky~Collect Mistvale Giblets ×5~Loot from Elder Mistvale Gorilla"
assert(QuestRelay:ImportGuideString("QR1~Mistvale~48~60\n"..npcPickup.."\n"..giblets))
for i=1,3 do fire("GOSSIP_SHOW"); fire("QUEST_DETAIL") end
assert(selections==0 and accepted==0 and not QuestRelay:IsDone("pickup"),
  "a full log must leave the NPC offer alone instead of reselecting and accepting it")
availableTurnIn=true;fire("GOSSIP_SHOW");availableTurnIn=false
assert(turnins==1,"full logs must still permit a hand-in")
QuestGetAutoAccept=function() return true end
fire("QUEST_DETAIL")
assert(acks==1 and not QuestRelay:IsDone("pickup"),"acknowledge the server's auto-accepted dialog even at capacity")
QuestGetAutoAccept=nil
held=39
fire("GOSSIP_SHOW");fire("QUEST_DETAIL");fire("QUEST_LOG_UPDATE")
assert(selections==1 and accepted==1 and QuestRelay:CurrentStep().id=="pickup",
  "headers do not fill the log, and an unanswered request cannot unlock the next objective")
fire("QUEST_ACCEPTED",13,606)
assert(QuestRelay:CurrentStep().id=="giblets","the actual acceptance event unlocks collection")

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


-- Drive the visible tracker and compass through the native log event.
dofile("addon/QuestRelay_Guide/Walking.lua")
dofile("addon/QuestRelay_Guide/WalkingMaps.lua")
dofile("addon/QuestRelay_Guide/UI.lua")
dofile("addon/QuestRelay_Guide/Compass.lua")
QuestRelay.Frame=nil
function GetLocale() return "enUS" end
QuestRelayDB.settings.compass=true
QuestRelay:CreateUI()
QuestRelay:CreateCompass()
C_QuestLog.GetInfo=function() return {title="Header",isHeader=true} end
local reads=0
C_QuestLog.GetNumQuestLogEntries=function() reads=reads+1;return shown,held end
MAX_QUESTS=40
held=40
for _, row in ipairs({
  {npcPickup, 'From "Sea Wolf" MacKinley'},
  {table.concat(itemFields,"~"), "Kill Dark Iron Taskmaster"},
}) do
  assert(QuestRelay:ImportGuideString("QR1~Pickup notice~48~60\n"..row[1]))
  QuestRelay:ShowUI()
  QuestRelay:RefreshCompass()
  fire("QUEST_LOG_UPDATE")
  assert(QuestRelay.StepKind:GetText():find("Quest log full (40/40)",1,true),
    "the pickup card must say why the quest cannot be accepted")
  assert(QuestRelay.StepDetail:GetText():find(row[2],1,true),
    "the tracker keeps the actual contact or item source")
  assert(QuestRelay.CompassSub:GetText():find(row[2],1,true)
    and QuestRelay.CompassSub:GetText():find("Quest log full (40/40)",1,true)
    and QuestRelay.Compass.navigationStep==QuestRelay:CurrentStep(),
    "the compass keeps the contact or source and waypoint beside the slot count")
  local beforeMovement=reads
  QuestRelay.Compass:RunScript("OnUpdate",0.2)
  assert(reads==beforeMovement,"compass bearing updates must not poll quest slots")
  QuestRelay:HideUI()
  held=39
  fire("QUEST_LOG_UPDATE")
  assert(not QuestRelay.CompassSub:GetText():find("Quest log full",1,true),"a free slot clears the compass while the panel is closed")
  QuestRelay:ShowUI()
  assert(not QuestRelay.StepKind:GetText():find("Quest log full",1,true),"a free slot clears the tracker")
  held=40
  MAX_QUESTS=nil
  fire("QUEST_LOG_UPDATE")
  assert(not QuestRelay.StepKind:GetText():find("Quest log full",1,true),"an unknown client limit cannot produce a notice")
  MAX_QUESTS=40
  local state=QuestRelay:State()
  state.browsing=true
  fire("QUEST_LOG_UPDATE")
  assert(not QuestRelay.CompassSub:GetText():find("Quest log full",1,true),"browsing another pickup does not claim it blocks the route")
  state.browsing=false
end

print("Full logs leave NPC and item offers manual; real acceptance alone advances the route")
