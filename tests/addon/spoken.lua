-- Quest Relay receives the WoW event first. Spoken reads the same live dialog
-- after it; its Read After Accepting mode cannot enqueue before acceptance.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
local eventFrames, create = {}, CreateFrame
CreateFrame=function(...)
  local frame=create(...)
  function frame:RegisterEvent(event) eventFrames[event]=self end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame=create
QuestRelay.Frame={}
QuestRelay:InitDB()
local currentID, npc, text, heldShift = 600, "giver", "The quest offer", false
local spokenPart, autoplay, timers, actions, marks = true, true, {}, {}, {}
function GetQuestID() return currentID end
function UnitGUID() return npc end
function GetQuestText() return text end
GetRewardText,GetProgressText=GetQuestText,GetQuestText
function IsShiftKeyDown() return heldShift end
function QuestRelay:WantedQuest(id) return id==600 end
function QuestRelay:HideRewardMarks() end
function QuestRelay:RefreshRewardMarks() end
function QuestRelay:OnQuestAccepted(id) marks[#marks+1]=id end
function QuestRelay:OnQuestTurnedIn(id) marks[#marks+1]=id end
function IsQuestCompletable() return true end
function GetNumQuestChoices() return 0 end
function AcceptQuest() actions[#actions+1]="accept"; currentID,text=0,"" end
function AcknowledgeAutoAcceptQuest() actions[#actions+1]="ack"; currentID,text=0,"" end
function CompleteQuest() actions[#actions+1]="progress" end
function GetQuestReward(i) assert(i==0); actions[#actions+1]="reward"; currentID,text=0,"" end
C_GossipInfo={GetAvailableQuests=function() return {{questID=600}} end,
  SelectAvailableQuest=function(id) assert(id==600); actions[#actions+1]="select" end}
local function fire(event,...)
  local frame=eventFrames[event]
  if frame then frame:RunScript("OnEvent",event,...) end
end
C_Timer={After=function(delay,fn) timers[#timers+1]={delay=delay,fn=fn} end}
local function flush()
  local batch=timers;timers={}
  for _,timer in ipairs(batch) do timer.fn() end
end
Spoken={GetSource=function() return true end, IsPartOn=function() return spokenPart end}
VoiceOver={Addon={ReadsItself=function() return autoplay end}}
local function reset()
  actions,timers={},{}
  currentID,npc,text,heldShift=600,"giver","The quest offer",false
  QuestRelayDB.settings.autoAccept,QuestRelayDB.settings.autoTurnIn=true,true
end

for _,event in ipairs({"GOSSIP_SHOW","QUEST_GREETING","QUEST_DETAIL","QUEST_PROGRESS","QUEST_COMPLETE"}) do
  reset()
  fire(event)
  assert(#actions==0 and text=="The quest offer", event.." closed the page before Spoken could capture it")
  fire(event) -- several clients report the same page more than once
  flush()
  assert(#actions==1, event.." did not take exactly one automatic action")
end
reset()
npc=nil -- item starter
fire("QUEST_DETAIL")
assert(GetQuestID()==600 and GetQuestText()=="The quest offer")
flush()
assert(actions[1]=="accept" and currentID==0)
fire("QUEST_ACCEPTED",9,600)
assert(marks[#marks]==600, "a Classic log index is not the quest ID")
fire("QUEST_ACCEPTED",600)
assert(marks[#marks]==600)

for _,closedBy in ipairs({"QUEST_FINISHED","QUEST_ACCEPTED","QUEST_TURNED_IN","QUEST_DETAIL","giver","id","settings","shift"}) do
  reset();fire("QUEST_DETAIL")
  if closedBy=="giver" then npc="someone else"
  elseif closedBy=="id" then currentID=601
  elseif closedBy=="settings" then QuestRelayDB.settings.autoAccept=false
  elseif closedBy=="shift" then heldShift=true
  elseif closedBy=="QUEST_DETAIL" then currentID=601;fire("QUEST_DETAIL");fire("QUEST_FINISHED")
  else fire(closedBy,600) end
  flush();assert(#actions==0,"stale action after "..closedBy)
end
reset(); heldShift=true;fire("QUEST_DETAIL");heldShift=false;flush()
assert(#actions==0,"releasing Shift after opening must keep the page manual")
reset();fire("GOSSIP_SHOW");fire("GOSSIP_CLOSED");flush()
assert(#actions==0, "moving away must not select from a closed NPC menu")
reset();fire("GOSSIP_SHOW");fire("QUEST_DETAIL");fire("GOSSIP_CLOSED");flush()
assert(#actions==1 and actions[1]=="accept", "closing an old gossip menu must not cancel the newer offer")
reset(); currentID,text=0,"";fire("QUEST_DETAIL")
assert(#timers==1 and timers[1].delay>=0.5, "unpopulated page globals need time for Spoken's 10-Hz watcher")
currentID,text=600,"The quest offer";flush();assert(actions[1]=="accept")
reset();currentID=0;fire("QUEST_DETAIL");flush()
assert(#actions==0,"an unknown quest cannot be acknowledged")
reset();QuestGetAutoAccept=function() return true end;fire("QUEST_DETAIL");flush()
assert(actions[1]=="ack");QuestGetAutoAccept=nil

for _,off in ipairs({"module","part","autoplay"}) do
  reset();local main=Spoken
  if off=="module" then Spoken=nil elseif off=="part" then spokenPart=false else autoplay=false end
  fire("QUEST_DETAIL");assert(actions[1]=="accept" and #timers==0, off.." should preserve immediate automation")
  Spoken,spokenPart,autoplay=main,true,true
end
reset(); local key="protected quest ID"
function issecretvalue(value) return value==key end
currentID=key;fire("QUEST_DETAIL");flush()
assert(#actions==0,"a protected ID cannot identify a page")
local oldMarks=#marks;fire("QUEST_ACCEPTED",9,key)
assert(#marks==oldMarks,"a hidden Classic quest ID cannot fall back to the log index")
print("Spoken captures quest pages before automatic actions; stale and manual dialogs are protected")
