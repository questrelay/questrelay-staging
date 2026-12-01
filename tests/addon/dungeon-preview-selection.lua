QuestRelay = {}
dofile("addon/QuestRelay_Guide/DungeonData.lua")
dofile("addon/QuestRelay_Guide/DungeonFloorArt.lua")
dofile("addon/QuestRelay_Guide/DungeonMap.lua")
dofile("addon/QuestRelay_Guide/DungeonPreviewSelection.lua")

local data = QuestRelay.DungeonData
local function quest(id, status)
  local row=data.quests[id]
  return {name=data.names[id],status=status,start=row.start,finish=row.finish}
end
local function preview(entry,endpoint)
  return QuestRelay:DungeonPreviewModel("Uldaman",entry,endpoint)
end

local chain=quest(2284,"Pick up")
local start=preview(chain)
assert(start.selectedEnd=="start" and start.map==1454 and #start.pins==1)
assert(start.pins[start.focus].name=="Dran Droffers" and start.pins[start.focus].role=="Start")
for _,status in ipairs({"In quest log","Turned in"}) do
  chain.status=status
  local held=preview(chain)
  assert(held.selectedEnd=="finish" and held.map==230 and held.floor==1 and held.zone=="Uldaman")
  assert(#held.pins==1 and held.pins[held.focus].name=="Remains of a Paladin" and held.pins[held.focus].x==53.26)
  assert(preview(chain,"start").map==1454)
end

local shared=quest(2278,"In quest log")
local common=preview(shared)
assert(QuestRelay:SameDungeonContact(shared.start,shared.finish))
assert(common.map==231 and common.floor==2 and #common.pins==1 and common.focus==1)
assert(common.pins[1].role=="Start and turn in" and common.pins[1].name=="The Discs of Norgannon")

local pair={name="Two contacts",status="In quest log",start=chain.finish,
  finish={kind="npc",id=1,name="Other NPC",zone="Uldaman",inside=true,map=230,floor=1,x=21,y=77}}
local both=preview(pair)
assert(both.map==230 and #both.pins==2 and both.pins[1].role=="Start" and both.pins[2].role=="Turn in")
assert(both.focus==2 and preview(pair,"start").focus==1)
pair.finish.x,pair.finish.y=pair.start.x,pair.start.y
local stacked=preview(pair)
assert(#stacked.pins==1 and stacked.pins[1].name:find("Remains of a Paladin",1,true) and
  stacked.pins[1].name:find("Other NPC",1,true),"both contacts should be identifiable at a shared point")

local necklace=quest(2198,"Pick up")
local source=preview(necklace)
assert(source.zone=="Badlands" and #source.pins==1)
assert(source.pins[1].role=="Item source" and source.pins[1].name=="Stonevault Rockchewer")
assert(necklace.start.name=="Shattered Necklace","a preview must not rename the catalog entry")
necklace.carried=true
assert(preview(necklace).note:find("in your bags",1,true))
local contract=quest(7604,"In quest log")
local handIn=preview(contract)
assert(#handIn.pins==1 and handIn.pins[1].name=="Lokhtos Darkbargainer")
assert(handIn.pins[1].role=="Turn in" and preview(contract,"start").pins[1].role=="Item source",
  "the selected role must remain correct when the vendor is also the turn-in NPC")
local plea=quest(8945,"In quest log")
local entrance=QuestRelay:DungeonPreviewModel("Stratholme",plea)
assert(entrance.map==1423 and entrance.pins[entrance.focus].role=="Entrance")
assert(entrance.pins[entrance.focus].name=="Stratholme" and entrance.note:find("Ysida Harmon",1,true))

data.dungeons.Uldaman.preview={map=230,floor=1,zone="Uldaman"}
local overview=preview(nil)
assert(overview.map==230 and #overview.pins==0 and not overview.focus)
local phial=quest(2201,"In quest log")
local remote=preview(phial)
assert(#remote.pins==0 and not remote.focus and remote.note:find("Talvash's Phial of Scrying",1,true))
assert(not QuestRelay:DungeonContactTarget(phial.finish,"Turn in"))

data.previewZones=data.previewZones or {}
data.previewZones.Badlands=1418
local unknown=preview({name="Unsurveyed",status="Locked",start={zone="Badlands",name="Missing point"}})
assert(unknown.map==1418 and not unknown.focus and #unknown.pins==0 and unknown.note:find("Missing point",1,true))
local missing=preview({name="Unsurveyed",status="Locked"})
assert(missing.map==230 and #missing.pins==0 and not missing.focus and missing.note:find("overview",1,true))
local noArt=preview({name="Unsurveyed",status="In quest log",finish={zone="Unmapped city",name="Unknown contact"}})
assert(noArt.map==230 and #noArt.pins==0 and noArt.note:find("Unmapped city",1,true) and
  noArt.note:find("overview",1,true))
local inBag=preview({name="Unsurveyed",status="Pick up",start={kind="item",name="Ancient letter"},carried=true})
assert(#inBag.pins==0 and inBag.note:find("Use Ancient letter in your bags",1,true))
data.dungeons.Uldaman.preview=nil
local outdoor=preview(nil)
assert(outdoor.map==1418 and #outdoor.pins==1 and outdoor.pins[outdoor.focus].role=="Entrance")
assert(not QuestRelay:DungeonPreviewModel(nil).map and not QuestRelay:DungeonPreviewModel("Missing").map)
print("Dungeon map selections cover indoor and outdoor contacts, shared pins, item sources and fallback locations")
