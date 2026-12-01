-- Wayfarer guide addon: compass, waypoint and world-map pins.

local function applyBackdrop(frame)
  if BackdropTemplateMixin then Mixin(frame, BackdropTemplateMixin) end
  if frame.SetBackdrop then
    frame:SetBackdrop({
      bgFile = "Interface\\ChatFrame\\ChatFrameBackground",
      edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
      tile = true,
      tileSize = 16,
      edgeSize = 10,
      insets = { left = 3, right = 3, top = 3, bottom = 3 },
    })
    frame:SetBackdropColor(0.025, 0.04, 0.075, 0.86)
    frame:SetBackdropBorderColor(0.55, 0.42, 0.18, 0.75)
  end
end

function WFR:CreateCompass()
  if self.Compass then return end
  local frame = CreateFrame("Frame", "WayfarerCompass", UIParent)
  self.Compass = frame
  frame:SetSize(520, 68)
  frame:SetFrameStrata("MEDIUM")
  frame:SetClampedToScreen(true)
  frame:SetMovable(true)
  frame:EnableMouse(true)
  frame:RegisterForDrag("LeftButton")
  applyBackdrop(frame)
  self:RestorePosition(frame, "compassPoint")
  frame:SetScale(WayfarerDB.settings.compassScale or 1)
  frame:SetScript("OnDragStart", function(self)
    if not WayfarerDB.settings.locked then self:StartMoving() end
  end)
  frame:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    WFR:RememberPosition(self, "compassPoint")
  end)

  -- A round dark disc with the player arrow on it, turned towards the target.
  local disc = frame:CreateTexture(nil, "BACKGROUND")
  disc:SetTexture("Interface\\AddOns\\Wayfarer_Guide\\Media\\Disc")
  disc:SetSize(44, 44)
  disc:SetPoint("LEFT", 6, 0)
  self.CompassDisc = disc

  local arrow = frame:CreateTexture(nil, "ARTWORK")
  arrow:SetTexture("Interface\\AddOns\\Wayfarer_Guide\\Media\\Arrow")
  arrow:SetSize(28, 28)
  arrow:SetPoint("CENTER", disc, "CENTER", 0, 0)
  self.CompassArrow = arrow

  local distance = frame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  distance:SetPoint("LEFT", disc, "RIGHT", 7, 8)
  distance:SetWidth(113)
  distance:SetJustifyH("LEFT")
  distance:SetTextColor(1, 0.85, 0.58)
  self.CompassDistance = distance

  local direction = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  direction:SetPoint("TOPLEFT", distance, "BOTTOMLEFT", 0, -3)
  direction:SetWidth(113)
  direction:SetJustifyH("LEFT")
  direction:SetTextColor(0.75, 0.82, 0.94)
  self.CompassDirection = direction

  local main = frame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  if main.SetFont then pcall(main.SetFont, main, "Fonts\\FRIZQT__.TTF", 13, "") end
  main:SetPoint("TOPLEFT", frame, "TOPLEFT", 173, -6)
  main:SetPoint("TOPRIGHT", frame, "TOPRIGHT", -8, -6)
  main:SetJustifyH("LEFT")
  main:SetWordWrap(false)
  self.CompassMain = main

  local sub = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  if sub.SetFont then pcall(sub.SetFont, sub, "Fonts\\FRIZQT__.TTF", 11, "") end
  sub:SetPoint("TOPLEFT", main, "BOTTOMLEFT", 0, -3)
  sub:SetPoint("TOPRIGHT", main, "BOTTOMRIGHT", -88, -3)
  sub:SetJustifyH("LEFT")
  sub:SetWordWrap(true)
  sub:SetHeight(30)
  sub:SetTextColor(0.7, 0.76, 0.86)
  self.CompassSub = sub

  local count = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  if count.SetFont then pcall(count.SetFont, count, "Fonts\\FRIZQT__.TTF", 11, "") end
  count:SetWidth(80)
  count:SetJustifyH("RIGHT")
  count:SetTextColor(0.55, 0.62, 0.74)
  self.CompassCount = count

  local prev = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  prev:SetSize(42, 20)
  prev:SetPoint("BOTTOMRIGHT", frame, "BOTTOMRIGHT", -50, 6)
  prev:SetText("Prev")
  prev:SetScript("OnClick", function() WFR:Prev() end)
  self.CompassPrev = prev

  local nextButton = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  nextButton:SetSize(42, 20)
  nextButton:SetPoint("BOTTOMRIGHT", frame, "BOTTOMRIGHT", -6, 6)
  nextButton:SetText("Next")
  nextButton:SetScript("OnClick", function() WFR:Next() end)
  self.CompassNext = nextButton
  count:SetPoint("BOTTOMRIGHT", nextButton, "TOPRIGHT", 0, 3)

  frame:SetScript("OnUpdate", function(self, elapsed)
    self.elapsed = (self.elapsed or 0) + elapsed
    if self.elapsed >= 0.15 then
      self.elapsed = 0
      if self.navigationStep then WFR:UpdateCompassBearing(self.navigationStep) end
    end
  end)

  if not WayfarerDB.settings.compass then frame:Hide() end
end

-- Guide coordinates are percentages. The map and world-position APIs use fractions.
local function stepCoordinates(step)
  if not step then return nil end
  local x, y = tonumber(step.x), tonumber(step.y)
  if x and y and x >= 0 and x <= 100 and y >= 0 and y <= 100 then
    return x / 100, y / 100
  end
end

-- Straight-ahead turn (radians, counter-clockwise) and distance in yards to the step,
-- plus its compass bearing in degrees clockwise from north. World coordinates keep this
-- working across zones on the same continent.
function WFR:BearingTo(step)
  local x, y = stepCoordinates(step)
  if not x or not step.zoneName then return nil end
  local pc, pn, pw = self:PlayerWorldPos()
  if not pc or not pn or not pw then return nil end
  local tmap = self:MapForZone(step.zoneName)
  if not tmap then return nil end
  local tc, tn, tw = self:WorldPos(tmap, x, y)
  if not tc or not tn or not tw then return nil end
  if tc ~= pc then return nil, nil, nil, "Other continent" end
  local dn, dw = tn - pn, tw - pw
  local bearing = math.atan2(dw, dn) -- counter-clockwise from north, west positive
  local facing = GetPlayerFacing and GetPlayerFacing()
  local turn = facing and (bearing - facing) % (2 * math.pi)
  local distance = math.sqrt(dn * dn + dw * dw)
  return turn, distance, (-math.deg(bearing)) % 360
end

local DIRECTIONS = {
  "north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west",
}

local function directionName(angle)
  if not angle then return "" end
  return DIRECTIONS[math.floor(((angle + 22.5) % 360) / 45) + 1]
end

function WFR:UpdateCompassBearing(step)
  local turn, distance, bearing, reason = self:BearingTo(step)
  self.CompassDistance:SetText(distance and self:FormatDistance(distance) or "Position unavailable")
  if not distance then
    self.CompassDirection:SetText(reason or "")
  elseif distance <= 5 then
    local boarding = step.kind == "fly" or step.kind == "transport"
    self.CompassDirection:SetText(boarding and "At boarding point" or "Arrived")
  else
    self.CompassDirection:SetText(directionName(bearing))
  end
  if turn and distance > 5 and self.CompassArrow.SetRotation then
    self.CompassArrow:SetRotation(turn)
    self.CompassArrow:Show()
  else
    self.CompassArrow:Hide()
  end
end

local function shorten(text, limit)
  text = text or ""
  if #text <= limit then return text end
  -- Do not cut a multi-byte character in half.
  local cut = math.max(1, limit - 1)
  while cut > 1 do
    local byte = text:byte(cut + 1)
    if not byte or byte < 0x80 or byte >= 0xC0 then break end
    cut = cut - 1
  end
  return text:sub(1, cut) .. "…"
end

function WFR:RefreshCompass()
  local frame = self.Compass
  if not frame then return end
  if not WayfarerDB.settings.compass then
    frame:Hide()
    return
  end
  local step = self:CurrentStep()
  if not step then
    frame.navigationStep = nil
    frame:Hide()
    return
  end
  frame:Show()

  frame.navigationStep = step
  self:UpdateCompassBearing(step)
  local index = self:StepIndex(step.id)
  self.CompassCount:SetText(string.format("step %s / %d", tostring(index or "?"), #self:Steps()))
  self.CompassMain:SetText(step.title or "Next step")
  local boarding = step.kind == "fly" or step.kind == "transport"
  local bits = {}
  if step.zoneName and step.zoneName ~= "" then
    bits[#bits + 1] = (boarding and "Board in " or "Destination: ") .. step.zoneName
  end
  local progress = self.ObjectiveProgressText and self:ObjectiveProgressText(step)
  if progress and progress ~= "" then
    bits[#bits + 1] = progress
  elseif step.detail and step.detail ~= "" then
    bits[#bits + 1] = step.detail
  end
  self.CompassSub:SetText(shorten(table.concat(bits, "  ·  "), 180))
  if self.SetWaypoint then self:SetWaypoint(step) end
end

function WFR:SetWaypoint(step)
  local x, y = stepCoordinates(step)
  if not x then return false end
  if self.lastWaypoint == step then return self.waypointPlaced end
  -- The client's own user waypoint is unreliable on some Forever builds, so the pins on
  -- the world map (below) are the dependable path. Still set it, on the step's own map.
  local map = self:MapForZone(step.zoneName)
  if not map then return false end
  self.lastWaypoint = step
  self.waypointPlaced = false
  if TomTom and TomTom.AddWaypoint then
    local ok, uid = pcall(TomTom.AddWaypoint, TomTom, map, x, y, { title = step.title or "Wayfarer" })
    if ok and uid then
      self.waypointPlaced = true
      return true
    end
  end
  if C_Map and C_Map.SetUserWaypoint and UiMapPoint and UiMapPoint.CreateFromCoordinates then
    local ok, result = pcall(function()
      return C_Map.SetUserWaypoint(UiMapPoint.CreateFromCoordinates(map, x, y))
    end)
    self.waypointPlaced = ok and result ~= false
    if self.waypointPlaced and C_SuperTrack and C_SuperTrack.SetSuperTrackedUserWaypoint then
      pcall(C_SuperTrack.SetSuperTrackedUserWaypoint, true)
    end
  end
  return self.waypointPlaced
end

local MAP_PIN_LIMIT = 6
local MAP_PIN_LEVEL = 10000

local function mapCanvas()
  if not WorldMapFrame then return nil end
  if type(WorldMapFrame.GetCanvas) == "function" then
    local ok, canvas = pcall(WorldMapFrame.GetCanvas, WorldMapFrame)
    if ok and canvas then return canvas end
  end
  if WorldMapFrame.ScrollContainer then
    return WorldMapFrame.ScrollContainer.Child or WorldMapFrame.ScrollContainer
  end
  return nil
end

local function mapShownID()
  if not WorldMapFrame or type(WorldMapFrame.GetMapID) ~= "function" then return nil end
  local ok, id = pcall(WorldMapFrame.GetMapID, WorldMapFrame)
  if ok then return id end
  return nil
end

-- Where a step sits (0-1) on the map currently open, or nil when it is not on it.
function WFR:StepPositionOnMap(step, mapID)
  local x, y = stepCoordinates(step)
  if not x then return nil end
  local stepMap = self:MapForZone(step.zoneName)
  if not stepMap or not mapID then return nil end
  if stepMap == mapID then return x, y end
  if not (C_Map and C_Map.GetWorldPosFromMapPos and C_Map.GetMapPosFromWorldPos and CreateVector2D) then
    return nil
  end
  local ok, continent, world = pcall(C_Map.GetWorldPosFromMapPos, stepMap, CreateVector2D(x, y))
  if not ok or not continent or not world then return nil end
  local ok2, _, pos = pcall(C_Map.GetMapPosFromWorldPos, continent, world, mapID)
  if not ok2 or not pos then return nil end
  local mx, my
  if pos.GetXY then mx, my = pos:GetXY() else mx, my = pos.x, pos.y end
  if not mx or not my or mx < 0 or mx > 1 or my < 0 or my > 1 then return nil end
  return mx, my
end

function WFR:CreateMapPin()
  local pin = CreateFrame("Button", nil, WorldMapFrame)
  pin:SetSize(20, 20)
  local discTexture = "Interface\\AddOns\\Wayfarer_Guide\\Media\\Disc"
  pin.ring = pin:CreateTexture(nil, "BACKGROUND")
  pin.ring:SetTexture(discTexture)
  pin.ring:SetSize(28, 28)
  pin.ring:SetPoint("CENTER")
  pin.ring:Hide()
  pin.disc = pin:CreateTexture(nil, "ARTWORK")
  pin.disc:SetAllPoints()
  pin.disc:SetTexture(discTexture)
  pin.text = pin:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  pin.text:SetPoint("CENTER", 0, 0)
  pin:SetScript("OnEnter", function(self)
    if not self.step then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:AddLine(self.step.title or "Step", 1, 0.82, 0.3)
    if self.step.detail and self.step.detail ~= "" then
      GameTooltip:AddLine(self.step.detail, 0.8, 0.85, 0.95, true)
    end
    if self.step.zoneName then GameTooltip:AddLine(self.step.zoneName, 0.55, 0.62, 0.74) end
    GameTooltip:Show()
  end)
  pin:SetScript("OnLeave", function() GameTooltip:Hide() end)
  return pin
end

function WFR:HideMapPins()
  for _, pin in ipairs(self.Pins or {}) do pin:Hide() end
end

function WFR:CreateMapPins()
  if self.MapPinsHooked or not WorldMapFrame then return end
  self.MapPinsHooked = true
  WorldMapFrame:HookScript("OnShow", function() WFR:RefreshMapPins() end)
  WorldMapFrame:HookScript("OnHide", function()
    WFR:HideMapPins()
    WFR:HideMapRoute()
  end)
  local ticker = CreateFrame("Frame")
  ticker.elapsed = 0
  ticker:SetScript("OnUpdate", function(self, elapsed)
    if not WorldMapFrame:IsShown() then return end
    self.elapsed = self.elapsed + elapsed
    if self.elapsed < 0.25 then return end
    self.elapsed = 0
    WFR:RefreshMapPins()
  end)
  self.MapPinTicker = ticker
end

function WFR:RefreshMapPins()
  if not self.Pins then self.Pins = {} end
  local pinsOn = WayfarerDB.settings.mapPins
  local routeOn = WayfarerDB.settings.mapRoute
  if (not pinsOn and not routeOn) or not WorldMapFrame or not WorldMapFrame:IsShown() then
    self:HideMapPins()
    self:HideMapRoute()
    return
  end
  self:CreateMapPins()
  local canvas = mapCanvas()
  local mapID = mapShownID()
  if not canvas or not mapID then
    self:HideMapPins()
    self:HideMapRoute()
    return
  end
  local scale = canvas:GetEffectiveScale() / UIParent:GetEffectiveScale()
  if not scale or scale <= 0 then scale = 1 end
  local width, height = canvas:GetWidth(), canvas:GetHeight()
  if not width or not height or width <= 0 or height <= 0 then
    self:HideMapPins()
    self:HideMapRoute()
    return
  end

  if not pinsOn then
    self:HideMapPins()
  else
    local current = self:CurrentStep()
    local steps = self:Steps()
    local start = current and (self:StepIndex(current.id) or 1) or 1
    local drawn, seen = 0, 0
    for index = start, #steps do
      local step = steps[index]
      if step == current or not self:IsDone(step.id) then
        seen = seen + 1
        local x, y = self:StepPositionOnMap(step, mapID)
        if x then
          drawn = drawn + 1
          local pin = self.Pins[drawn]
          if not pin then
            pin = self:CreateMapPin()
            self.Pins[drawn] = pin
          end
          if pin:GetParent() ~= canvas then pin:SetParent(canvas) end
          pin.step = step
          pin:SetScale(1 / scale)
          pin:ClearAllPoints()
          pin:SetPoint("CENTER", canvas, "TOPLEFT", width * x, -height * y)
          pin.text:SetText(tostring(seen))
          if step == current then
            pin:SetFrameLevel(MAP_PIN_LEVEL + 1)
            pin.ring:Show()
            pin.disc:SetVertexColor(1, 0.82, 0.35)
            pin.text:SetTextColor(1, 0.95, 0.8)
          else
            pin:SetFrameLevel(MAP_PIN_LEVEL)
            pin.ring:Hide()
            pin.disc:SetVertexColor(0.55, 0.72, 1)
            pin.text:SetTextColor(0.8, 0.88, 1)
          end
          pin:Show()
        end
        if seen >= MAP_PIN_LIMIT then break end
      end
    end
    for index = drawn + 1, #self.Pins do self.Pins[index]:Hide() end
  end

  self:RefreshMapRoute(canvas, mapID, width, height, scale)
end

-- Route line on the world map: small coloured dots between the next steps, the same
-- colours the app uses (gold accept/turn-in, red kill, green collect, blue travel...).
local ROUTE_COLORS = {
  accept = { 0.94, 0.81, 0.48 },
  turnin = { 0.94, 0.81, 0.48 },
  kill = { 0.88, 0.42, 0.35 },
  collect = { 0.37, 0.85, 0.48 },
  use = { 0.71, 0.55, 1 },
  talk = { 0.37, 0.85, 0.48 },
  explore = { 0.56, 0.73, 1 },
  travel = { 0.56, 0.73, 1 },
  fly = { 0.56, 0.73, 1 },
  transport = { 0.56, 0.73, 1 },
  hearth = { 1, 0.62, 0.26 },
  dungeon = { 0.71, 0.55, 1 },
}

local ROUTE_STEPS = 30
local ROUTE_DOTS_PER_SEGMENT = 6

function WFR:HideMapRoute()
  for _, dot in ipairs(self.RouteDots or {}) do dot:Hide() end
end

function WFR:RefreshMapRoute(canvas, mapID, width, height, scale)
  if not self.RouteDots then self.RouteDots = {} end
  if not WayfarerDB.settings.mapRoute then
    self:HideMapRoute()
    return
  end

  local layer = self.RouteLayer
  if not layer then
    layer = CreateFrame("Frame", nil, canvas)
    layer:SetAllPoints(canvas)
    layer:SetFrameLevel(9990)
    self.RouteLayer = layer
  elseif layer:GetParent() ~= canvas then
    layer:SetParent(canvas)
    layer:SetAllPoints(canvas)
  end

  local steps = self:Steps()
  local current = self:CurrentStep()
  local start = current and (self:StepIndex(current.id) or 1) or 1
  local points = {}
  for index = start, #steps do
    local step = steps[index]
    if not self:IsDone(step.id) then
      local x, y = self:StepPositionOnMap(step, mapID)
      if x then
        points[#points + 1] = { x = x, y = y, kind = step.kind }
      end
      if #points >= ROUTE_STEPS then break end
    end
  end

  local used = 0
  local function dotAt(x, y, kind)
    used = used + 1
    local dot = self.RouteDots[used]
    if not dot then
      dot = layer:CreateTexture(nil, "ARTWORK")
      dot:SetTexture("Interface\\Buttons\\WHITE8X8")
      dot:SetBlendMode("ADD")
      self.RouteDots[used] = dot
    end
    if dot:GetParent() ~= layer then dot:SetParent(layer) end
    local color = ROUTE_COLORS[kind] or ROUTE_COLORS.travel
    dot:SetVertexColor(color[1], color[2], color[3], 0.9)
    dot:SetSize(4.5 / scale, 4.5 / scale)
    dot:ClearAllPoints()
    dot:SetPoint("CENTER", canvas, "TOPLEFT", width * x, -height * y)
    dot:Show()
  end

  for index = 2, #points do
    local a, b = points[index - 1], points[index]
    local dx, dy = b.x - a.x, b.y - a.y
    local distance = math.sqrt(dx * dx + dy * dy)
    local count = math.max(1, math.min(ROUTE_DOTS_PER_SEGMENT, math.floor(distance * 40)))
    for stepIndex = 1, count do
      local t = stepIndex / (count + 1)
      dotAt(a.x + dx * t, a.y + dy * t, b.kind)
    end
  end

  for index = used + 1, #self.RouteDots do self.RouteDots[index]:Hide() end
end

function WFR:ToggleCompass()
  WayfarerDB.settings.compass = not WayfarerDB.settings.compass
  if self.Compass then
    if WayfarerDB.settings.compass then self.Compass:Show() else self.Compass:Hide() end
  end
  self:RefreshCompass()
end
