-- Run from the repository root with Lua 5.1 or LuaJIT.
dofile("addon/Wayfarer_Guide/Core.lua")
SlashCmdList = {}
dofile("addon/Wayfarer_Guide/Commands.lua")

local log = {
  { title = "Badlands Reagent Run", questID = 1 },
  { title = "Shared Supplies", questID = 2 },
}
local objectives = {
  [1] = {
    { text = "Buzzard Gizzard: 2/5" }, { text = "Crag Coyote Fang", numFulfilled = 6, numRequired = 10 },
    { text = "Rock Elemental Shard: 1/5" },
  },
  [2] = { { text = "2/4 Buzzard Gizzard" } },
}
C_QuestLog = {
  GetNumQuestLogEntries = function() return #log end,
  GetInfo = function(i) return log[i] end,
  GetQuestObjectives = function(id) return objectives[id] end,
}
local step = { quest = 1, questName = log[1].title, kind = "collect", title = "Collect Crag Coyote Fang ×10" }
local focused, other = WFR:StepObjectives(step)
assert(#focused == 1 and focused[1].objective.index == 2, "legacy title must select the fangs alone")
assert(#other == 2)
assert(WFR:ObjectiveProgressText(step) == "6/10 Crag Coyote Fang")

step.title = "Collect materials"
focused, other = WFR:StepObjectives(step)
assert(#focused == 0 and #other == 3 and not WFR:ObjectiveProgressText(step), "ambiguous fallback must not claim a count")

step.objectives = { { quest = 1, index = 1, name = "Buzzard Gizzard" }, { quest = 2, index = 1, name = "Buzzard Gizzard" } }
focused, other = WFR:StepObjectives(step)
assert(#focused == 2 and #other == 2, "shared collection must retain both quests")
assert(focused[1].quest.id == 1 and focused[1].objective.have == 2 and focused[1].objective.need == 5)
assert(focused[2].quest.id == 2 and focused[2].objective.have == 2 and focused[2].objective.need == 4)
assert(focused[1].objective.label == "Buzzard Gizzard" and focused[2].objective.label == "Buzzard Gizzard")

-- The catalog ordinal is not authoritative when the client lists item and
-- monster objectives in a different order.
objectives[1] = {
  { text = "Young Black Ravager slain: 4/8", type = "monster" },
  { text = "Heavy Fang: 1/3", type = "item" },
  { text = "Black Ravager slain: 2/6", type = "monster" },
}
step.objectives = { { quest = 1, index = 1, name = "Heavy Fang" }, { quest = 1, index = 2, name = "Black Ravager" } }
focused, other = WFR:StepObjectives(step)
assert(#focused == 2 and focused[1].objective.have == 1 and focused[2].objective.have == 2, "mixed client ordering")
assert(#other == 1 and other[1].objective.have == 4)
step.objectives = { { quest = 1, index = 3, name = "Absent Target" } }
assert(#WFR:StepObjectives(step) == 0, "a catalog slot cannot substitute for a missing live name")
step.objectives = { { quest = 1, index = 3 } }
step.title = "Kill Young Black Ravager"
focused, other = WFR:StepObjectives(step)
assert(#focused == 1 and focused[1].objective.have == 4, "an old nameless ref requires the most specific matching target")

-- Old clients expose the numbers only in the localized leaderboard string.
C_QuestLog.GetQuestObjectives = nil
GetNumQuestLeaderBoards = function() return 3 end
GetQuestLogLeaderBoard = function(index)
  return ({ "", "Crag Coyote Fang: 7/10", "Inspect: Broken Monument" })[index], "item", false
end
step.objectives = { { quest = 1, index = 2 } }
step.title = "Collect Crag Coyote Fang ×10"
focused, other = WFR:StepObjectives(step)
assert(#focused == 1 and focused[1].objective.have == 7 and focused[1].objective.label == "Crag Coyote Fang")
assert(#other == 1 and other[1].objective.label == "Inspect: Broken Monument" and other[1].objective.need == nil)
GetQuestLogLeaderBoard = function() return "Crag Coyote Fang: 10/10", "item", nil end
local parsed = WFR:QuestObjectives(1, 1)
assert(parsed[1].have == 10 and not parsed[1].done, "parsing display counts cannot complete a legacy quest")
step.kind = "turnin"
local entries
focused, other, entries = WFR:StepObjectives(step)
assert(#focused == 0 and #entries == 1 and entries[1].id == 1)
local countCalls = 0
C_QuestLog.GetNumQuestLogEntries = function() countCalls = countCalls + 1 return #log end
assert(not WFR:ObjectiveProgressText(step) and countCalls == 0, "non-action compass text must skip the quest log")
focused, other, entries = WFR:StepObjectives(nil)
assert(#focused == 0 and #other == 0 and #entries == 0)

time = function() return 0 end
WFR.Print = function() end
WFR:InitDB()
local row = "s1~collect~3~Badlands~20~10~1~Quest~Collect~For Quest~0~0~0~0~~0"
local header = "WAY1~Objective test~1~60\n"
assert(WFR:ImportGuideString(header .. row .. "~1:2,2:1:Fang%2c 100%25"))
local imported = WayfarerDB.imported["Objective test"]
assert(imported.steps[1].objectives[2].quest == 2)
assert(imported.steps[1].objectives[2].name == "Fang, 100%")
assert(WFR:EncodeGuideText(imported):match("~1:2,2:1:Fang%%2c 100%%25$"))
assert(WFR:ImportGuideString(header .. row))
assert(not WayfarerDB.imported["Objective test"].steps[1].objectives)
print("Objective selection, progress counts and guide-string compatibility passed")
