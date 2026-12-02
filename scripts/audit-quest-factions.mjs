import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "vite";

// Run with --sqlite=path/to/forever.sqlite to include reactions on override-only NPCs.
const option = name => process.argv.find(arg => arg.startsWith("--" + name + "="))?.slice(name.length + 3);
const data = resolve(option("data") ?? "public/data/forever");
const database = option("sqlite") ? new DatabaseSync(option("sqlite"), { readOnly: true }) : null;
const reaction = database?.prepare("SELECT friendly_to FROM m_npc WHERE id = ?");
const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
try {
  globalThis.fetch = async url => new Response(await readFile(resolve(data, String(url).split("/").at(-1))));
  const { loadDataset, hasRace, hasClass } = await server.ssrLoadModule("/src/core/data.ts");
  const { emptyCharacter } = await server.ssrLoadModule("/src/core/guide.ts");
  const { applyPlanningOverrides } = await server.ssrLoadModule("/src/core/planningOverrides.ts");
  const world = await loadDataset();
  const missingReactions = new Set();
  const extraReactions = new Map();
  const exceptions = new Set();
  const problems = new Set();
  const totals = { quests: world.quests.length, profiles: 0, questProfilePairs: 0, npcContacts: 0, unknownContacts: 0, itemStarts: 0 };
  for (const race of world.meta.races) {
    for (const classId of race.classes) {
      const profile = { ...emptyCharacter(race.id, classId, 40), zone: race.startZone };
      const prepared = applyPlanningOverrides(world, profile);
      totals.profiles++;
      for (const quest of prepared.quests) {
        if (!hasRace(quest, race.id) || !hasClass(quest, classId)) continue;
        totals.questProfilePairs++;
        for (const role of ["start", "end"]) {
          if (role === "start" && quest.sourceItem) {
            totals.itemStarts++;
            continue;
          }
          const ref = quest[role];
          if (ref?.type !== "npc") continue;
          totals.npcContacts++;
          let friendly = prepared.npcs[ref.id]?.friendly;
          if (!friendly && reaction) {
            if (!extraReactions.has(ref.id)) extraReactions.set(ref.id, reaction.get(ref.id)?.friendly_to);
            friendly = extraReactions.get(ref.id);
          }
          if (!friendly) {
            missingReactions.add(ref.id);
            totals.unknownContacts++;
          } else if (!friendly.includes(race.faction[0])) {
            const key = [quest.id, quest.name, role, ref.id, ref.name, race.faction].join(" / ");
            const scripted = quest.id === 5944 && role === "end" && ref.id === 12126 && /escort.*tower/i.test(ref.instruction ?? "");
            const disguise = quest.id === 92867 && ref.id === 219 && classId === 4 &&
              quest.requiredContactItem === 275706 && /Syndicate Uniform/.test(ref.instruction ?? "");
            if (scripted || disguise) exceptions.add(key);
            else problems.add(key);
          }
        }
      }
    }
  }
  console.log(JSON.stringify({ ...totals, extraNpcReactions: [...extraReactions.values()].filter(Boolean).length,
    unknownNpcIds: [...missingReactions].sort((a, b) => a - b), reviewedExceptions: [...exceptions].sort(),
    unexpectedContacts: [...problems].sort() }, null, 2));
  if (problems.size) process.exitCode = 1;
} finally {
  database?.close();
  await server.close();
}
