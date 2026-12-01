function QuestRelay:SameDungeonContact(a,b)
  return a and b and a.id and a.id==b.id and a.kind==b.kind and a.zone==b.zone and
    a.map==b.map and a.floor==b.floor and a.x==b.x and a.y==b.y and a.inside==b.inside
end

-- The embedded preview and the full map must identify a pin in the same way.
function QuestRelay:DungeonContactTarget(contact,role)
  if not contact or contact.useItem then return end
  if self:CanShowDungeonContact(contact) then
    if contact.kind=="item" then
      local source=setmetatable({name=contact.sourceName or contact.name},{__index=contact})
      return source,"Source map","Item source"
    end
    return contact,contact.inside and "Floor map" or "Map",role
  end
  if contact.inside then
    local entrances=self.DungeonData.entrances
    local entrance=entrances and entrances[contact.zone]
    if self:CanShowDungeonContact(entrance) then return entrance,"Entrance","Entrance" end
  end
end

local function useMap(model,location)
  if location then
    model.map,model.zone,model.floor=location.map,location.zone,location.floor
  end
end

local function addPin(model,target,role,selected)
  local pins=model.pins
  local first=pins[1]
  if first and target.x==first.x and target.y==first.y then
    -- Two NPCs can occupy one point, or both ends can resolve to one entrance.
    if first.name~=target.name then first.name=first.name .. " / " .. target.name end
    if first.role=="Start" and role=="Turn in" then
      first.role="Start and turn in"
    elseif selected then
      first.role=role
    end
    return 1
  end
  pins[#pins+1]={x=target.x,y=target.y,name=target.name,role=role}
  return #pins
end

local function overview(self,model,dungeon)
  if dungeon and dungeon.preview then
    useMap(model,dungeon.preview)
    return
  end
  local entrance=self.DungeonData.entrances and self.DungeonData.entrances[model.zone]
  if self:CanShowDungeonContact(entrance) then
    useMap(model,entrance)
    model.focus=addPin(model,entrance,"Entrance")
  else
    model.note=model.zone and "Dungeon map unavailable." or "Select a dungeon."
  end
end

local function noPosition(self,model,contact)
  if not contact then
    model.note="Quest contact unknown."
    return
  end
  model.zone=contact.zone
  local dungeon=self.DungeonData.dungeons[contact.zone]
  if dungeon and dungeon.preview then
    useMap(model,dungeon.preview)
  else
    model.map=self.DungeonData.previewZones and self.DungeonData.previewZones[contact.zone]
  end
  model.note="No recorded position for " .. contact.name .. (contact.zone and (" in " .. contact.zone) or "") .. "."
end

function QuestRelay:DungeonPreviewModel(dungeonName,entry,selectedEnd)
  local model={zone=dungeonName,title=entry and entry.name or dungeonName,pins={}}
  if not entry then
    overview(self,model,self.DungeonData.dungeons[dungeonName])
    return model
  end
  if selectedEnd~="start" and selectedEnd~="finish" then
    local held=entry.status=="In quest log" or entry.status=="Turned in"
    selectedEnd=held and "finish" or "start"
  end
  model.selectedEnd=selectedEnd
  local start,_,startRole=self:DungeonContactTarget(entry.start,"Start")
  local finish,_,finishRole=self:DungeonContactTarget(entry.finish,"Turn in")
  local target,role=start,startRole
  if selectedEnd=="finish" then target,role=finish,finishRole end
  local contact=entry[selectedEnd]
  if not target then
    noPosition(self,model,contact)
  else
    useMap(model,target)
  end
  if contact and contact.useItem then
    model.note="Use " .. contact.useItem .. "."
  elseif selectedEnd=="start" and contact and contact.kind=="item" and entry.carried then
    model.note="Use " .. contact.name .. " in your bags."
  elseif role=="Entrance" then
    model.note="Entrance only. No recorded position for " .. contact.name .. "."
  end
  if not target then
    local dungeon=self.DungeonData.dungeons[dungeonName]
    if not model.map and dungeon and dungeon.preview then
      useMap(model,dungeon.preview)
      model.note="Dungeon overview. " .. model.note
    end
    return model
  end
  if start and start.map==target.map and start.floor==target.floor and start.zone==target.zone then
    local i=addPin(model,start,startRole)
    if selectedEnd=="start" then model.focus=i end
  end
  if finish and finish.map==target.map and finish.floor==target.floor and finish.zone==target.zone then
    local i=addPin(model,finish,finishRole,selectedEnd=="finish")
    if selectedEnd=="finish" then model.focus=i end
  end
  return model
end
