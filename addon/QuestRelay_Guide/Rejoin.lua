-- Plan an outdoor connector on demand. Each edge comes from the planner's
-- directed terrain graph; separate floors, fatigue water and lava are excluded.
local CELL, GRID = 25 / 3, 4096
local DR, DC = {-1,1,0,0,-1,-1,1,1}, {0,0,-1,1,-1,1,-1,1}
local uiMap = {[0]=1415, [1]=1414, [2991]=2521}
local names = {[0]="Eastern Kingdoms", [1]="Kalimdor", [2991]="Zephras Isle"}
local decoded, slots, cursor = {}, {}, 1
local function has(value, bit)
  return math.floor(value / 2^bit) % 2 == 1
end

function QuestRelay:RejoinCell(map, row, col)
  if row < 0 or row >= GRID or col < 0 or col >= GRID then return 0,false,false end
  local key = map * 4096 + math.floor(row / 64) * 64 + math.floor(col / 64)
  local raw = decoded[key]
  if not raw then
    local packed = self.rejoinTiles and self.rejoinTiles[key]
    if not packed then return 0,false,false end
    local lib = (LibStub and LibStub("LibDeflate",true)) or LibDeflate
    if not lib then return 0,false,false end
    raw = lib:DecompressDeflate(lib:DecodeForPrint(packed))
    if not raw or #raw ~= 5120 then return 0,false,false end
    if slots[cursor] then decoded[slots[cursor]] = nil end
    decoded[key], slots[cursor], cursor = raw, key, cursor % 64 + 1
  end
  local cell = row % 64 * 64 + col % 64
  local byte, bit = math.floor(cell / 8), cell % 8
  return raw:byte(1+cell), has(raw:byte(4097+byte),bit), has(raw:byte(4609+byte),bit)
end

local function grid(yards) return math.floor(2048 - yards / CELL) end
local function center(cell) return (2048 - cell - .5) * CELL end
local function cellId(row,col) return row * GRID + col end

local function push(heap, value)
  local i = #heap + 1
  while i > 1 do
    local p = math.floor(i/2)
    if heap[p] <= value then break end
    heap[i], i = heap[p], p
  end
  heap[i] = value
end
local function pop(heap)
  local first, last = heap[1], table.remove(heap)
  if #heap > 0 then
    local i = 1
    while 2*i <= #heap do
      local c = 2*i
      if c < #heap and heap[c+1] < heap[c] then c = c+1 end
      if heap[c] >= last then break end
      heap[i], i = heap[c], c
    end
    heap[i] = last
  end
  return first
end

local function estimate(r,c,goals)
  local best = math.huge
  for _,g in ipairs(goals) do
    local dy,dx = math.abs(r-g.r), math.abs(c-g.c)
    best = math.min(best, 10*math.max(dx,dy) + 4*math.min(dx,dy))
  end
  -- Rejoin favors a responsive search. Higher weight changes the choice of
  -- legal path, never whether a move can cross a particular wall.
  return math.floor(best * 1.5)
end

local function point(b,map,n,w)
  return {mapID=map,x=(w-b.west)/b.width,y=(n-b.north)/b.height}
end

local function trail(previous,id,goal,b,map,pn,pw)
  local ids = {id}
  while previous[id] do
    id = previous[id]
    ids[#ids+1] = id
  end
  local result = {point(b,map,pn,pw)}
  local function append(n,w)
    local p = point(b,map,n,w)
    local last = result[#result]
    if math.abs(last.x-p.x) + math.abs(last.y-p.y) > 1e-10 then result[#result+1] = p end
  end
  -- Preserve every bend and only merge consecutive collinear cell edges.
  for i = #ids,1,-1 do
    if i == #ids or i == 1 or ids[i+1]-ids[i] ~= ids[i]-ids[i-1] then
      append(center(math.floor(ids[i]/GRID)),center(ids[i]%GRID))
    end
  end
  append(goal.n,goal.w)
  return result
end

local function search(self,instance,b,map,pn,pw,goals)
  local r,c = grid(pn),grid(pw)
  local start = cellId(r,c)
  local destinations = {}
  for _,g in ipairs(goals) do destinations[cellId(g.r,g.c)] = g end
  local radix = GRID * GRID
  local costs, previous, heap = {[start]=0},{},{}
  push(heap,estimate(r,c,goals)*radix+start)
  local visited, work = 0, 0
  while #heap > 0 do
    local entry = pop(heap)
    local id, score = entry%radix, math.floor(entry/radix)
    r,c = math.floor(id/GRID),id%GRID
    local cost = costs[id]
    if cost + estimate(r,c,goals) == score then
      local goal = destinations[id]
      if goal then return trail(previous,id,goal,b,map,pn,pw),goal end
      local mask = self:RejoinCell(instance,r,c)
      for d = 1,8 do
        if has(mask,d-1) then
          local nr,nc = r+DR[d],c+DC[d]
          local nextId = cellId(nr,nc)
          local _,_,swim = self:RejoinCell(instance,nr,nc)
          local weight = d <= 4 and 10 or 14
          local g = cost + (swim and weight*1.5 or weight)
          if not costs[nextId] or g < costs[nextId] then
            costs[nextId],previous[nextId] = g,id
            push(heap,(g+estimate(nr,nc,goals))*radix+nextId)
          end
        end
      end
      visited = visited+1
      if visited >= 160000 then return nil,"Search limit reached. Move closer to your route and try again." end
    end
    -- Yield even when removing duplicate heap entries. The UI remains live
    -- and a new request or a change of step can cancel the old job.
    work = work + 1
    if work == 200 then work = 0; coroutine.yield() end
  end
  return nil,"No connected outdoor walk was found. Try another road or a flight closer to your route."
end

local function targets(self,step,path,b,pn,pw,instance,allowApproach)
  local list, byId = {},{}
  local function add(n,w,index,fraction)
    local r,c = grid(n),grid(w)
    local id = cellId(r,c)
    local dist = (n-pn)^2 + (w-pw)^2
    local old = byId[id]
    if old and old.dist <= dist then return end
    local goal = {r=r,c=c,n=n,w=w,dist=dist,path=path,index=index,fraction=fraction}
    if not old then list[#list+1] = id end
    byId[id] = goal
  end
  if path then
    for i = path.nextTurn or 2,#path.points do
      local a,z = path.points[i-1],path.points[i]
      local n,w = b.north+a.y*b.height,b.west+a.x*b.width
      local dn,dw = (z.y-a.y)*b.height,(z.x-a.x)*b.width
      local length = dn*dn+dw*dw
      local low = i == path.nextTurn and path.fraction or 0
      local f = length > 0 and math.min(1,math.max(low,((pn-n)*dn+(pw-w)*dw)/length)) or 1
      add(n+f*dn,w+f*dw,i,f)
      add(n+dn,w+dw,i,1)
    end
  else
    local x,y = tonumber(step.x),tonumber(step.y)
    local map = self:MapForZone(step.zoneName, step.zone)
    if not x or not y or x<0 or y<0 or x>100 or y>100 or not map then
      return nil,"This objective has no known outdoor position."
    end
    local target,n,w = self:WorldPos(map,x/100,y/100)
    if target ~= instance then
      return nil, names[target] and ("Travel to "..names[target]..", then select Rejoin route.") or
        "Leave the instance or enter the objective's zone, then select Rejoin route."
    end
    if not n or not w then return nil,"This objective has no known outdoor position." end
    add(n,w)
    local row,col = grid(n),grid(w)
    local _,canAttach = self:RejoinCell(instance,row,col)
    if allowApproach and not canAttach then
      -- A master can stand on a platform with ambiguous elevation. End the
      -- outdoor trail nearby and keep the exact pin for the final approach.
      for r=row-1,row+1 do
        for c=col-1,col+1 do
          local cn,cw = center(r),center(c)
          if (n-cn)^2 + (w-cw)^2 <= 12^2 then add(cn,cw) end
        end
      end
    end
  end
  table.sort(list,function(a,z) return byId[a].dist < byId[z].dist end)
  local goals = {}
  for _,id in ipairs(list) do
    local g = byId[id]
    local _,canAttach = self:RejoinCell(instance,g.r,g.c)
    if canAttach then
      goals[#goals+1] = g
      if #goals == 8 then break end
    end
  end
  if #goals == 0 then return nil,"This part of the route has no unambiguous outdoor terrain." end
  return goals
end

function QuestRelay:RejoinRoute(quiet)
  local function report(message) if not quiet then self:Print(message) end end
  local function fail(reason) report(reason); return false end
  self.rejoinJob = nil
  local step = self:CurrentStep()
  if not step then return fail("Select an active guide step first.") end
  if self:IsBagPickupStep(step) then return fail(step.detail) end
  local level = self:CombatLevelWait(step)
  if level then return fail("Reach level "..level.." before travelling to this combat objective.") end
  if IsInInstance and IsInInstance() then return fail("Step outside the instance, then select Rejoin route.") end
  if UnitOnTaxi and UnitOnTaxi("player") then return fail("Select Rejoin route after landing.") end
  local state = self.walkNavigation
  if state and state.step == step and state.boarded and not state.landed then
    local _,_,_,status = self:ActiveWalk(step)
    if status == "In transit" then return fail("Select Rejoin route after landing at your stop.") end
  end
  local instance,pn,pw = self:PlayerWorldPos()
  local map = uiMap[instance]
  local b = map and self:WalkMapBounds(map)
  if not pn or not pw or not b then return fail("Outdoor position unavailable. Try again outside.") end
  local path = self:RejoinLeg(step,instance)
  local destination = self:NavigationStep(step)
  if destination ~= step then path = nil end
  local goals,reason = targets(self,destination,path,b,pn,pw,instance,step.kind == "travel")
  if not goals then return fail(reason) end
  local _,canAttach = self:RejoinCell(instance,grid(pn),grid(pw))
  if not canAttach then return fail("Move onto open ground or a nearby road, then select Rejoin route.") end
  if goals[1].dist <= 5^2 then return fail("You are already on this part of the route.") end
  if not (C_Timer and C_Timer.After) then return fail("Rejoin route requires the in-game timer.") end
  local job = coroutine.create(function() return search(self,instance,b,map,pn,pw,goals) end)
  self.rejoinJob = job
  report("Finding a walk back to your route...")
  local function tick()
    if self.rejoinJob ~= job then return end
    if self:CurrentStep() ~= step then self.rejoinJob = nil; return end
    local ok,result,dest = coroutine.resume(job)
    if ok and coroutine.status(job) ~= "dead" then C_Timer.After(0,tick); return end
    self.rejoinJob = nil
    if not ok then return fail("The return path could not be read.") end
    if not result then return fail(dest) end
    local pc,n,w = self:PlayerWorldPos()
    if pc ~= instance or not n or not w or (pn-n)^2+(pw-w)^2 > 35^2 or
        (IsInInstance and IsInInstance()) or (UnitOnTaxi and UnitOnTaxi("player")) then
      return fail("Your position changed. Select Rejoin route again.")
    end
    if #result < 2 then return fail("You are already on this part of the route.") end
    local current = self.walkNavigation
    if not current or current.step ~= step then return end
    current.rejoin = {map=map,points=result,destination=dest}
    report("Follow the gold trail to rejoin your current objective.")
    self:RefreshAll()
  end
  C_Timer.After(0,tick)
  return true
end
