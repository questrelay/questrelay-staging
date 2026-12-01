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
print("Guide import selection and retry progress passed")
