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
print("Merchant repairs and junk sales passed")
