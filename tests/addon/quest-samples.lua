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
for _, ids in ipairs({{4293,15103,12234}, {4294,15102,12236}}) do
  local quest, box, result = unpack(ids)
  local steps = {
    { id="open", kind="use", quest=quest, questName="Parent", item=box },
    { id="out", kind="transport", title="Take the zeppelin" },
    { id="gather", kind="collect", quest=quest, zone=361, shoppingItem={ id=1, bagTarget=4 } },
    { id="home", kind="hearth", title="Hearth to Undercity" },
    { id="test", kind="collect", quest=quest },
    { id="finish", kind="turnin", quest=quest, questName="Parent", zone=1497 },
  }
  local state = { current="open", done={} }
  function QuestRelay:GetGuide() return { id="samples", steps=steps } end
  function QuestRelay:State() return state end
  local area = 1497
  function QuestRelay:PlayerPos() return nil,nil,nil,area end
  local stock = {[box]=1, [result]=4}
  function QuestRelay:BagItemCount(item) return stock[item] end
  events.BAG_UPDATE:RunScript("OnEvent", "BAG_UPDATE")
  assert(state.current == "open")
  -- Opening the box can yield a dud. No farm leg should be discarded.
  stock[box]=0
  events.BAG_UPDATE:RunScript("OnEvent", "BAG_UPDATE")
  assert(not state.done.out and not state.done.gather and not state.done.home)
  -- The result may appear in another bag update. Only five real results earn
  -- a shortcut to Fuely, even when the old raw-material target is still short.
  stock[result]=5
  events.BAG_UPDATE:RunScript("OnEvent", "BAG_UPDATE")
  assert(state.current == "finish" and state.done.gather and state.done.test and not state.done.finish,
    "a fifth good sample skips the now-unnecessary farm trip")
  stock[result] = 4
  state.current, state.done = "open", {}
  assert(events.BAG_UPDATE_DELAYED, "the final inventory update distinguishes a dud from a partially updated bag")
  events.BAG_UPDATE_DELAYED:RunScript("OnEvent", "BAG_UPDATE_DELAYED")
  assert(state.current == "out" and not state.done.gather, "a dud advances to the planned farm")
  stock[result] = 5
  area = 361
  state.current, state.done = "open", {}
  events.BAG_UPDATE:RunScript("OnEvent", "BAG_UPDATE")
  assert(state.current == "home" and state.done.gather and state.done.test and not state.done.home,
    "opening the last sample in the farming zone still requires the return trip")
  area = 1497
  state.current, state.done = "open", {}
  steps[3].objectives={{quest=quest}, {quest=800}}
  events.BAG_UPDATE:RunScript("OnEvent", "BAG_UPDATE")
  assert(not state.done.out and not state.done.gather, "never skip shared work from another quest")
end
print("Tested slime samples keep the fallback farm unless the real result is in the bags")
