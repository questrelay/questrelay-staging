time = os.time
SlashCmdList = {}
strmatch = string.match
dofile("addon/QuestRelay_Guide/Libs/LibStub/LibStub.lua")
dofile("addon/QuestRelay_Guide/Libs/LibDeflate/LibDeflate.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Commands.lua")
local player = "Arin"
function UnitName() return player end
function GetRealmName() return "Test Realm" end
local lastMessage
function QuestRelay:Print(text) lastMessage = text end
function QuestRelay:RefreshAll() end
QuestRelay:InitDB()
QuestRelayGuides = {
  First = {name="First",id="old",character={name="Arin",realm="Test Realm"},steps={}},
  Other = {name="Other",id="alt",character={name="Borin",realm="Test Realm"},steps={}},
}
QuestRelayActive = "First"
QuestRelayDB.activeByCharacter["Arin-Test Realm"] = "First"
QuestRelayDB.activeByCharacter["Borin-Test Realm"] = "Other"
local raw = "QR1~Hillsbrad~20~30\ns1~travel~267~Hillsbrad~31~42~0~~Cross the bridge~"
assert(QuestRelay:ImportGuideString(raw))
assert(QuestRelay:GetGuide().name == "Hillsbrad", "import should immediately activate the guide for the current character")
local progress = QuestRelay:State()
progress.done.s1, progress.current, progress.browsing = true, "s1", true
QuestRelay:GetGuide().steps[1].detail = "An updated waypoint in this imported guide"
assert(QuestRelay:ImportGuideString(raw:gsub("\n","\r\n")))
assert(QuestRelay:State() == progress and progress.done.s1 and progress.browsing, "retrying the same import should preserve the player's position and marks")
QuestRelay:UseGuide("Other")
assert(QuestRelay:GetGuide().name == "Hillsbrad" and not lastMessage:find("Following", 1, true), "can't report following another character's guide")
assert(QuestRelayDB.activeByCharacter["Borin-Test Realm"] == "Other")
assert(QuestRelay:ImportGuideString(raw:gsub("Cross the bridge","Meet the courier")))
assert(not QuestRelay:State().done.s1, "a different itinerary may reuse the same step IDs")
player = "Borin"
assert(QuestRelay:GetGuide().name == "Other", "importing must preserve the other character's choice")
player = "Arin"
local original = QuestRelay:GetGuide()
local originalState = QuestRelay:State()
local text = QuestRelay:EncodeGuideText({name=original.name,startLevel=20,targetLevel=30,
  steps={{id="s1",kind="travel",title="Walk"},{id="s2",kind="talk",title="Speak"}}})
local header, first = text:match("^([^\n]+)\n([^\n]+)")
for _, incomplete in ipairs({header.."\n"..first, header.."\n"..first.."\nbroken", header.."\n"..first.."\n"..first}) do
  assert(not QuestRelay:ImportGuideString(incomplete), "truncated or duplicate rows must not replace a saved route")
  assert(QuestRelay:GetGuide() == original and QuestRelay:State() == originalState)
end
local function desktop(name, owner, id)
  return {name=name, character={name=owner, realm="Test Realm"}, libraryId=id, id=id.."/r1",
    steps={{id="s1", kind="travel", title="Cross "..id}}}
end
local arin, borin = desktop("Shared", "Arin", "a"), desktop("Shared", "Borin", "b")
local literal = desktop("Shared [Arin-Test Realm]", "Arin", "c")
QuestRelayGuides = { ["@@route:a"]=arin, ["@route:b"]=borin, [literal.name]=literal }
QuestRelayActive = "@route:b"
QuestRelayDB.activeByCharacter["Arin-Test Realm"] = "Shared" -- The old name-only preference.
QuestRelayDB.activeByCharacter["Borin-Test Realm"] = nil
assert(QuestRelay:GetGuide() == arin)
local ownProgress = QuestRelay:State()
ownProgress.done.s1 = true
player = "Borin"
assert(QuestRelay:GetGuide() == borin and not QuestRelay:State().done.s1)
QuestRelay:UseGuide("Shared")
assert(QuestRelay:GetGuide() == borin)
player = "Arin"
assert(QuestRelay:GetGuide() == arin and QuestRelay:State() == ownProgress)

local messages = {}
function QuestRelay:Print(text) messages[#messages+1] = text end
QuestRelay:PrintGuideList()
local stars = 0
for _, message in ipairs(messages) do if message:find("* ", 1, true) then stars = stars + 1 end end
assert(stars == 1)
QuestRelay:UseGuide(literal.name)
assert(QuestRelay:GetGuide() == literal, "a real display name wins over a generated command label")
local function labelFor(guide)
  for _, entry in ipairs(QuestRelay:GuideChoices()) do if entry.guide == guide then return entry.label end end
end
QuestRelay:UseGuide(labelFor(arin))
assert(QuestRelay:GetGuide() == arin and QuestRelay:State() == ownProgress)

local imported = "QR1~Shared~20~30\ns1~travel~267~Hillsbrad~31~42~0~~Visit the inn~"
QuestRelayGuideAliases = { Shared={"@@route:a", "@route:b"} }
arin.steps[1] = { id="s1", kind="travel", zone=267, x=31, y=42, title="Visit the inn", walkPath="267:0,0;100,100" }
assert(QuestRelay:ImportGuideString(imported))
local copy, copyProgress = QuestRelay:GetGuide(), QuestRelay:State()
assert(copy == QuestRelayDB.imported.Shared and copyProgress ~= ownProgress)
assert(copy.steps[1].walkPath == arin.steps[1].walkPath, "matching imports inherit geometry from the correct same-named desktop route")
QuestRelay:UseGuide(labelFor(arin))
assert(QuestRelay:GetGuide() == arin)
QuestRelay:UseGuide("Shared")
assert(QuestRelay:GetGuide() == arin and messages[#messages]:find("Several",1,true))
QuestRelay:UseGuide(labelFor(copy))
assert(QuestRelay:GetGuide() == copy and QuestRelay:State() == copyProgress)
QuestRelay:UseGuide(labelFor(arin))

-- The library ID survives a rename/regeneration or losing a same-name sibling.
local revised = desktop("Renamed", "Arin", "a")
revised.id = "a/r2"
QuestRelayGuides = {Renamed=revised, Shared=borin, [literal.name]=literal}
QuestRelayActive = "Shared"
assert(QuestRelay:GetGuide() == revised and not QuestRelay:State().done.s1)
player = "Borin"
assert(QuestRelay:GetGuide() == borin)
print("Guide import, duplicate names, character selection and progress passed")
