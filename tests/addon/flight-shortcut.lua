-- A saved guide sends the player to Wild Gryphons in Hillsbrad. Starting at
-- Hammerfall instead of the previous quest changes which journey is faster.
dofile("tests/addon/frames.lua")
local base = "addon/QuestRelay_Guide/"
for _,file in ipairs({"Core","Walking","Rejoin","UI","Compass","Profile","TaxiFares","Automation","DungeonData","RejoinTerrain"}) do
  dofile(base .. file .. ".lua")
end
LibDeflate = dofile(base .. "Libs/LibDeflate/LibDeflate.lua")
local q = QuestRelay
local step = {id="s36",kind="travel",title="Travel to Hillsbrad Foothills",zoneName="Hillsbrad Foothills",zone=267,
  x=78.7,y=34.86,detail="From Arathi Highlands · about 5 min",flightTo=0}
local current, zone, x, y = step, 45, 73.7, 30.2
local cash, faction, speed, flying, combat, inside, browsing = 10000, "Horde", 7, false, false, false, false
local byZone = {[45]={1417,"Arathi Highlands"},[267]={1424,"Hillsbrad Foothills"}}
local maps = {
  [1415]={7466.600098,-16000,16000,-19199.90039},
  [1417]={-133.333328,-2533.33325,-866.666625,-4466.66650},
  [1424]={400,-1733.333251,1066.666625,-2133.333251},
}
local known = {[13]=true,[17]=true}
QuestRelayDB = {settings={autoFly=false,compass=true},flightPointsByCharacter={Test=known}}
function q:CharacterKey() return "Test" end
function q:CurrentStep() return current end
function q:Steps() return {current} end
function q:IsBrowsing() return browsing end
function q:WorldPos(map,mx,my)
  local b=maps[map]
  if b then return 0,b[1]+my*(b[2]-b[1]),b[3]+mx*(b[4]-b[3]) end
end
function q:PlayerPos() return byZone[zone][2],x,y,zone end
function q:PlayerWorldPos() return self:WorldPos(byZone[zone][1],x/100,y/100) end
function q:MapForZone(_,id) return byZone[id] and byZone[id][1] end
function UnitFactionGroup() return faction end
function UnitOnTaxi() return flying end
function UnitAffectingCombat() return combat end
function IsInInstance() return inside end
function GetMoney() return cash end
function GetUnitSpeed() return 0,speed end
function GetLocale() return "enUS" end
function GetPlayerFacing() return 0 end
function q:RestorePosition() end
function q:RefreshAll() end
function q:UpdateProfile() end
local completed, bookings, tasks = 0, 0, {}
function q:MarkDone(id) assert(id == step.id); completed = completed + 1 end
function TakeTaxiNode() bookings=bookings+1 end
C_Timer={After=function(_,run) tasks[#tasks+1]=run end}
local function drain() while #tasks>0 do table.remove(tasks,1)() end end
local function unchanged()
  q:CheckTravel()
  assert(q:NavigationStep(step)==step and completed==0)
end

x,y=57.4,74.4
unchanged()
x,y=73.7,30.2
known[13]=nil; unchanged(); known[13]=true
faction="Alliance"; unchanged(); faction="Horde"
cash=329; unchanged(); cash=10000
combat=true; unchanged(); combat=false
inside=true; unchanged(); inside=false
speed=14; unchanged(); speed=7
browsing=true; unchanged(); browsing=false
step.walkPath="1415:some-verified-leg"; unchanged(); step.walkPath=nil
step.walkOnly=true; unchanged(); step.walkOnly=nil
step.quest=12345; unchanged(); step.quest=0
step.manualTransfer=true; unchanged(); step.manualTransfer=nil
step.title="Cross by boat"; unchanged(); step.title="Walk to Hillsbrad Foothills"
QuestRelayDB.flightConnectionsByCharacter={Test={[17]={[13]=true}}}; unchanged()
QuestRelayDB.flightConnectionsByCharacter=nil
local liveQuest, ready, unreadable
function q:QuestLogCount() return (liveQuest or unreadable) and 1 or 0 end
function q:QuestLogInfo() return {questID=liveQuest,title="Test"} end
function q:QuestFailed() return false end
function q:QuestReadyForTurnIn() return ready end
local escort, timed
for id,kind in pairs(assert(q.FlightShortcutRestrictions)) do
  if kind=="escort" then escort=id elseif kind=="timed" then timed=id end
end
liveQuest=assert(escort); q.flightTravelRestricted=nil; unchanged()
liveQuest=nil; unreadable=true; q.flightTravelRestricted=nil; unchanged(); unreadable=false
liveQuest=assert(timed); ready=true; q.flightTravelRestricted=nil; unchanged()
liveQuest=nil; ready=nil
C_QuestLog={GetQuestTimers=function() return {{questID=12345,questTimer=60}} end}
q.flightTravelRestricted=nil; unchanged(); C_QuestLog=nil; q.flightTravelRestricted=nil

q:CheckTravel()
local flight=q:NavigationStep(step)
assert(flight.flightTo==13 and flight.title=="Fly to Tarren Mill" and q:DisplayStepDetail(step):find("Urda at Hammerfall"))
local px,py=q:StepPositionOnMap(step,1417)
assert(px==.7306 and py==.3262 and q:StepPositionOnMap(step,1424)==nil)
local waypoint
TomTom={AddWaypoint=function(_,map,mx,my,info) waypoint={map,mx,my,info.title}; return waypoint end,RemoveWaypoint=function() end}
q:CreateCompass()
q:RefreshCompass()
assert(q.CompassMain.text=="Fly to Tarren Mill" and q.CompassSub.text:find("Urda") and q.CompassContext.text:find("Arathi"))
assert(waypoint[1]==1417 and waypoint[2]==px and waypoint[3]==py and waypoint[4]==flight.title,
  "before terrain is ready the external waypoint must already point to the master")
drain()
local _,points,_,_,phase=q:ActiveWalk(step)
assert(points and phase=="rejoin","expected Hammerfall terrain trail")
q:RefreshCompass()
assert(q.CompassDirection.text=="Flight master" and waypoint[1]==1415,"follow real outdoor turns to the master")
local last=points[#points]
local _,n,w=q:WorldPos(last.mapID,last.x,last.y)
local _,fn,fw=q:WorldPos(1417,px,py)
assert((n-fn)^2+(w-fw)^2<=12^2,"terrain approach must finish next to Urda")
step.title="Travel to Hillsbrad Foothills"
x,y=73.06,32.62
q:CheckTravel()
assert(q:NavigationStep(step)==flight and completed==0,"reaching Urda cannot complete a walk to Hillsbrad")
local origin={id=17,name=q.FlightLandings[17].name,state="CURRENT",slot=1,native=true}
local offered={id=13,name=q.FlightLandings[13].name,state="REACHABLE",slot=2,native=true}
local menu={origin}
function q:TaxiNodes() return menu end
local fare, hops, originSlot=330,1,1
function TaxiNodeCost() return fare end
function GetNumRoutes() return hops end
function TaxiGetNodeSlot(_,_,from) return from and originSlot or 2 end
-- Two learned destinations serving the same zone are plausible before the menu opens.
-- Rejecting the better one must not promote a second, unverified connection.
q.FlightLandings[99999]=q.FlightLandings[13]
q.DirectFlights[17][99999]={minutes=q.DirectFlights[17][13].minutes+.05,fare=330}
known[99999]=true
q:OnFlightMapOpened()
assert(q:NavigationStep(step)==step,"remove suggestion when the actual menu omits the destination")
q:CheckTravel()
assert(q:NavigationStep(step)==step,"do not promote another unverified destination at the same master")
known[99999],q.DirectFlights[17][99999],q.FlightLandings[99999]=nil,nil,nil
menu={origin,offered}
QuestRelayDB.settings.autoFly=true
hops=2; q:OnFlightMapOpened(); unchanged(); hops=1
originSlot=42; q:OnFlightMapOpened(); unchanged(); originSlot=1
fare=cash+1; q:OnFlightMapOpened(); unchanged(); fare=330
q:OnFlightMapOpened()
assert(q:NavigationStep(step).flightTo==13 and bookings==0,"optional taxi is always manual")
flying=true; q:CheckTravel()
assert(q:NavigationStep(step)==step and completed==0)
zone,x,y=267,step.x,step.y; q:CheckTravel(); assert(completed==0,"in-flight proximity cannot advance")
x,y=q.FlightLandings[13].x,q.FlightLandings[13].y
flying=false; q:CheckTravel(); drain()
assert(q:StepPositionOnMap(step,1424)==step.x/100 and completed==0,"landing restores the original destination")
local _,onward=q:ActiveWalk(step)
assert(onward,"expected a connected terrain trail after landing at Tarren Mill")
x,y=step.x,step.y; q:CheckTravel(); assert(completed==1)
-- Simulate a UI reload during another ride. Only an observed landing at the
-- destination-zone station can start an onward connector without a remembered booking.
q.shortcutLanding,q.nearbyFlight,q.walkNavigation=nil,nil,nil
flying=true; q:CheckTravel()
assert(q.shortcutLanding and not q.shortcutLanding.to and completed==1)
x,y=q.FlightLandings[13].x,q.FlightLandings[13].y
flying=false; q:CheckTravel(); drain()
assert(select(2,q:ActiveWalk(step)) and completed==1,"restore the onward walk after an in-flight UI reload")
print("Nearby flight suggestions, map pins, terrain approaches and travel completion passed")
