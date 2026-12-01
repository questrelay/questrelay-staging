import { version as appVersion } from "../../package.json";
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import type { CharacterProfile, Dataset, Guide, GuideProgress, GuideStep } from "./types";
import { makeId, sanitizeProfile } from "./guide";
import type { QuestItemRequirements } from "./questItems";

/** LibDeflate's printable alphabet, used by the addon to decode the string. */
const PRINT_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789()";
const PRINT_INDEX = new Map([...PRINT_ALPHABET].map((char, index) => [char, index]));
const COMPRESSED_PREFIX = "WAYZ1:";

/** LibDeflate's EncodeForPrint: 3 bytes as 4 characters of 6 bits, low bits first. */
export function encodeForPrint(bytes: Uint8Array): string {
  const out: string[] = [];
  let index = 0;
  for (; index + 2 < bytes.length; index += 3) {
    const value = bytes[index] + bytes[index + 1] * 256 + bytes[index + 2] * 65536;
    out.push(
      PRINT_ALPHABET[value % 64],
      PRINT_ALPHABET[Math.floor(value / 64) % 64],
      PRINT_ALPHABET[Math.floor(value / 4096) % 64],
      PRINT_ALPHABET[Math.floor(value / 262144) % 64],
    );
  }
  let cache = 0;
  let bits = 0;
  for (; index < bytes.length; index += 1) {
    cache += bytes[index] * 2 ** bits;
    bits += 8;
  }
  while (bits > 0) {
    out.push(PRINT_ALPHABET[cache % 64]);
    cache = Math.floor(cache / 64);
    bits -= 6;
  }
  return out.join("");
}

/** LibDeflate's DecodeForPrint. Throws when the text holds a character outside the alphabet. */
export function decodeForPrint(text: string): Uint8Array {
  const value = text.replace(/^[\s\0-\x1f]+|[\s\0-\x1f]+$/g, "");
  const out: number[] = [];
  let index = 0;
  for (; index + 3 < value.length; index += 4) {
    const a = PRINT_INDEX.get(value[index]);
    const b = PRINT_INDEX.get(value[index + 1]);
    const c = PRINT_INDEX.get(value[index + 2]);
    const d = PRINT_INDEX.get(value[index + 3]);
    if (a === undefined || b === undefined || c === undefined || d === undefined) {
      throw new Error("This guide string contains characters that are not part of the format.");
    }
    const cache = a + b * 64 + c * 4096 + d * 262144;
    out.push(cache % 256, Math.floor(cache / 256) % 256, Math.floor(cache / 65536) % 256);
  }
  let cache = 0;
  let bits = 0;
  for (; index < value.length; index += 1) {
    const digit = PRINT_INDEX.get(value[index]);
    if (digit === undefined) {
      throw new Error("This guide string contains characters that are not part of the format.");
    }
    cache += digit * 2 ** bits;
    bits += 6;
  }
  while (bits >= 8) {
    out.push(cache % 256);
    cache = Math.floor(cache / 256);
    bits -= 8;
  }
  return Uint8Array.from(out);
}

/** The guide as compressed, printable text the addon decodes with LibDeflate. */
export function encodeGuide(guide: Guide): string {
  const packed = deflateSync(strToU8(encodeGuideText(guide)), { level: 9 });
  return wrap(COMPRESSED_PREFIX + encodeForPrint(packed));
}

/** WoW's EditBox wraps a very long single line slowly; the importer ignores the breaks. */
function wrap(text: string, width = 200): string {
  const lines: string[] = [];
  for (let index = 0; index < text.length; index += width) lines.push(text.slice(index, index + width));
  return lines.join("\n");
}

function objectiveRefs(step: GuideStep): NonNullable<GuideStep["objectiveRefs"]> {
  // Older batches stored only their primary objective. Keep title matching for those.
  const refs = step.objectiveRefs ?? (!step.group && step.questId && step.objectiveIndex
    ? [{ questId: step.questId, index: step.objectiveIndex }] : []);
  return refs.filter(ref => Number.isSafeInteger(ref.questId) && ref.questId > 0 && Number.isSafeInteger(ref.index) && ref.index > 0);
}

function mapCoordinate(value: number | string | undefined): number | undefined {
  if (value == null || (typeof value === "string" && value.trim() === "")) return undefined;
  const n = Number(value);
  return n >= 0 && n <= 100 ? n : undefined;
}

/** Compact, line-oriented text the addon can parse without a JSON library. */
export function encodeGuideText(guide: Guide): string {
  const header = ["WAY1", clean(guide.name), String(guide.summary.startLevel), String(guide.summary.targetLevel)].join("~");
  const lines = guide.steps.map((step) =>
    [
      clean(step.id),
      clean(step.kind),
      String(step.zone),
      clean(step.zoneName),
      mapCoordinate(step.x) ?? "",
      mapCoordinate(step.y) ?? "",
      String(step.questId ?? 0),
      clean(step.questName ?? ""),
      clean(step.title),
      clean(step.detail ?? ""),
      String(step.xp ?? 0),
      step.optional ? "1" : "0",
      String(step.flightTo ?? 0),
      String(step.npcId ?? 0),
      clean(step.npcName ?? ""),
      String(step.sourceItem ?? 0),
      objectiveRefs(step).map(ref => {
        const name = ref.name?.replace(/[%,:~\r\n]/g, char => "%" + char.charCodeAt(0).toString(16).padStart(2, "0"));
        return `${ref.questId}:${ref.index}${name ? ":" + name : ""}`;
      }).join(","),
    ].join("~"),
  );
  return [header, ...lines].join("\n");
}

type ImportedStep = Omit<GuideStep, "x" | "y"> & { x?: number; y?: number };

export function decodeGuide(text: string): { name: string; startLevel: number; targetLevel: number; steps: ImportedStep[] } {
  let value = text.trim();
  const compressed = value.startsWith(COMPRESSED_PREFIX) ? COMPRESSED_PREFIX : null;
  if (compressed) {
    try {
      value = strFromU8(inflateSync(decodeForPrint(value.slice(compressed.length).replace(/\s+/g, ""))));
    } catch {
      throw new Error("This guide string is damaged or incomplete.");
    }
  }
  const lines = value.trim().split(/\r?\n/);
  const header = lines.shift()?.split("~") ?? [];
  if (header[0] !== "WAY1") throw new Error("This is not a Wayfarer guide string.");
  const steps = lines
    .filter(Boolean)
    .map((line, index) => {
      const fields = line.split("~");
      const refs = (fields[16] ?? "").split(",").flatMap(pair => {
        const match = /^(\d+):(\d+)(?::(.*))?$/.exec(pair);
        if (!match) return [];
        const questId = Number(match[1]);
        const index = Number(match[2]);
        const name = match[3]?.replace(/%([a-f\d]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
        return questId > 0 && index > 0 && Number.isSafeInteger(questId) && Number.isSafeInteger(index) ? [{ questId, index, name }] : [];
      });
      const [id, kind, zone, zoneName, x, y, questId, questName, title, detail, xp, optional, flightTo, npcId, npcName, sourceItem] = fields;
      return {
        id: id || `s${index + 1}`,
        kind: (kind || "note") as GuideStep["kind"],
        zone: Number(zone) || 0,
        zoneName: zoneName || "Azeroth",
        x: mapCoordinate(x),
        y: mapCoordinate(y),
        questId: Number(questId) || undefined,
        questName: questName || undefined,
        title: title || "Step",
        detail: detail || undefined,
        xp: Number(xp) || undefined,
        optional: optional === "1",
        flightTo: Number(flightTo) || undefined,
        npcId: Number(npcId) || undefined,
        npcName: npcName || undefined,
        sourceItem: Number(sourceItem) || undefined,
        objectiveRefs: refs.length ? refs : undefined,
      };
    });
  return {
    name: header[1] || "Imported guide",
    startLevel: Number(header[2]) || 1,
    targetLevel: Number(header[3]) || 60,
    steps,
  };
}

function clean(value: string): string {
  return value.replace(/[~\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

function luaString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n")}"`;
}

function luaNumber(value: number | undefined | null): string {
  return Number.isFinite(value ?? NaN) ? String(value) : "0";
}

/** The data addon the desktop app writes into the game's AddOns folder. */
export function guideToLua(guides: Guide[], activeId: string | null, progress?: Record<string, GuideProgress>, questItems?: QuestItemRequirements): string {
  const active = guides.find((g) => g.id === activeId) ?? guides[0] ?? null;
  const lines: string[] = [
    "-- Wayfarer guide data. Generated by the app; do not edit by hand.",
    "-- This addon is data only. The Wayfarer_Guide addon reads it.",
    `WayfarerDataVersion = "${appVersion}"`,
    "WayfarerActive = " + (active ? luaString(active.name) : "nil"),
    "WayfarerGuideOrder = {",
  ];
  for (const guide of guides) lines.push(`  ${luaString(guide.name)},`);
  lines.push("}", "WayfarerQuestItems = {");
  const requirements = questItems ?? {};
  for (const questId of Object.keys(requirements).map(Number).sort((a, b) => a - b)) {
    const items = requirements[questId].map(([id, count]) => `{${luaNumber(id)},${luaNumber(count)}}`).join(",");
    lines.push(`  [${questId}] = {${items}},`);
  }
  lines.push("}", "WayfarerGuides = {");
  for (const guide of guides) {
    const done = new Set(progress?.[guide.id]?.completed ?? []);
    lines.push(`  [${luaString(guide.name)}] = {`);
    lines.push(`    name = ${luaString(guide.name)},`);
    lines.push(`    id = ${luaString(guide.id)},`);
    lines.push(`    character = { name = ${luaString(guide.character.name)}, realm = ${luaString(guide.character.realm ?? "")} },`);
    lines.push(`    startLevel = ${luaNumber(guide.summary.startLevel)},`);
    lines.push(`    targetLevel = ${luaNumber(guide.summary.targetLevel)},`);
    lines.push(`    quests = ${luaNumber(guide.summary.questCount)},`);
    lines.push(`    minutes = ${luaNumber(guide.summary.estimatedMinutes)},`);
    lines.push("    steps = {");
    for (const step of guide.steps) {
      const refs = objectiveRefs(step);
      const objectives = refs.length ? `objectives={${refs.map(ref =>
        `{quest=${ref.questId},index=${ref.index}${ref.name ? ",name=" + luaString(ref.name) : ""}}`).join(",")}}, ` : "";
      const rewards = step.questRewards?.length
        ? `rewards={${step.questRewards.map((reward) => `{id=${luaNumber(reward.id)},name=${luaString(reward.name)},xp=${luaNumber(reward.xp)},money=${luaNumber(reward.money)}}`).join(",")}}, `
        : "";
      lines.push(
        `      { id=${luaString(step.id)}, kind=${luaString(step.kind)}, zone=${luaNumber(step.zone)}, zoneName=${luaString(step.zoneName)}, x=${mapCoordinate(step.x) ?? "nil"}, y=${mapCoordinate(step.y) ?? "nil"}, quest=${luaNumber(step.questId)}, questName=${luaString(step.questName ?? "")}, npc=${luaNumber(step.npcId)}, npcName=${luaString(step.npcName ?? "")}, item=${luaNumber(step.sourceItem ?? 0)}, title=${luaString(step.title)}, detail=${luaString(step.detail ?? "")}, flightTo=${luaNumber(step.flightTo ?? 0)}, ${objectives}${rewards}xp=${luaNumber(step.xp)}, optional=${step.optional ? "true" : "false"}, done=${done.has(step.id) ? "true" : "false"} },`,
      );
    }
    lines.push("    },");
    lines.push("  },");
  }
  lines.push("}");
  return lines.join("\n") + "\n";
}

export const DATA_ADDON_TOC = `## Interface: 11508, 11509, 16001, 20505, 20506
## Title: Wayfarer Data
## Notes: Guide data written by the Wayfarer app.
## Author: Wayfarer
## Category: Quests
## Version: ${appVersion}
## X-Category: Quests
## LoadOnDemand: 0

Guides.lua
`;

export const GUIDE_ADDON_VERSION = "0.0.1";

export const GUIDE_ADDON_TOC = `## Interface: 11508, 11509, 16001, 20505, 20506
## Title: Wayfarer Guide
## Notes: A clear, visual leveling route made in Wayfarer.
## Author: Wayfarer
## Category: Quests
## Version: ${GUIDE_ADDON_VERSION}
## SavedVariables: WayfarerDB, WayfarerProfile, WayfarerProfileJSON
## OptionalDeps: Wayfarer_Data, TomTom
## X-Category: Quests
## IconTexture: Interface\\Icons\\INV_Misc_Map_01

Libs\\LibStub\\LibStub.lua
Libs\\LibDeflate\\LibDeflate.lua
Core.lua
UI.lua
Compass.lua
Profile.lua
Gear.lua
Automation.lua
Commands.lua
`;

/** TOC files are safer with the Windows line endings the game writes itself. */
export function crlf(text: string): string {
  return text.replace(/\r?\n/g, "\r\n");
}

/** Parse the SavedVariables JSON string the addon writes, or a pasted profile JSON. */
export function parseProfile(text: string, dataset: Dataset): CharacterProfile {
  let value = text.trim();
  const match = value.match(/WayfarerProfileJSON\s*=\s*"([\s\S]*?)"\s*$/m);
  if (match) value = unescapeLua(match[1]);
  if (value.startsWith("WAYPROFILE:")) value = value.slice("WAYPROFILE:".length);
  const parsed = JSON.parse(value) as Partial<CharacterProfile> & { zoneName?: string; questsDone?: (number | string)[]; questLog?: { title: string; questId?: number; objectives?: { text: string; done: boolean }[] }[] };
  const titles = new Map<string, number>();
  for (const quest of dataset.quests) titles.set(quest.name.toLowerCase(), quest.id);
  const questsDone = (parsed.questsDone ?? [])
    .map((q) => (typeof q === "number" ? q : titles.get(String(q).toLowerCase()) ?? 0))
    .filter((id) => id > 0);
  const questLog = (parsed.questLog ?? []).map((q) => ({
    title: String(q.title ?? "Unknown quest"),
    questId: q.questId ?? titles.get(String(q.title ?? "").toLowerCase()),
    objectives: q.objectives,
  }));
  const zone = parsed.zone ?? dataset.zones.find((z) => z.name.toLowerCase() === String(parsed.zoneName ?? "").toLowerCase())?.id;
  return sanitizeProfile({ ...parsed, zone, zoneName: parsed.zoneName, questsDone, questLog, source: "addon", updatedAt: parsed.updatedAt ?? new Date().toISOString() }, dataset);
}

function unescapeLua(text: string): string {
  return text
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}

/** A guide file is a JSON document; this keeps import validation in one place. */
export function guideToFile(guide: Guide): string {
  return JSON.stringify(guide, null, 2);
}

export function guideFromFile(text: string): Guide {
  const value = JSON.parse(text) as Guide & { format?: string };
  if (value?.format !== "wayfarer" || !Array.isArray(value.steps)) {
    throw new Error("This is not a Wayfarer guide file.");
  }
  // An imported file is a new library entry. A fresh id also gives it fresh
  // progress in the addon, so it starts at step 1 instead of inheriting the
  // current step of a guide with the same id.
  return { ...value, id: makeId(), createdAt: new Date().toISOString(), format: "wayfarer" };
}
