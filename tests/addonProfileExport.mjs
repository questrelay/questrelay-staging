import { execFileSync } from "node:child_process";

// Run the same Lua command that fills the in-game clipboard window.
export function addonProfileExport(character) {
  const script = `
    SlashCmdList, QuestRelay = {}, {}
    LibDeflate = dofile("addon/QuestRelay_Guide/Libs/LibDeflate/LibDeflate.lua")
    dofile("addon/QuestRelay_Guide/Commands.lua")
    function QuestRelay:ProfileJSON() return io.read("*a") end
    function QuestRelay:ShowTextWindow(title, text) io.write(text) end
    SlashCmdList.QUESTRELAY("profile")
  `;
  return execFileSync("luajit", ["-e", script], {
    cwd: new URL("../", import.meta.url), input: JSON.stringify(character), encoding: "utf8",
  }).replace(/\r\n/g, "\n");
}
