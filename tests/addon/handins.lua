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
