-- Wayfarer guide addon: the in-game window and minimap button.

local FRAME_WIDTH = 430
local CARD_PADDING = 10

local function applyBackdrop(frame, alpha)
  if BackdropTemplateMixin then
    Mixin(frame, BackdropTemplateMixin)
  end
  if frame.SetBackdrop then
    frame:SetBackdrop({
      bgFile = "Interface\\ChatFrame\\ChatFrameBackground",
      edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
      tile = true,
      tileSize = 16,
      edgeSize = 12,
      insets = { left = 3, right = 3, top = 3, bottom = 3 },
    })
    frame:SetBackdropColor(0.025, 0.04, 0.075, alpha or 0.94)
    frame:SetBackdropBorderColor(0.55, 0.42, 0.18, 0.9)
  end
end

local function makeButton(parent, text, width, onClick)
  local button = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
  button:SetSize(width, 22)
  button:SetText(text)
  button:SetScript("OnClick", onClick)
  return button
end

local function trackerText(parent, template, size, r, g, b)
  local text = parent:CreateFontString(nil, "OVERLAY", template)
  if size then text:SetFont("Fonts\\FRIZQT__.TTF", size, "") end
  text:SetJustifyH("LEFT")
  text:SetJustifyV("TOP")
  text:SetWordWrap(true)
  if text.SetNonSpaceWrap then text:SetNonSpaceWrap(true) end
  text:SetTextColor(r, g, b)
  return text
end

local function comma(value)
  local text = tostring(math.floor(tonumber(value) or 0))
  local grouped = text:reverse():gsub("(%d%d%d)", "%1,")
  return (grouped:reverse():gsub("^,", ""))
end

local function moneyText(copper)
  copper = math.floor(tonumber(copper) or 0)
  if copper <= 0 then return "0c" end
  local gold = math.floor(copper / 10000)
  local silver = math.floor((copper % 10000) / 100)
  local rest = copper % 100
  local parts = {}
  if gold > 0 then parts[#parts + 1] = gold .. "g" end
  if silver > 0 then parts[#parts + 1] = silver .. "s" end
  if rest > 0 or #parts == 0 then parts[#parts + 1] = rest .. "c" end
  return table.concat(parts, " ")
end

function WFR:CreateUI()
  if self.Frame then return end
  local frame = CreateFrame("Frame", "WayfarerFrame", UIParent)
  self.Frame = frame
  frame:SetSize(FRAME_WIDTH, 190)
  frame:SetFrameStrata("MEDIUM")
  frame:SetClampedToScreen(true)
  frame:SetMovable(true)
  frame:EnableMouse(true)
  frame:RegisterForDrag("LeftButton")
  applyBackdrop(frame, 0.95)
  self:RestorePosition(frame, "point")
  frame:SetScale(WayfarerDB.settings.scale or 1)

  frame:SetScript("OnDragStart", function(self)
    if not WayfarerDB.settings.locked then self:StartMoving() end
  end)
  frame:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    WFR:RememberPosition(self, "point")
  end)

  -- Header band and its gold rule.
  local header = frame:CreateTexture(nil, "BACKGROUND")
  header:SetPoint("TOPLEFT", 4, -4)
  header:SetPoint("TOPRIGHT", -4, -4)
  header:SetHeight(56)
  header:SetTexture("Interface\\ChatFrame\\ChatFrameBackground")
  header:SetVertexColor(0.10, 0.09, 0.06, 0.85)

  self.HeaderBand = header
  local rule = frame:CreateTexture(nil, "ARTWORK")
  rule:SetPoint("TOPLEFT", 6, -60)
  rule:SetPoint("TOPRIGHT", -6, -60)
  rule:SetHeight(1)
  rule:SetTexture("Interface\\Buttons\\WHITE8X8")
  rule:SetVertexColor(0.71, 0.56, 0.25, 0.55)

  self.HeaderRule = rule
  local title = frame:CreateFontString(nil, "OVERLAY")
  if title.SetFont then pcall(title.SetFont, title, "Fonts\\FRIZQT__.TTF", 15, "") end
  title:SetPoint("TOPLEFT", 15, -9)
  title:SetWidth(FRAME_WIDTH - 60)
  title:SetJustifyH("LEFT")
  title:SetWordWrap(false)
  title:SetTextColor(0.93, 0.78, 0.44)
  self.TitleText = title

  local zone = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  zone:SetPoint("TOPLEFT", title, "BOTTOMLEFT", 0, -2)
  zone:SetWidth(FRAME_WIDTH - 160)
  zone:SetJustifyH("LEFT")
  zone:SetWordWrap(false)
  zone:SetTextColor(0.62, 0.68, 0.8)
  self.ZoneText = zone

  local counter = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  counter:SetPoint("TOPRIGHT", -14, -32)
  counter:SetJustifyH("RIGHT")
  counter:SetTextColor(0.7, 0.76, 0.86)
  self.CounterText = counter
  self.ProgressText = counter

  local close = CreateFrame("Button", nil, frame, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", -4, -4)
  close:SetScript("OnClick", function() WFR:HideUI() end)

  local bar = CreateFrame("StatusBar", nil, frame)
  bar:SetPoint("TOPLEFT", 15, -46)
  bar:SetPoint("TOPRIGHT", -15, -46)
  bar:SetHeight(8)
  bar:SetStatusBarTexture("Interface\\TargetingFrame\\UI-StatusBar")
  bar:SetStatusBarColor(0.89, 0.73, 0.39)
  bar:SetMinMaxValues(0, 1)
  bar:SetValue(0)
  local barBg = bar:CreateTexture(nil, "BACKGROUND")
  barBg:SetAllPoints()
  barBg:SetTexture(0.06, 0.09, 0.15, 0.9)
  self.ProgressBar = bar

  -- The card grows to its measured content. Only its body scrolls when the
  -- available screen height is reached; guide controls stay outside the scroll.
  local card = CreateFrame("Frame", nil, frame)
  applyBackdrop(card, 0.6)
  card:SetBackdropColor(0.04, 0.06, 0.10, 0.78)
  card:SetBackdropBorderColor(0.45, 0.35, 0.16, 0.7)
  self.Card = card
  local scroll = CreateFrame("ScrollFrame", "WayfarerTrackerScroll", card, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", card, "TOPLEFT", CARD_PADDING, -CARD_PADDING)
  local body = CreateFrame("Frame", nil, scroll)
  scroll:SetScrollChild(body)
  self.TrackerScroll = scroll
  self.TrackerBody = body
  local scrollbar = scroll.ScrollBar or _G.WayfarerTrackerScrollScrollBar
  if scrollbar then
    scrollbar:ClearAllPoints()
    scrollbar:SetPoint("TOPRIGHT", card, "TOPRIGHT", -5, -21)
    scrollbar:SetPoint("BOTTOMRIGHT", card, "BOTTOMRIGHT", -5, 21)
  end
  scroll:EnableMouseWheel(true)
  scroll:SetScript("OnMouseWheel", function(view, delta)
    local value = view:GetVerticalScroll() - delta * 32
    view:SetVerticalScroll(math.max(0, math.min(view:GetVerticalScrollRange(), value)))
  end)

  self.StepKind = trackerText(body, "GameFontNormalSmall", nil, 0.89, 0.73, 0.39)
  self.StepTitle = trackerText(body, "GameFontNormal", 15, 0.95, 0.92, 0.85)
  self.FocusCount = trackerText(body, "GameFontNormal", 15, 0.93, 0.78, 0.44)
  self.FocusCount:SetJustifyH("RIGHT")
  self.StepDetail = trackerText(body, "GameFontNormalSmall", nil, 0.75, 0.8, 0.9)
  self.QuestLabel = trackerText(body, "GameFontNormalSmall", nil, 0.85, 0.77, 0.60)
  self.RewardText = trackerText(body, "GameFontNormalSmall", nil, 0.5, 0.85, 0.55)

  local objectiveBar = CreateFrame("StatusBar", nil, body)
  objectiveBar:SetStatusBarTexture("Interface\\TargetingFrame\\UI-StatusBar")
  objectiveBar:SetStatusBarColor(0.89, 0.73, 0.39)
  local background = objectiveBar:CreateTexture(nil, "BACKGROUND")
  background:SetAllPoints()
  background:SetTexture("Interface\\Buttons\\WHITE8X8")
  background:SetVertexColor(0.19, 0.20, 0.23)
  self.ObjectiveBar = objectiveBar

  self.DetailsButton = makeButton(body, "Details", 80, function()
    WFR.TrackerExpanded = not WFR.TrackerExpanded
    WFR.TrackerScroll:SetVerticalScroll(0)
    WFR:RefreshUI()
  end)
  self.ExtraHeading = trackerText(body, "GameFontNormalSmall", nil, 0.89, 0.73, 0.39)
  self.NextLabel = trackerText(body, "GameFontNormalSmall", nil, 0.89, 0.73, 0.39)
  self.TrackerRows = {}
  self.NextLines = {}
  for i = 1, 5 do
    local row = CreateFrame("Button", nil, body)
    row.text = trackerText(row, "GameFontNormalSmall", nil, 0.75, 0.8, 0.9)
    row.text:SetPoint("TOPLEFT", 0, 0)
    local highlight = row:CreateTexture(nil, "HIGHLIGHT")
    highlight:SetAllPoints()
    highlight:SetTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight")
    highlight:SetBlendMode("ADD")
    row:SetScript("OnClick", function(button)
      if button.stepId then WFR:SetCurrent(button.stepId) end
    end)
    self.NextLines[i] = row
  end

  self.Buttons = {
    prev = makeButton(frame, "Prev", 44, function() WFR:Prev() end),
    next = makeButton(frame, "Next", 44, function() WFR:Next() end),
    done = makeButton(frame, "Done", 50, function() WFR:MarkDone() end),
    profile = makeButton(frame, "Profile", 56, function() WFR:ShowProfileWindow() end),
    import = makeButton(frame, "Import", 52, function() WFR:ShowImport() end),
    settings = makeButton(frame, "Setup", 50, function() WFR:ShowSettings() end),
    minimal = makeButton(frame, "Min", 40, function() WFR:SetMinimal(not WayfarerDB.settings.minimal) end),
  }

  frame:Hide()
  self:CreateMinimapButton()
  frame:RegisterEvent("DISPLAY_SIZE_CHANGED")
  frame:RegisterEvent("UI_SCALE_CHANGED")
  frame:SetScript("OnEvent", function() WFR:RefreshUI() end)
  self:RefreshUI()
end

function WFR:PositionMinimapButton(angle)
  local button = self.MinimapButton
  if not button then return end
  angle = angle or WayfarerDB.settings.minimapAngle or 45
  button.angle = angle
  local radius = ((Minimap:GetWidth() or 140) / 2) + 5
  local radians = math.rad(angle)
  button:ClearAllPoints()
  button:SetPoint("CENTER", Minimap, "CENTER", math.cos(radians) * radius, math.sin(radians) * radius)
end

function WFR:ResetMinimapButton()
  WayfarerDB.settings.minimapAngle = 45
  self:PositionMinimapButton(45)
  self:Print("Minimap button moved to its default position.")
end

-- Built exactly like the standard minimap buttons (the layout LibDBIcon uses, which the
-- other addons here use too): a 31x31 button, the gold tracking ring, a dark disc behind
-- it and a small cropped icon on top.
function WFR:CreateMinimapButton()
  if self.MinimapButton then return end
  local button = CreateFrame("Button", "WayfarerMinimapButton", Minimap)
  button:SetSize(31, 31)
  button:SetFrameStrata("MEDIUM")
  button:SetFrameLevel(8)
  if button.SetFixedFrameStrata then button:SetFixedFrameStrata(true) end
  if button.SetFixedFrameLevel then button:SetFixedFrameLevel(true) end
  button:RegisterForClicks("LeftButtonUp")
  button:RegisterForDrag("LeftButton")
  button:SetHighlightTexture("Interface\\Minimap\\UI-Minimap-ZoomButton-Highlight")

  local border = button:CreateTexture(nil, "OVERLAY")
  border:SetTexture("Interface\\Minimap\\MiniMap-TrackingBorder")
  border:SetSize(53, 53)
  border:SetPoint("TOPLEFT")

  local background = button:CreateTexture(nil, "BACKGROUND")
  background:SetTexture("Interface\\Minimap\\UI-Minimap-Background")
  background:SetSize(20, 20)
  background:SetPoint("TOPLEFT", 7, -5)

  local icon = button:CreateTexture(nil, "ARTWORK")
  icon:SetTexture("Interface\\Icons\\INV_Misc_Map_01")
  icon:SetSize(17, 17)
  icon:SetPoint("TOPLEFT", 7, -6)
  icon:SetTexCoord(0.05, 0.95, 0.05, 0.95)

  button:SetScript("OnDragStart", function(self)
    self.dragging = true
    self.dragStarted = GetTime()
    self:SetScript("OnUpdate", function()
      local centerX, centerY = Minimap:GetCenter()
      if not centerX then return end
      local scale = 1
      if Minimap.GetEffectiveScale then scale = Minimap:GetEffectiveScale() end
      local cursorX, cursorY = GetCursorPosition()
      cursorX, cursorY = cursorX / scale, cursorY / scale
      local angle = math.deg(math.atan2(cursorY - centerY, cursorX - centerX))
      if angle < 0 then angle = angle + 360 end
      WFR:PositionMinimapButton(angle)
    end)
  end)
  button:SetScript("OnDragStop", function(self)
    self.dragging = false
    self:SetScript("OnUpdate", nil)
    WayfarerDB.settings.minimapAngle = self.angle or 45
    WFR:PositionMinimapButton(self.angle)
  end)
  button:SetScript("OnClick", function(self)
    if self.dragStarted and (GetTime() - self.dragStarted) < 0.7 then
      self.dragStarted = nil
      return
    end
    if WFR.Frame and WFR.Frame:IsShown() then WFR:HideUI() else WFR:ShowUI() end
  end)
  button:SetScript("OnEnter", function(self)
    GameTooltip:SetOwner(self, "ANCHOR_LEFT")
    GameTooltip:AddLine("Wayfarer", 0.89, 0.73, 0.39)
    local step = WFR:CurrentStep()
    if step then
      GameTooltip:AddLine(step.title or "Current step", 1, 1, 1, true)
      GameTooltip:AddLine(step.zoneName or "", 0.7, 0.76, 0.86)
    else
      GameTooltip:AddLine("Click to open the guide", 0.7, 0.76, 0.86)
    end
    GameTooltip:AddLine("Drag around the minimap to move", 0.5, 0.6, 0.7)
    GameTooltip:Show()
  end)
  button:SetScript("OnLeave", function() GameTooltip:Hide() end)
  self.MinimapButton = button
  self:PositionMinimapButton()
  self:UpdateMinimapButton()
end

function WFR:UpdateMinimapButton()
  if not self.MinimapButton then self:CreateMinimapButton() end
  local button = self.MinimapButton
  if button then button:SetShown(WayfarerDB.settings.showMinimap ~= false) end
end

function WFR:SetMinimal(minimal)
  WayfarerDB.settings.minimal = minimal and true or false
  self:RefreshUI()
end

function WFR:ShowUI()
  if not self.Frame then self:CreateUI() end
  self.Frame:Show()
  self:RefreshUI()
end

function WFR:HideUI()
  if self.Frame then self.Frame:Hide() end
end

function WFR:ToggleUI()
  if self.Frame and self.Frame:IsShown() then self:HideUI() else self:ShowUI() end
end

-- Measured widths and heights are in frame units. FontStrings need their
-- wrapping width before GetStringHeight can report the number of lines.
local function place(widget, parent, x, y)
  widget:ClearAllPoints()
  widget:SetPoint("TOPLEFT", parent, "TOPLEFT", x, -y)
end

local function putText(font, parent, x, y, width, value)
  if not value or value == "" then
    font:SetText("")
    font:Hide()
    return 0
  end
  place(font, parent, x, y)
  font:SetWidth(math.max(1, width))
  font:SetHeight(0)
  font:SetText(value)
  font:Show()
  local height = math.max(12, math.ceil(font:GetStringHeight()))
  font:SetHeight(height + 1)
  return height + 1
end

local function countedRow(body, label, counter, y, width, name, count)
  local right = 0
  if count then
    counter:SetWidth(0)
    counter:SetText(count)
    right = math.min(width / 2, math.ceil(counter:GetStringWidth()) + 4)
  end
  local lh = putText(label, body, 0, y, width - (count and right + 8 or 0), name)
  local rh = putText(counter, body, width - right, y, right, count)
  return math.max(lh, rh)
end

local function progressCount(objective)
  if objective and objective.have ~= nil and objective.need and objective.need > 0 then
    return string.format("%d/%d", objective.have, objective.need)
  end
  return objective and objective.done and "Done" or nil
end

local function trackerData(self, guide, step)
  local data = { focused = {}, others = {}, next = {}, rewards = {} }
  if not guide then
    data.kind, data.title = "GET STARTED", "No guide loaded"
    data.detail = "Use Profile to export your character or Import to paste a guide from the app."
    return data
  end
  if not step then
    data.kind, data.title = "DONE", "Guide complete"
    return data
  end
  data.kind = string.upper(step.kind or "step") .. (step.optional and "  ·  optional" or "")
  data.title = step.title or "Next step"
  data.detail = step.detail or ""
  data.next = self:NextSteps(5)
  if step.kind == "dungeon" and step.rewards and #step.rewards > 0 then
    data.rewards = step.rewards
    local money = 0
    for _, reward in ipairs(data.rewards) do money = money + (reward.money or 0) end
    data.quest = #data.rewards .. (#data.rewards == 1 and " dungeon quest" or " dungeon quests")
    -- The planner also lists these names in detail; the expanded reward rows
    -- supply them individually, with their XP and money.
    if data.detail:match("^%d+ quests?:") then
      data.detail = data.detail:match(" · (pick up inside:.+)$") or ""
    end
    if money > 0 then data.money = moneyText(money) end
  elseif (step.quest and step.quest ~= 0) or (step.questName and step.questName ~= "") or step.objectives then
    local focused, others, quests = self:StepObjectives(step)
    data.focused, data.others = focused, others
    local names = {}
    for _, quest in ipairs(quests) do names[#names + 1] = quest.name end
    data.multipleQuests = #names > 1
    data.combined = data.multipleQuests or (step.objectives and #step.objectives > 1)
      or data.title:find(" · ", 1, true) or data.title:find(" and ", 1, true)
    data.quest = table.concat(names, ", ")
    if data.detail == "Quest: " .. data.quest or data.detail == "For " .. table.concat(names, " and ") then
      data.detail = ""
    end
  end
  if step.xp and step.xp > 0 then data.reward = "+" .. comma(step.xp) .. " XP" end
  if data.money then data.reward = (data.reward and data.reward .. "  ·  " or "") .. data.money end
  if WayfarerDB.settings.compass == false then
    local distance = self:DistanceTo(step)
    if distance then data.detail = (data.detail ~= "" and data.detail .. "  ·  " or "") .. self:FormatDistance(distance) end
  end
  return data
end

local function layoutCard(self, data, width)
  local body = self.TrackerBody
  body:SetWidth(width)
  local y = putText(self.StepKind, body, 0, 0, width, data.kind) + 3
  local single = not data.combined and #data.focused == 1 and data.focused[1].objective
  local count = progressCount(single)
  local title = count and data.title:gsub("%s*×%s*%d+%s*$", "") or data.title
  y = y + countedRow(body, self.StepTitle, self.FocusCount, y, width, title, count) + 3

  local bar = self.ObjectiveBar
  if single and single.have ~= nil and single.need and single.need > 0 then
    place(bar, body, 0, y)
    bar:SetSize(width, 3)
    bar:SetMinMaxValues(0, single.need)
    bar:SetValue(math.max(0, math.min(single.need, single.have)))
    bar:Show()
    y = y + 7
  else
    bar:Hide()
  end

  local rows = 0
  local function row(name, value)
    rows = rows + 1
    local widgets = self.TrackerRows[rows]
    if not widgets then
      widgets = {
        label = trackerText(body, "GameFontNormalSmall", nil, 0.80, 0.83, 0.88),
        count = trackerText(body, "GameFontNormalSmall", nil, 0.93, 0.78, 0.44),
      }
      widgets.count:SetJustifyH("RIGHT")
      self.TrackerRows[rows] = widgets
    end
    y = y + countedRow(body, widgets.label, widgets.count, y, width, name, value) + 3
  end
  local function objectiveRow(entry)
    local objective = entry.objective
    local label = objective.label or objective.text
    if data.multipleQuests then label = entry.quest.name .. " · " .. label end
    row(label, progressCount(objective))
  end
  if not single then
    for _, entry in ipairs(data.focused) do objectiveRow(entry) end
  end

  local hasExtra = #data.others > 0 or #data.rewards > 0 or #data.next > 0
  local button = self.DetailsButton
  local contextWidth = width - (hasExtra and button:GetWidth() + 6 or 0)
  local inlineDetail = not data.reward and (not data.quest or data.quest == "")
  local detailHeight = putText(self.StepDetail, body, 0, y, inlineDetail and contextWidth or width, data.detail)
  if not inlineDetail and detailHeight > 0 then y = y + detailHeight + 3 end
  local questHeight = putText(self.QuestLabel, body, 0, y, contextWidth, data.quest)
  -- Keep rewards on the main card in both modes, including single turn-ins and grind XP.
  local rewardHeight = putText(self.RewardText, body, 0, y + questHeight, contextWidth, data.reward)
  local footerHeight = inlineDetail and detailHeight or questHeight + rewardHeight
  if hasExtra then
    place(button, body, width - button:GetWidth(), y)
    button:SetText(self.TrackerExpanded and "Hide details" or "Details")
    button:Show()
    footerHeight = math.max(footerHeight, button:GetHeight())
  else
    button:Hide()
  end
  y = y + footerHeight

  local expanded = hasExtra and self.TrackerExpanded
  self.ExtraHeading:Hide()
  if expanded and (#data.others > 0 or #data.rewards > 0) then
    y = y + 7
    y = y + putText(self.ExtraHeading, body, 0, y, width, #data.rewards > 0 and "DUNGEON QUESTS" or "OTHER OBJECTIVES") + 4
    for _, entry in ipairs(data.others) do objectiveRow(entry) end
    for _, reward in ipairs(data.rewards) do
      local value = "+" .. comma(reward.xp) .. " XP"
      if (reward.money or 0) > 0 then value = value .. " · " .. moneyText(reward.money) end
      row(reward.name, value)
    end
  end
  for i = rows + 1, #self.TrackerRows do
    self.TrackerRows[i].label:Hide()
    self.TrackerRows[i].count:Hide()
  end

  self.NextLabel:Hide()
  if expanded and #data.next > 0 then
    y = y + 7
    y = y + putText(self.NextLabel, body, 0, y, width, "UP NEXT  ·  click a step to jump") + 4
  end
  for i, buttonRow in ipairs(self.NextLines) do
    local nextStep = expanded and data.next[i]
    if nextStep then
      buttonRow.stepId = nextStep.id
      local lineHeight = putText(buttonRow.text, buttonRow, 0, 0, width, i .. ".  " .. (nextStep.title or "Next step"))
      place(buttonRow, body, 0, y)
      buttonRow:SetSize(width, math.max(16, lineHeight))
      buttonRow:Show()
      y = y + buttonRow:GetHeight() + 2
    else
      buttonRow.stepId = nil
      buttonRow:Hide()
    end
  end
  body:SetHeight(y)
  return y
end

local function layoutButtons(self, width, guide, minimal)
  local buttons = self.Buttons
  buttons.minimal:SetText(minimal and "Full" or "Min")
  local order = {"prev", "next", "done", "profile", "import", "settings", "minimal"}
  local positions, x, row = {}, 12, 0
  for _, key in ipairs(order) do
    local button = buttons[key]
    if guide or key == "profile" or key == "import" or key == "settings" then
      if x + button:GetWidth() > width - 12 and x > 12 then x, row = 12, row + 1 end
      positions[#positions + 1] = { button, x, row }
      x = x + button:GetWidth() + 4
      button:Show()
    else
      button:Hide()
    end
  end
  for _, pos in ipairs(positions) do
    pos[1]:ClearAllPoints()
    pos[1]:SetPoint("BOTTOMLEFT", self.Frame, "BOTTOMLEFT", pos[2], 9 + (row - pos[3]) * 25)
  end
  return 39 + row * 25
end

function WFR:RefreshUI()
  local frame = self.Frame
  if not frame then return end
  local guide = self:GetGuide()
  local step = guide and self:CurrentStep()
  local minimal = guide and WayfarerDB.settings.minimal
  local data = trackerData(self, guide, step)
  local scroll = self.TrackerScroll
  local scrollY = scroll:GetVerticalScroll() or 0
  if self.TrackerGuide ~= guide or self.TrackerStep ~= (step and step.id) then
    self.TrackerGuide, self.TrackerStep = guide, step and step.id
    self.TrackerExpanded = false
    scrollY = 0
  end

  local scale = frame:GetScale()
  local width = math.max(120, math.min(FRAME_WIDTH, UIParent:GetWidth() / scale - 12))
  frame:SetWidth(width)
  self.TitleText:SetText(guide and guide.name or "Wayfarer")
  self.TitleText:SetWidth(width - 54)
  self.TitleText:SetShown(not minimal)
  self.ProgressBar:SetShown(not minimal)
  self.ZoneText:SetWidth(math.max(20, width - 165))
  place(self.ZoneText, frame, 15, minimal and 11 or 30)
  self.CounterText:ClearAllPoints()
  self.CounterText:SetPoint("TOPRIGHT", frame, "TOPRIGHT", minimal and -35 or -14, minimal and -11 or -30)
  self.HeaderBand:SetHeight(minimal and 25 or 54)
  self.HeaderRule:ClearAllPoints()
  self.HeaderRule:SetPoint("TOPLEFT", frame, "TOPLEFT", 6, minimal and -30 or -59)
  self.HeaderRule:SetWidth(width - 12)
  if guide then
    local done, total = self:Progress()
    self.ProgressBar:SetMinMaxValues(0, math.max(1, total))
    self.ProgressBar:SetValue(done)
    local index = step and (self:StepIndex(step.id) or done + 1) or total
    self.CounterText:SetText(string.format("step %d / %d", index, total))
    self.ZoneText:SetText(step and ((step.zoneName or "Azeroth") .. "  ·  level " .. tostring(step.level or guide.startLevel or 1)) or "Guide complete")
  else
    self.ZoneText:SetText("No guide loaded")
    self.CounterText:SetText("")
    self.ProgressBar:SetMinMaxValues(0, 1)
    self.ProgressBar:SetValue(0)
  end

  local top = minimal and 35 or 64
  local footer = layoutButtons(self, width, guide, minimal)
  local cardWidth = width - 20
  local bodyWidth = cardWidth - 2 * CARD_PADDING
  local maxBody = math.max(28, UIParent:GetHeight() / scale - 12 - top - footer - 2 * CARD_PADDING)
  local natural = layoutCard(self, data, bodyWidth)
  local overflow = natural > maxBody
  if overflow then
    bodyWidth = bodyWidth - 24
    natural = layoutCard(self, data, bodyWidth)
  end
  local visible = math.min(natural, maxBody)
  place(self.Card, frame, 10, top)
  self.Card:SetSize(cardWidth, visible + 2 * CARD_PADDING)
  scroll:SetSize(bodyWidth, visible)
  if scroll.UpdateScrollChildRect then scroll:UpdateScrollChildRect() end
  scroll:SetVerticalScroll(math.min(scrollY, math.max(0, natural - visible)))
  local scrollbar = scroll.ScrollBar or _G.WayfarerTrackerScrollScrollBar
  if scrollbar then scrollbar:SetShown(overflow) end
  frame:SetHeight(top + visible + 2 * CARD_PADDING + footer)
end

function WFR:UpdateProgressBar()
  if self.ProgressBar then
    local done, total = self:Progress()
    self.ProgressBar:SetMinMaxValues(0, math.max(1, total))
    self.ProgressBar:SetValue(done)
    if self.ProgressText then self.ProgressText:SetText(string.format("%d / %d steps", done, total)) end
  end
end

-- Settings window ------------------------------------------------------------

function WFR:CreateSettingsWindow()
  if self.SettingsFrame then return end
  local frame = CreateFrame("Frame", "WayfarerSettingsFrame", UIParent)
  self.SettingsFrame = frame
  frame:SetSize(360, 710)
  frame:SetPoint("CENTER")
  frame:SetFrameStrata("DIALOG")
  frame:SetClampedToScreen(true)
  frame:SetMovable(true)
  frame:EnableMouse(true)
  frame:RegisterForDrag("LeftButton")
  frame:SetScript("OnDragStart", function(self) self:StartMoving() end)
  frame:SetScript("OnDragStop", function(self) self:StopMovingOrSizing() end)
  applyBackdrop(frame, 0.97)

  local title = frame:CreateFontString(nil, "OVERLAY")
  if title.SetFont then pcall(title.SetFont, title, "Fonts\\FRIZQT__.TTF", 14, "") end
  title:SetPoint("TOPLEFT", 16, -12)
  title:SetText("Wayfarer settings")
  title:SetTextColor(0.93, 0.78, 0.44)

  local close = CreateFrame("Button", nil, frame, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", -4, -4)
  close:SetScript("OnClick", function() frame:Hide() end)

  self.SettingsChecks = {}

  local function checkbox(y, label, key, apply)
    local check = CreateFrame("CheckButton", nil, frame, "UICheckButtonTemplate")
    check:SetPoint("TOPLEFT", 16, y)
    check:SetSize(24, 24)
    check:SetChecked(WayfarerDB.settings[key] ~= false)
    local text = check:CreateFontString(nil, "OVERLAY", "GameFontNormal")
    text:SetPoint("LEFT", check, "RIGHT", 6, 0)
    text:SetText(label)
    check:SetScript("OnClick", function(self)
      WayfarerDB.settings[key] = self:GetChecked() and true or false
      if apply then apply() end
    end)
    self.SettingsChecks[key] = check
  end

  local y = -40
  checkbox(y, "Show the guide when you log in", "autoShow"); y = y - 26
  checkbox(y, "Show the compass", "compass", function() WFR:RefreshCompass() end); y = y - 26
  checkbox(y, "Show the minimap button", "showMinimap", function() WFR:UpdateMinimapButton() end); y = y - 26
  checkbox(y, "Numbered pins on the world map", "mapPins", function() WFR:RefreshMapPins() end); y = y - 26
  checkbox(y, "Coloured route line on the world map", "mapRoute", function() WFR:RefreshMapPins() end); y = y - 26
  checkbox(y, "Hide Blizzard's quest tracker", "hideTracker", function() WFR:HideBlizzardTracker() end); y = y - 26
  checkbox(y, "Take the guide's flight automatically", "autoFly"); y = y - 26
  checkbox(y, "Accept the guide's quests automatically", "autoAccept"); y = y - 26
  checkbox(y, "Turn in completed quests automatically", "autoTurnIn"); y = y - 26
  checkbox(y, "Sell junk automatically at vendors", "autoSellJunk"); y = y - 26
  checkbox(y, "Pick the most valuable quest reward", "autoReward"); y = y - 26
  checkbox(y, "Prefer gear upgrades over vendor value", "autoUpgrade"); y = y - 26
  checkbox(y, "Show upgrade % on item tooltips", "gearTooltips"); y = y - 26
  checkbox(y, "Show stat changes on item tooltips", "gearAttributes"); y = y - 26
  checkbox(y, "Show hit cap warning on item tooltips", "gearHitCap"); y = y - 26

  local specs = WFR.ClassSpecs and WFR:ClassSpecs() or {}
  local specButton
  if #specs > 1 then
    local function currentSpecLabel()
      local active = WFR:ActiveSpec()
      for _, spec in ipairs(specs) do
        if spec.key == active then return spec.label end
      end
      return specs[1].label
    end
    specButton = makeButton(frame, "Gear spec: " .. currentSpecLabel(), 190, function()
      local nextSpec = WFR:NextSpec()
      if nextSpec then
        WFR:RefreshRewardMarks()
      end
    end)
    specButton:SetPoint("TOPLEFT", 16, y)
    self.SpecButton = specButton
    y = y - 34
  end

  local weightsButton = makeButton(frame, "Gear weights...", 130, function() WFR:ShowWeights() end)
  if specButton then
    weightsButton:SetPoint("LEFT", specButton, "RIGHT", 8, 0)
  else
    weightsButton:SetPoint("TOPLEFT", 16, y)
    y = y - 34
  end
  self.WeightsButton = weightsButton

  checkbox(y, "Minimal window", "minimal", function() WFR:SetMinimal(WayfarerDB.settings.minimal) end); y = y - 26
  checkbox(y, "Lock the windows in place", "locked"); y = y - 32

  local sliderLabel = frame:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  sliderLabel:SetPoint("TOPLEFT", 16, y)
  sliderLabel:SetText("Window size")
  local slider = CreateFrame("Slider", nil, frame, "OptionsSliderTemplate")
  slider:SetPoint("TOPLEFT", 16, y - 22)
  slider:SetWidth(300)
  slider:SetMinMaxValues(0.7, 1.6)
  slider:SetValueStep(0.05)
  slider:SetValue(WayfarerDB.settings.scale or 1)
  if slider.Text then slider.Text:SetText("Window size") end
  if slider.Low then slider.Low:SetText("70%") end
  if slider.High then slider.High:SetText("160%") end
  slider:SetScript("OnValueChanged", function(self, value)
    value = math.floor(value * 20 + 0.5) / 20
    WayfarerDB.settings.scale = value
    if WFR.Frame then WFR.Frame:SetScale(value); WFR:RefreshUI() end
  end)
  self.SettingsSlider = slider
  y = y - 72

  local reset = makeButton(frame, "Reset window positions", 180, function()
    WayfarerDB.settings.point = { "TOP", "UIParent", "TOP", 425, -190 }
    WayfarerDB.settings.compassPoint = { "TOP", "UIParent", "TOP", 0, -24 }
    WayfarerDB.settings.minimapAngle = 45
    if WFR.Frame then WFR:RestorePosition(WFR.Frame, "point") end
    if WFR.Compass then WFR:RestorePosition(WFR.Compass, "compassPoint") end
    WFR:PositionMinimapButton()
    WFR:Print("Window positions reset.")
  end)
  reset:SetPoint("TOPLEFT", 16, y)
  y = y - 34

  local hint = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  hint:SetPoint("TOPLEFT", 16, y)
  hint:SetPoint("TOPRIGHT", -16, y)
  hint:SetJustifyH("LEFT")
  hint:SetWordWrap(true)
  hint:SetTextColor(0.55, 0.62, 0.74)
  hint:SetText("Drag the guide and compass anywhere. Windows only move when they are unlocked. /way lists every command. /way weights imports Pawn scales.")

  frame:Hide()
end

-- Gear weights window ---------------------------------------------------------

function WFR:CreateWeightsWindow()
  if self.WeightsFrame then return end
  local frame = CreateFrame("Frame", "WayfarerWeightsFrame", UIParent)
  self.WeightsFrame = frame
  frame:SetSize(460, 440)
  frame:SetPoint("CENTER")
  frame:SetFrameStrata("DIALOG")
  frame:SetClampedToScreen(true)
  frame:SetMovable(true)
  frame:EnableMouse(true)
  frame:RegisterForDrag("LeftButton")
  frame:SetScript("OnDragStart", function(self) self:StartMoving() end)
  frame:SetScript("OnDragStop", function(self) self:StopMovingOrSizing() end)
  applyBackdrop(frame, 0.97)

  local title = frame:CreateFontString(nil, "OVERLAY")
  if title.SetFont then pcall(title.SetFont, title, "Fonts\\FRIZQT__.TTF", 14, "") end
  title:SetPoint("TOPLEFT", 16, -12)
  title:SetText("Wayfarer gear weights")
  title:SetTextColor(0.93, 0.78, 0.44)

  local close = CreateFrame("Button", nil, frame, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", -4, -4)
  close:SetScript("OnClick", function() frame:Hide() end)

  local label = frame:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  label:SetPoint("TOPLEFT", 18, -42)
  label:SetPoint("TOPRIGHT", -18, -42)
  label:SetJustifyH("LEFT")
  self.WeightsLabel = label

  local drop
  if UIDropDownMenu_Initialize and UIDropDownMenu_CreateInfo then
    drop = CreateFrame("Frame", "WayfarerWeightDropDown", frame, "UIDropDownMenuTemplate")
    drop:SetPoint("TOPLEFT", 10, -62)
    if UIDropDownMenu_SetWidth then UIDropDownMenu_SetWidth(drop, 260) end
    local function init()
      local current = WFR:ScaleFor()
      local info = UIDropDownMenu_CreateInfo()
      info.text = "Built-in"
      info.checked = current == nil
      info.func = function() WFR:ClearWeightScale() end
      UIDropDownMenu_AddButton(info)
      for _, name in ipairs(WFR:PawnScaleNames()) do
        local scaleName = name
        info = UIDropDownMenu_CreateInfo()
        info.text = scaleName
        info.checked = current == scaleName
        info.func = function() WFR:UseWeightScale(scaleName) end
        UIDropDownMenu_AddButton(info)
      end
    end
    drop.wayfarerInit = init
    UIDropDownMenu_Initialize(drop, init)
    if UIDropDownMenu_SetText then UIDropDownMenu_SetText(drop, WFR:WeightLabel()) end
    self.WeightsDrop = drop
  end

  local builtin = makeButton(frame, "Use built-in", 110, function() WFR:ClearWeightScale() end)
  if drop then
    builtin:SetPoint("LEFT", drop, "RIGHT", 4, 0)
  else
    builtin:SetPoint("TOPLEFT", 18, -62)
  end

  local hint = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  hint:SetPoint("TOPLEFT", 18, -100)
  hint:SetPoint("TOPRIGHT", -18, -100)
  hint:SetJustifyH("LEFT")
  hint:SetWordWrap(true)
  hint:SetTextColor(0.6, 0.66, 0.76)
  hint:SetText("Paste a Pawn scale string below. Import assigns it to the active spec. Supported: stats, weapon DPS, and weapon speed. Unsupported stats are reported in chat.")

  local edit = CreateFrame("EditBox", nil, frame)
  edit:SetPoint("TOPLEFT", 16, -140)
  edit:SetPoint("BOTTOMRIGHT", -16, 52)
  edit:SetMultiLine(true)
  edit:SetAutoFocus(false)
  if ChatFontNormal then edit:SetFontObject(ChatFontNormal) else edit:SetFontObject(GameFontNormal) end
  edit:SetMaxLetters(0)
  if edit.SetTextInsets then edit:SetTextInsets(6, 6, 6, 6) end
  edit:SetScript("OnEscapePressed", function() frame:Hide() end)
  self.WeightsEdit = edit

  local import = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  import:SetSize(110, 24)
  import:SetPoint("BOTTOMRIGHT", -16, 14)
  import:SetText("Import")
  import:SetScript("OnClick", function()
    if WFR:ImportPawnScale(edit:GetText()) then
      edit:SetText("")
      WFR:ShowWeights()
    end
  end)

  local cancel = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  cancel:SetSize(100, 24)
  cancel:SetPoint("RIGHT", import, "LEFT", -8, 0)
  cancel:SetText("Close")
  cancel:SetScript("OnClick", function() frame:Hide() end)

  frame:Hide()
end

function WFR:RefreshWeightsWindow()
  local frame = self.WeightsFrame
  if not frame then return end
  local className = UnitClass("player")
  if not className then className = "Character" end
  local label = "Active: " .. tostring(className) .. " " .. self:ActiveSpecLabel() .. "  -  " .. self:WeightLabel()
  if self.WeightsLabel then self.WeightsLabel:SetText(label) end
  if self.WeightsDrop then
    if UIDropDownMenu_SetText then
      UIDropDownMenu_SetText(self.WeightsDrop, self:WeightLabel())
    end
  end
end

function WFR:ShowWeights()
  self:CreateWeightsWindow()
  local frame = self.WeightsFrame
  if not frame then return end
  frame:Show()
  if frame.Raise then frame:Raise() end
  if self.WeightsDrop and self.WeightsDrop.wayfarerInit and UIDropDownMenu_Initialize then
    UIDropDownMenu_Initialize(self.WeightsDrop, self.WeightsDrop.wayfarerInit)
  end
  self:RefreshWeightsWindow()
  if self.WeightsEdit and self.WeightsEdit.SetFocus then self.WeightsEdit:SetFocus() end
end

function WFR:ShowSettings()
  self:CreateSettingsWindow()
  local frame = self.SettingsFrame
  if not frame then return end
  frame:Show()
  if frame.Raise then frame:Raise() end
  if self.SettingsChecks then
    for key, check in pairs(self.SettingsChecks) do
      check:SetChecked(WayfarerDB.settings[key] ~= false)
    end
  end
  if self.SettingsSlider then
    self.SettingsSlider:SetValue(WayfarerDB.settings.scale or 1)
  end
  if self.SpecButton then
    local specs = WFR:ClassSpecs()
    local active = WFR:ActiveSpec()
    local label = active
    for _, spec in ipairs(specs) do
      if spec.key == active then label = spec.label break end
    end
    self.SpecButton:SetText("Gear spec: " .. label)
  end
end

-- Guide NPC markers ---------------------------------------------------------
-- WoW has no general "draw over this world NPC" API. The practical place is
-- the nameplate (and the target frame). Only the current step's NPC is marked,
-- so a marker cannot linger after the quest behind it is finished.

local MARKER_COLOR = { 0.42, 0.86, 1 }

local function questInLog(questId)
  if not questId or questId <= 0 then return false end
  if C_QuestLog and C_QuestLog.GetLogIndexForQuestID then
    local ok, index = pcall(C_QuestLog.GetLogIndexForQuestID, questId)
    if ok and tonumber(index) and tonumber(index) > 0 then return true end
  end
  if GetQuestLogIndexByID then
    local ok, index = pcall(GetQuestLogIndexByID, questId)
    if ok and tonumber(index) and tonumber(index) > 0 then return true end
  end
  return false
end

local function questTurnedIn(questId)
  if not questId or questId <= 0 then return false end
  if C_QuestLog and C_QuestLog.IsQuestFlaggedCompleted then
    local ok, done = pcall(C_QuestLog.IsQuestFlaggedCompleted, questId)
    if ok then return done == true or done == 1 end
  end
  if IsQuestFlaggedCompleted then
    local ok, done = pcall(IsQuestFlaggedCompleted, questId)
    if ok then return done == true or done == 1 end
  end
  return false
end

local function stepNpcName(step)
  if step.npcName and step.npcName ~= "" then return step.npcName end
  -- Older guides do not have npcName; read the name the step already shows.
  local detail = step.detail or ""
  local name = detail:match("^From (.+)$")
    or detail:match("· from (.+)$")
    or detail:match("^To (.+)$")
    or detail:match("· To (.+)$")
    or detail:match("^Kill (.+) and loot")
  if name then
    return (name:gsub("%s*%(quest starter item%)$", ""))
  end
  if step.kind == "talk" then
    local talk = step.title and step.title:match("^Speak with (.+)$")
    if talk then return talk end
  elseif step.kind == "kill" then
    local kill = step.title and step.title:match("^Kill (.+)$")
    if kill then return (kill:gsub("%s*×%d+$", "")) end
  end
  return nil
end

local function nameplateFor(unit)
  if not unit then return nil end
  if C_NamePlate and C_NamePlate.GetNamePlateForUnit then
    return C_NamePlate.GetNamePlateForUnit(unit)
  end
  local index = unit:match("^nameplate(%d+)$")
  if index then return _G["NamePlate" .. index] end
  return nil
end

local function npcIdFromGuid(guid)
  if type(guid) ~= "string" then return nil end
  local ok, _, _, _, _, _, id = pcall(strsplit, "-", guid)
  if ok then return tonumber(id) end
  return nil
end

local function safeUnitName(unit)
  local ok, name = pcall(UnitName, unit)
  if ok and type(name) == "string" then return name end
  return nil
end

local function safeUnitGuid(unit)
  local ok, guid = pcall(UnitGUID, unit)
  if ok and type(guid) == "string" then return guid end
  return nil
end

function WFR:InvalidateNpcMarkers()
  self.NpcMarkerGuide = nil
  self.NpcMarkerStepId = nil
  self.NpcMarkerCache = nil
end

function WFR:NpcMarkerIndex()
  local guide = self:GetGuide()
  if not guide then return nil end
  local step = self:CurrentStep()
  local stepId = step and step.id
  if self.NpcMarkerGuide == guide and self.NpcMarkerStepId == stepId and self.NpcMarkerCache then
    return self.NpcMarkerCache
  end
  local byName, byId = {}, {}
  if step then
    local kind = step.kind
    if kind == "accept" and step.title and step.title:match("^Loot:") then
      kind = "kill"
    end
    local wanted = kind == "accept" or kind == "turnin" or kind == "talk" or kind == "kill"
    local questId = tonumber(step.quest)
    if wanted and questId and questId > 0 then
      -- A finished quest must stop pointing at its NPC. Accept steps also stop
      -- once the quest is already in the log, and turn-in steps only point
      -- while the quest is actually there to hand in.
      if questTurnedIn(questId) then
        wanted = false
      elseif kind == "accept" and questInLog(questId) then
        wanted = false
      elseif kind == "turnin" and not questInLog(questId) then
        wanted = false
      end
    end
    if wanted then
      local name = stepNpcName(step)
      local id = tonumber(step.npc)
      if (name and name ~= "") or (id and id > 0) then
        local entry = { kind = kind, name = name }
        if name then byName[name:lower()] = entry end
        if id and id > 0 then byId[id] = entry end
      end
    end
  end
  self.NpcMarkerGuide = guide
  self.NpcMarkerStepId = stepId
  self.NpcMarkerCache = { byName = byName, byId = byId }
  return self.NpcMarkerCache
end

function WFR:NpcMarkerKind(unit)
  if not WayfarerDB or WayfarerDB.settings.npcMarkers == false then return nil end
  local index = self:NpcMarkerIndex()
  if not index then return nil end
  local id = npcIdFromGuid(safeUnitGuid(unit))
  if id and index.byId[id] then return index.byId[id].kind end
  local name = safeUnitName(unit)
  if not name then return nil end
  local ok, key = pcall(string.lower, name)
  if not ok or not key then return nil end
  local entry = index.byName[key]
  return entry and entry.kind or nil
end

function WFR:ApplyNpcMarker(frame, kind)
  if not frame then return end
  local marker = frame.wayfarerMarker
  if not kind then
    if marker then
      marker.glow:Hide()
      marker.diamond:Hide()
      marker.core:Hide()
    end
    return
  end
  if not marker then
    marker = {}
    local glow = frame:CreateTexture(nil, "ARTWORK")
    glow:SetTexture("Interface\\Buttons\\WHITE8X8")
    glow:SetSize(20, 20)
    glow:SetPoint("BOTTOM", frame, "TOP", 0, 7)
    glow:SetBlendMode("ADD")
    glow:SetVertexColor(MARKER_COLOR[1], MARKER_COLOR[2], MARKER_COLOR[3], 0.3)
    if glow.SetRotation then glow:SetRotation(math.pi / 4) end

    local diamond = frame:CreateTexture(nil, "OVERLAY")
    diamond:SetTexture("Interface\\Buttons\\WHITE8X8")
    diamond:SetSize(10, 10)
    diamond:SetPoint("CENTER", glow, "CENTER")
    diamond:SetVertexColor(MARKER_COLOR[1], MARKER_COLOR[2], MARKER_COLOR[3], 1)
    if diamond.SetRotation then diamond:SetRotation(math.pi / 4) end

    local core = frame:CreateTexture(nil, "OVERLAY")
    core:SetTexture("Interface\\Buttons\\WHITE8X8")
    core:SetSize(3.5, 3.5)
    core:SetPoint("CENTER", diamond, "CENTER")
    core:SetVertexColor(1, 1, 1, 0.95)
    if core.SetRotation then core:SetRotation(math.pi / 4) end

    marker.glow, marker.diamond, marker.core = glow, diamond, core
    frame.wayfarerMarker = marker
  end
  marker.glow:Show()
  marker.diamond:Show()
  marker.core:Show()
end

function WFR:UpdateNpcMarker(unit)
  local plate = nameplateFor(unit)
  if not plate then return end
  self:ApplyNpcMarker(plate, self:NpcMarkerKind(unit))
end

function WFR:RefreshNpcMarkers()
  if C_NamePlate and C_NamePlate.GetNamePlateForUnit then
    for index = 1, 40 do
      local unit = "nameplate" .. index
      local plate = C_NamePlate.GetNamePlateForUnit(unit)
      if plate then self:ApplyNpcMarker(plate, self:NpcMarkerKind(unit)) end
    end
  end
  if _G.TargetFrame then
    self:ApplyNpcMarker(_G.TargetFrame, self:NpcMarkerKind("target"))
  end
end
