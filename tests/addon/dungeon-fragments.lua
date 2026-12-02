dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
local events, create = {}, CreateFrame
CreateFrame = function(...)
  local frame = create(...)
  function frame:RegisterEvent(event) events[event] = self end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame = create
QuestRelay.Frame = CreateFrame("Frame")
QuestRelay.Frame:Hide()
QuestRelay:InitDB()
function QuestRelay:RefreshAll() end

local count = 0
function QuestRelay:BagItemCount(id)
  assert(id == 6914)
  return count
end
local ref = {{quest=1740, index=1, name="Soran'ruk Fragment"}}
local bag = {id=6914, bagTarget=3}
local function open(steps)
  steps[#steps+1] = {id="next", kind="travel", title="Return"}
  local guide, state = {id="orb", steps=steps}, {current=steps[1].id, done={}}
  function QuestRelay:GetGuide() return guide end
  function QuestRelay:State() return state end
  return state
end
local function bags(n)
  count = n
  events.BAG_UPDATE:RunScript("OnEvent", "BAG_UPDATE")
end

local solo = {id="solo", kind="dungeon", quest=1740, questName="The Orb of Soran'ruk", objectives=ref, shoppingItem=bag}
local state = open({solo})
bags(2)
assert(not state.done.solo, "two small fragments cannot finish the three-fragment trip")
bags(3)
assert(state.done.solo and state.current == "next", "the required stack advances a standalone trip")

local grouped = {id="group", kind="dungeon", quest=1740, questName="The Orb of Soran'ruk", objectives=ref, rewards={{id=1200, name="Other quest"}}}
local collect = {id="pieces", kind="collect", quest=1740, questName="The Orb of Soran'ruk", objectives=ref, shoppingItem=bag}
state = open({grouped, collect})
bags(3)
QuestRelay:CheckCurrentObjectives()
assert(not state.done.group, "bag updates cannot retire the other party quests")
assert(not QuestRelay:QuestCreditCoversStep(grouped, 1740, state, grouped), "an early Orb hand-in cannot finish the other party quests")
QuestRelay:MarkDone("group", true)
bags(2)
assert(not state.done.pieces, "the current collection card needs its actual stack")
bags(3)
assert(state.done.pieces and state.current == "next")
print("Standalone and shared dungeon runs preserve their distinct fragment and quest credit")
