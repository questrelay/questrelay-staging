-- Exercise merchant automation through the events registered by the add-on.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
local eventFrames, createFrame = {}, CreateFrame
CreateFrame = function(...)
  local frame = createFrame(...)
  function frame:RegisterEvent(event) eventFrames[event] = self end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame = createFrame
QuestRelay.Frame = CreateFrame("Frame")
MerchantFrame = CreateFrame("Frame")
DEFAULT_CHAT_FRAME = { AddMessage = function() end }
QuestRelayDB = { settings = { autoSellJunk = true } }
QuestRelay:InitDB()
local settings = QuestRelayDB.settings

local vendorRepairs, cost, canRepair, money = true, 125, true, 125
local repairs, sales
CanMerchantRepair = function() return vendorRepairs end
GetRepairAllCost = function() return cost, canRepair end
GetMoney = function() return money end
RepairAllItems = function(useGuildBank)
  assert(useGuildBank == nil or useGuildBank == false, "repairs must use the player's own money")
  repairs = repairs + 1
end

-- Each visit includes one saleable grey item in the backpack.
GetContainerNumSlots = function(bag) return bag == 0 and 1 or 0 end
GetContainerItemLink = function() return "item:7073" end
GetItemInfo = function() return "Broken Fang", nil, 0, nil, nil, nil, nil, nil, nil, nil, 6 end
GetContainerItemInfo = function() return 1, 1, false end
UseContainerItem = function() sales = sales + 1 end

local function visit(reason, expectedRepairs, expectedSales)
  repairs, sales = 0, 0
  MerchantFrame:Show()
  eventFrames.MERCHANT_SHOW:RunScript("OnEvent", "MERCHANT_SHOW")
  assert(repairs == expectedRepairs, reason .. ": expected " .. expectedRepairs .. " repairs, got " .. repairs)
  assert(sales == expectedSales, reason .. ": expected " .. expectedSales .. " junk sales, got " .. sales)
  MerchantFrame:Hide()
  if eventFrames.MERCHANT_CLOSED then eventFrames.MERCHANT_CLOSED:RunScript("OnEvent", "MERCHANT_CLOSED") end
end

visit("older settings without a repair preference", 1, 1)
settings.autoRepair = false
visit("auto-repair disabled", 0, 1)
settings.autoRepair = "false"
QuestRelay:InitDB()
visit("malformed repair setting", 0, 1)
settings.autoRepair, settings.autoSellJunk = true, false
vendorRepairs = false
visit("merchant does not offer repairs", 0, 0)
vendorRepairs, canRepair = true, false
visit("no repairable gear", 0, 0)
canRepair = nil
visit("repair eligibility unknown", 0, 0)
canRepair, cost = true, 0
visit("zero repair bill", 0, 0)
cost = -1
visit("invalid negative repair bill", 0, 0)
cost = nil
visit("unknown repair bill", 0, 0)
cost, money = 125, 124
visit("one copper short", 0, 0)
money = nil
visit("unknown personal funds", 0, 0)
money = 125
visit("exact personal funds with junk selling disabled", 1, 0)
settings.autoSellJunk, money = true, 200
visit("return visit with repairs and junk selling enabled", 1, 1)
local timers, messages = {}, {}
C_Timer = { After = function(_, run) timers[#timers + 1] = run end }
QuestRelay.Print = function(_, msg) messages[#messages + 1] = msg end
local function fire(event)
  if eventFrames[event] then eventFrames[event]:RunScript("OnEvent", event) end
end
local function open()
  MerchantFrame:Show()
  fire("MERCHANT_SHOW")
end
local function close()
  MerchantFrame:Hide()
  fire("MERCHANT_CLOSED")
end
local function flush()
  local ready = timers
  timers = {}
  for _, run in ipairs(ready) do run() end
end

-- The sale request precedes the server's updated coin balance. More money
-- events can arrive while the repair quote still shows the original bill.
repairs, sales, money, canRepair = 0, 0, 119, false
open()
flush()
assert(sales == 1 and repairs == 0, "sale should be requested while the bill is unaffordable")
money = 122
fire("PLAYER_MONEY")
assert(repairs == 0, "partial sale proceeds do not cover the bill")
money, canRepair = 125, true
fire("PLAYER_MONEY")
assert(repairs == 1, "sale proceeds must pay for repairs during the same visit")
fire("PLAYER_MONEY")
fire("MERCHANT_SHOW")
flush()
close()
assert(repairs == 1 and sales == 1 and #messages == 2, "one sale and repair announcement per visit")
assert(messages[1]:match("Sold") and messages[2]:match("Repairing"), "no premature skipped-repair announcement")

-- Closing and reopening before the delayed sale cannot act on the new visit.
repairs, sales, money, messages = 0, 0, 100, {}
open()
close()
vendorRepairs = false
open()
money = 150
fire("PLAYER_MONEY")
table.remove(timers, 1)()
assert(sales == 0, "timer from the closed merchant cannot sell at a different shop")
flush()
close()
assert(repairs == 0 and sales == 1, "old visit must neither repair nor sell at the next merchant")

-- A quote still unpaid when leaving should explain the failure exactly once.
vendorRepairs, sales, money, messages = true, 0, 100, {}
open()
flush()
fire("PLAYER_MONEY")
fire("PLAYER_MONEY")
close()
close()
assert(repairs == 0 and #messages == 2 and messages[2]:match("125 copper"), "one unpaid bill notification")
money = 200
fire("PLAYER_MONEY")
assert(repairs == 0, "closed shops cannot repair")

-- Respect disabling repairs or a manual repair while waiting for coins.
for _, manualRepair in ipairs({false, true}) do
  cost, money, settings.autoRepair, messages = 125, 100, true, {}
  open()
  flush()
  if manualRepair then cost = 0 else settings.autoRepair = false end
  money = 200
  fire("PLAYER_MONEY")
  close()
  assert(repairs == 0 and #messages == 1, "do not request or announce a charge after disabling or manual repair")
end

-- A manual sale can cover the same bill with automatic junk sales disabled.
cost, money, settings.autoSellJunk, messages = 125, 100, false, {}
open()
flush()
money = 125
fire("PLAYER_MONEY")
close()
assert(repairs == 1 and #messages == 1 and messages[1]:match("Repairing"), "use personal funds from manual sales")
print("Merchant repairs and junk sales passed")
