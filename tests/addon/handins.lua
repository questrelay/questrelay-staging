-- Drive the actual quest window and gossip handlers, including a clipboard-only install.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
local events, create = {}, CreateFrame
CreateFrame = function(...)
  local frame = create(...)
  function frame:RegisterEvent(e) events[e] = self end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame = create
QuestRelay:InitDB()
QuestRelay.Frame = CreateFrame("Frame")
local id, guideQuest, holdings, money, standing, shift = 4449, 100, {}, 0, {}, false
local accept, selected = 0, 0
function GetQuestID() return id end
function IsShiftKeyDown() return shift end
function IsQuestCompletable() return true end -- not objective proof on an offer
function GetNumQuestItems() return 1 end
function GetQuestItemLink() return "|Hitem:4306:0|h[Silk Cloth]|h" end
function GetQuestItemInfo() return "Silk Cloth", 1, 15 end
function GetMoney() return money end
function QuestRelay:CurrentStep() return {quest=guideQuest} end
function QuestRelay:LiveFactionStanding(faction) return standing[faction] end
function QuestRelay:BagItemCount(item) return holdings[item] or 0 end
function AcceptQuest() accept = accept + 1 end
C_GossipInfo = {GetAvailableQuests=function() return {{questID=id}} end,
  SelectAvailableQuest=function(q) assert(q == id); selected = selected + 1 end}
local function allowed(expected)
  local old = accept
  local menus = selected
  events.QUEST_DETAIL:RunScript("OnEvent","QUEST_DETAIL")
  events.GOSSIP_SHOW:RunScript("OnEvent","GOSSIP_SHOW")
  assert(accept-old == (expected and 1 or 0), "wrong offer decision for " .. id)
  assert(selected-menus == (expected and 1 or 0), "wrong gossip decision for " .. id)
end
holdings[4306] = 15
allowed(false)
-- A data addon produced by an old desktop could include incomplete item rows.
QuestRelayQuestItems = {[4449]={{4306,15}},[2953]={{9308,1}}}
allowed(false)
guideQuest = id; allowed(true); guideQuest = 100
dofile("addon/QuestRelay_Guide/Handins.lua")
allowed(false) -- the bundled catalog stays authoritative even with the old Guides.lua loaded
QuestRelayQuestItems = nil
id = 7824; holdings[14047]=59; allowed(false)
holdings[14047]=60; allowed(true)
id = 2953; holdings[9308]=1; money=299; allowed(false)
money=300; allowed(true)
id = 1369; for _,item in ipairs(QuestRelayCompleteHandins[id].items) do holdings[item[1]]=item[2] end
standing[93]=2999;allowed(false);standing[93]=nil;allowed(false);standing[93]=3000;allowed(true)
id = 7737;for _,item in ipairs(QuestRelayCompleteHandins[id].items) do holdings[item[1]]=item[2] end
standing[59]=9000;allowed(false);standing[59]=8999;allowed(true)
shift=true;allowed(false);shift=false
QuestRelayDB.settings.autoAccept=false;allowed(false)

QuestRelayDB.settings.autoAccept=true
-- A player can already carry turn-in items when they first meet the destination NPC.
do
  local steps = {{id="travel",kind="travel"},{id="intro",kind="accept",quest=239},
    {id="delivery",kind="turnin",quest=239}}
  local route = {name="Westbrook",id="westbrook",steps=steps}
  time = os.time
  QuestRelayGuides, QuestRelayActive = {[route.name]=route}, route.name
  id=11; holdings[782]=8
  allowed(false)
  guideQuest=11; allowed(false); guideQuest=100 -- browsing ahead still leaves the real introduction open
  local state = QuestRelay:State()
  state.done.intro=true
  allowed(false)
  state.done.delivery=true
  allowed(true)

  -- Across factions, shared objectives and bundled dungeon rewards also belong
  -- to the itinerary. A verified previous turn-in releases a stale quest row.
  id=844; holdings[5087]=7
  steps[2]={id="shared",kind="collect",quest=123,objectives={{quest=860,index=1}}}
  allowed(false)
  state.turnedIn={[860]=true}; allowed(true); state.turnedIn=nil
  steps[2]={id="bundle",kind="dungeon",rewards={{id=860}}}
  allowed(false)
  C_QuestLog={IsQuestFlaggedCompleted=function(q) return q==860 end}
  allowed(true); C_QuestLog=nil

  -- Elemental and Dragonscale Leatherworking are alternative specializations.
  id=5146
  for _,item in ipairs(QuestRelayCompleteHandins[id].items) do holdings[item[1]]=item[2] end
  steps[2]={id="train",kind="accept",quest=5145}
  allowed(false)
  -- A manually opened quest can be ready to reward. Protect the other branch
  -- at the final interaction as well as the offer, including both gossip APIs.
  local progressed,rewarded,opened=0,0,0
  CompleteQuest=function() progressed=progressed+1 end
  GetQuestReward=function() rewarded=rewarded+1 end
  QuestRelay.RefreshRewardMarks=function() end
  C_GossipInfo.GetActiveQuests=function() return {{questID=id,isComplete=true},{questID=7824,isComplete=true}} end
  C_GossipInfo.SelectActiveQuest=function(q) opened=q end
  events.GOSSIP_SHOW:RunScript("OnEvent","GOSSIP_SHOW")
  assert(opened==7824,"a blocked reward must leave unrelated active quests available")
  local modern=C_GossipInfo
  C_GossipInfo=nil
  local log={{title="Elemental Leatherworking",questID=5146},{title="A Donation of Runecloth",questID=7824}}
  C_QuestLog={GetNumQuestLogEntries=function() return #log end,GetInfo=function(i) return log[i] end}
  GetNumActiveQuests=function() return #log end
  GetActiveTitle=function(i) return log[i].title,true end
  SelectActiveQuest=function(i) opened=i end
  events.QUEST_GREETING:RunScript("OnEvent","QUEST_GREETING")
  assert(opened==2,"the classic quest log identifies the protected reward")
  GetNumActiveQuests,GetActiveTitle,SelectActiveQuest=nil,nil,nil
  C_GossipInfo,C_QuestLog=modern,nil
  events.QUEST_PROGRESS:RunScript("OnEvent","QUEST_PROGRESS")
  events.QUEST_COMPLETE:RunScript("OnEvent","QUEST_COMPLETE")
  assert(progressed==0 and rewarded==0,"a direct quest window must preserve the planned specialization")
  state.done.train=true
  events.QUEST_PROGRESS:RunScript("OnEvent","QUEST_PROGRESS")
  events.QUEST_COMPLETE:RunScript("OnEvent","QUEST_COMPLETE")
  assert(progressed==1 and rewarded==1)
  C_GossipInfo.GetActiveQuests=nil; C_GossipInfo.SelectActiveQuest=nil
  -- The Hammer May Fall must be rewardable when Call to Arms is planned later.
  id=676; steps[2]={id="calls",kind="accept",quest=677}
  events.QUEST_COMPLETE:RunScript("OnEvent","QUEST_COMPLETE")
  assert(rewarded==2,"the introductory reward cannot itself close its follow-up")
  -- Love Song for Narain can only be picked up while Draconic for Dummies is
  -- active. The guide must first accept the parent, then keep it until pickup.
  id=8597; guideQuest=id
  steps[2]={id="song",kind="turnin",quest=8599}
  allowed(true)
  events.QUEST_COMPLETE:RunScript("OnEvent","QUEST_COMPLETE")
  assert(rewarded==2)
  C_QuestLog={GetNumQuestLogEntries=function() return 1 end,
    GetInfo=function() return {questID=8599,title="Love Song for Narain"} end}
  events.QUEST_COMPLETE:RunScript("OnEvent","QUEST_COMPLETE")
  assert(rewarded==3,"picking up the child reopens the parent's reward")
  C_QuestLog=nil; guideQuest=100
  QuestRelayGuides,QuestRelayActive=nil,nil
end

-- Rashona Straglash offers several cloth donations at once. The menu can list a
-- fully stocked, off-route donation ahead of the guide's current donation.
QuestRelayDB.settings.autoAccept = true
guideQuest = 7827
local picked
C_GossipInfo.GetAvailableQuests = function() return {{questID=7824}, {questID=7827}} end
C_GossipInfo.SelectAvailableQuest = function(q) picked = q end
events.GOSSIP_SHOW:RunScript("OnEvent", "GOSSIP_SHOW")
assert(picked == guideQuest, "the current guide quest should win over an earlier optional donation")
C_GossipInfo = nil
function GetNumAvailableQuests() return 2 end
function GetAvailableQuestInfo(i) return nil, nil, nil, nil, i == 1 and 7824 or 7827 end
function SelectAvailableQuest(i) picked = i end
events.GOSSIP_SHOW:RunScript("OnEvent", "GOSSIP_SHOW")
assert(picked == 2, "the classic quest menu should also open the guide donation first")
print("Optional hand-ins require the full item, money, and reputation costs on clipboard and desktop installs")

-- Existing guide strings carry only the quest, objective index and name.
dofile("addon/QuestRelay_Guide/DungeonData.lua")
local reed = {id="reed", kind="collect", quest=617, questName="Akiris by the Bundle", title="Collect Akiris Reed",
  objectives={{quest=617,index=1,name="Akiris Reed"}}}
local log = {[617]={{text="Akiris Reed: 10/10",finished=true}}}
C_QuestLog = { GetNumQuestLogEntries=function() return 1 end,
  GetInfo=function() return {title=reed.questName,questID=617} end,
  GetQuestObjectives=function(q) return log[q] end, ReadyForTurnIn=function() return true end }
local state = {done={}}
function QuestRelay:State() return state end
function QuestRelay:Steps() return {reed} end
function QuestRelay:CurrentStep() return reed end
function QuestRelay:IsBrowsing() return false end
function QuestRelay:MarkDone(id) state.done[id]=true end
function QuestRelay:RefreshAll() end
function QuestRelay:Print() end
holdings[4029]=4
assert(not QuestRelay:QuestReadyForTurnIn(617), "client-ready cannot override four carried reeds")
local rows=QuestRelay:CompassObjectives(reed)
assert(#rows==1 and rows[1].objective.have==4 and rows[1].objective.need==10)
QuestRelay:CheckCurrentObjectives()
assert(not state.done.reed, "an earlier import with objective refs must keep collecting")
reed.objectives=nil
QuestRelay:CheckCurrentObjectives()
assert(not state.done.reed, "a legacy guide with only a title must also keep collecting")
C_QuestLog.ReadyForTurnIn=nil
QuestRelay:CheckCurrentObjectives()
assert(not state.done.reed, "legacy leaderboard rows alone cannot override missing materials")
C_QuestLog.ReadyForTurnIn=function() return true end
holdings[4029]=10
QuestRelay:CheckCurrentObjectives()
assert(state.done.reed, "the full stack completes the old guide")
state.done={}
holdings[4029]=0
QuestRelay:CompleteQuestSteps(617)
assert(state.done.reed, "a confirmed reward consumes the items and completes the collection")

holdings[21928]=15
function QuestRelay:EquippedGear() return {16714} end
assert(QuestRelay:QuestReadyForTurnIn(8905), "the worn Wildheart Bracers count towards their set exchange")
function QuestRelay:EquippedGear() return {} end
assert(not QuestRelay:QuestReadyForTurnIn(8905), "a missing set piece must be recovered")
assert(not QuestRelay:QuestReadyForTurnIn(2), "missing Sharptalon's Claw prevents delivery")
holdings[16305]=1
assert(QuestRelay:QuestReadyForTurnIn(2))
function QuestRelay:BagItemCount() return nil end
assert(QuestRelay:QuestReadyForTurnIn(617), "unreadable bags preserve the client's readiness evidence")
reed.objectives={{quest=617,index=1,name="Akiris Reed"}}
rows=QuestRelay:CompassObjectives(reed)
assert(#rows==1 and rows[1].objective.have==10, "a uniquely identified item retains its log counter when bags cannot be read")
print("Stored-guide collection, banked items and worn turn-in equipment passed")

-- The client's localized objective order can differ from the route catalog.
local translated = "Roseau d'Akiris"
C_Item = { GetItemInfo = function(item) if item == 4029 then return translated end end }
C_QuestLog.ReadyForTurnIn = function() return false end
function QuestRelay:BagItemCount(item) return holdings[item] or 0 end
holdings[4029] = 4
log[617] = {{text=translated .. " : 10/10", type="item", finished=true}}
local focused, other = QuestRelay:CompassObjectives(reed)
assert(#focused == 1 and #other == 0 and focused[1].objective.label == translated,
  "one translated collection must not be displayed beside a second English copy")
assert(focused[1].objective.have == 4 and not focused[1].objective.done)
C_QuestLog.ReadyForTurnIn = function() return true end
holdings[4029] = 10
log[617] = {{text=translated .. " : 12/12", type="item", finished=true}}
focused = QuestRelay:CompassObjectives(reed)
assert(focused[1].objective.need == 12 and not focused[1].objective.done and not QuestRelay:QuestReadyForTurnIn(617),
  "a larger required quantity from the live match is authoritative for the tracker and readiness")
holdings[4029] = 12
assert(QuestRelay:QuestReadyForTurnIn(617))
C_QuestLog.ReadyForTurnIn = function() return false end
holdings[4029] = 10
state = {done={}}
log[617] = {{text="Akiris Reed: 1/1", type="event", finished=true}}
QuestRelay:CheckCurrentObjectives()
assert(not state.done.reed, "carried stock alone does not complete an item objective missing from the live log")
focused, other = QuestRelay:CompassObjectives(reed)
assert(#focused == 0 and #other == 1, "a hidden objective must not be added to the visible quest rows")
C_Item.GetItemInfo = function() end
log[617] = {{text=translated .. " : 4/10", type="item", finished=false}}
focused, other = QuestRelay:CompassObjectives(reed)
assert(#focused + #other == 1 and not state.done.reed, "an uncached item name must not create a second translated row")
-- Draining the vial spends the Water of Life to resurrect Narm Faulk. Owning the vial does not resurrect him.
local narm = {quest=1783, questName="The Tome of Divinity", kind="use", title="Use Water of Life on Narm Faulk",
  objectives={{quest=1783,index=1,name="Narm Faulk"}}}
C_QuestLog.GetInfo = function() return {title=narm.questName,questID=1783} end
log[1783] = {{text="Narm Faulk: 0/1",type="event",finished=false}}
holdings[6866] = 1
assert(not QuestRelay:QuestCreditCoversStep(narm, nil, {}, narm))
log[1783] = {{text="Narm Faulk: 1/1",type="event",finished=true}}
holdings[6866] = 0
assert(QuestRelay:QuestCreditCoversStep(narm, nil, {}, narm), "spent reagents cannot undo the recorded resurrection")
print("Localized collections, unavailable objectives and consumed reagents passed")
