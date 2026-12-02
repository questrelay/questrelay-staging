-- Real map navigation with a small directed fixture. The unreachable strip
-- in the middle forces a detour through a specific pass.
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Walking.lua")
dofile("addon/QuestRelay_Guide/Rejoin.lua")
local terrainCell = QuestRelay.RejoinCell
local cell = 25 / 3
local function center(i) return (2048 - i - .5) * cell end
local function pos(row, col) return {mapID=1415, x=(col+.5)/4096, y=(row+.5)/4096} end
function QuestRelay:WorldPos(map, x, y)
  if map then return map == 1415 and 0 or 1, (2048-y*4096)*cell, (2048-x*4096)*cell end
end
function QuestRelay:MapForZone() return 1415 end
local row, col, inst = 1000, 1000, 0
function QuestRelay:PlayerWorldPos() return inst, center(row), center(col) end
local function allowed(r, c)
  return r >= 990 and r <= 1010 and c >= 995 and c <= 1030 and (c ~= 1010 or r == 1008)
end
local dr, dc = {-1,1,0,0}, {0,0,-1,1}
function QuestRelay:RejoinCell(map, r, c)
  if map ~= 0 or not allowed(r,c) then return 0,false,false end
  local mask = 0
  for d=1,4 do if allowed(r+dr[d],c+dc[d]) then mask=mask+2^(d-1) end end
  return mask,true,false
end
local start, finish = pos(1000,1019),pos(1000,1029)
local function encode(p) return math.floor(.5+p.x*100000)..","..math.floor(.5+p.y*100000) end
local step={id="farm",kind="reputation",zoneName="camp",x=finish.x*100,y=finish.y*100,
  walkPath="1415:"..encode(start)..";"..encode(finish)}
local steps={step}
local progress={current=step.id,done={older=true},grind={hound=12}}
function QuestRelay:CurrentStep() return steps[1] end
function QuestRelay:Steps() return steps end
function QuestRelay:State() return progress end
function QuestRelay:Print(msg) self.lastMessage=msg end
function QuestRelay:RefreshAll() end
local timer={}
C_Timer={After=function(_,fn) timer[#timer+1]=fn end}
local function drain() while #timer>0 do table.remove(timer,1)() end end
assert(QuestRelay:RejoinRoute())
drain()
local map,points,_,_,phase=QuestRelay:ActiveWalk(step)
assert(map==1415 and points and phase=="rejoin","expected terrain-based detour")
local crossed=false
for i=2,#points do
  local a,b=points[i-1],points[i]
  local ax,bx=a.x*4096-.5,b.x*4096-.5
  if ax < 1010 and bx>=1010 then
    local y=(a.y+(b.y-a.y)*(1010-ax)/(bx-ax))*4096-.5
    assert(math.abs(y-1008)<.2,"rejoin crossed the wall")
    crossed=true
  end
end
assert(crossed and progress.current=="farm" and progress.done.older and progress.grind.hound==12)
row,col=1000,1019
assert(select(5,QuestRelay:ActiveWalk(step))=="approach","expected handoff to original walking leg")
row,col=1000,1000
assert(QuestRelay:RejoinRoute())
steps={{id="new",kind="kill"}}
drain()
assert(select(5,QuestRelay:ActiveWalk(steps[1]))~="rejoin","stale result survived a step change")
steps={step}
UnitOnTaxi=function() return true end
assert(not QuestRelay:RejoinRoute() and QuestRelay.lastMessage:find("landing"))
UnitOnTaxi=nil
step.minCombatLevel=55
UnitLevel=function() return 45 end
assert(not QuestRelay:RejoinRoute() and QuestRelay.lastMessage:find("55"))
step.minCombatLevel=nil
IsInInstance=function() return true end
assert(not QuestRelay:RejoinRoute() and QuestRelay.lastMessage:lower():find("outside"))
local fromBag = {id="claw",kind="accept",item=16305,zoneName="camp",x=50,y=50,walkPath=step.walkPath,
  detail="Use Sharptalon's Claw in your bags to accept the quest"}
steps={fromBag}
assert(not QuestRelay:RejoinRoute() and QuestRelay.lastMessage:find("in your bags") and not QuestRelay.rejoinJob,
  "a bag starter is usable inside and has no outdoor detour, including older imports with a pin")
assert(select(4,QuestRelay:ActiveWalk(fromBag)) == "Use item", "a bag action has no minimap route")
steps={step}
IsInInstance=nil
inst=1
assert(not QuestRelay:RejoinRoute() and QuestRelay.lastMessage:find("Eastern Kingdoms"),"no cross-continent straight line")
inst=0
row,col=1000,1010
assert(not QuestRelay:RejoinRoute(),"cannot attach across blocked terrain")
-- The packaged Forever terrain must take the actual Valley of Trials pass
-- for an older guide with only an objective position.
dofile("addon/QuestRelay_Guide/Walking.lua") -- new map bounds for the real continent
dofile("addon/QuestRelay_Guide/RejoinTerrain.lua")
LibDeflate = dofile("addon/QuestRelay_Guide/Libs/LibDeflate/LibDeflate.lua")
QuestRelay.RejoinCell = terrainCell
local maps = {
  [1414]={1,12799.9004,-11733.2998,17066.5996,-19733.2109},
  [1411]={1,1808.3333,-1716.6666,-1962.49988,-7249.9995},
}
function QuestRelay:WorldPos(map,x,y)
  local m = maps[map]
  if m then return m[1],m[2]+y*(m[3]-m[2]),m[4]+x*(m[5]-m[4]) end
end
function QuestRelay:PlayerWorldPos() return self:WorldPos(1411,.445,.565) end
function QuestRelay:MapForZone() return 1411 end
steps = {{id="ridge",kind="travel",zoneName="Durotar",x=42,y=50.5}}
assert(QuestRelay:RejoinRoute(),QuestRelay.lastMessage)
drain()
local _,route,_,_,arriving = QuestRelay:ActiveWalk(steps[1])
assert(arriving == "rejoin" and route,QuestRelay.lastMessage)
local _,n,w = QuestRelay:WorldPos(1411,.474,.677)
local nearest = math.huge
for _,p in ipairs(route) do
  local _,y,x = QuestRelay:WorldPos(1414,p.x,p.y)
  nearest = math.min(nearest,math.sqrt((y-n)^2+(x-w)^2))
end
assert(nearest < 120,"The real route crossed the ridge instead of using its pass")
print("Terrain rejoin follows the pass, resumes the original route, and preserves guide progress")
