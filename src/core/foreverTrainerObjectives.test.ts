import { beforeAll, expect, it, vi } from "vitest";
import { fetchForeverFixture } from "../../tests/foreverFixture";
import { decodeGuide, encodeGuide } from "./addon";
import { loadDataset } from "./data";
import { defaultPreferences, emptyCharacter } from "./guide";
import { planRoute } from "./planner";
import type { CharacterProfile, Dataset, Quest } from "./types";

let world: Dataset;
beforeAll(async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try { world = await loadDataset(); } finally { vi.unstubAllGlobals(); }
});

async function run(q: Quest, race: number, cls: number, level: number, profile: Partial<CharacterProfile> = {}) {
  const dataset = { ...world, quests: [q], questById: new Map([[q.id, q]]), dungeons: [], repeatables: [], mobReputation: [] };
  const character = { ...emptyCharacter(race, cls, level), zone: q.start!.zone!, x: q.start!.x!, y: q.start!.y!,
    questsDone: [...q.preAll, ...q.preAny], ...profile };
  const preferences = { ...defaultPreferences(level + 1), professions: character.professions.map(p => p.id), includeClassQuests: true };
  const guide = await planRoute(dataset, { character, preferences });
  return decodeGuide(encodeGuide(guide)).steps.filter(s => s.questId === q.id);
}

it.each([
  [5624, 1, 5, 5, /lesser heal.*rank 2.*power word: fortitude/i],
  [5648, 8, 5, 5, /lesser heal.*rank 2.*power word: fortitude/i],
  [2460, 2, 4, 20, /salute/i],
] as const)("guides quest %i at its pickup level without killing the friendly NPC", async (id, race, cls, level, direction) => {
  const q = world.questById.get(id)!;
  const steps = await run(q, race, cls, level);
  const action = steps.find(s => s.objectiveRefs?.length);
  expect(action).toBeDefined();
  expect(action!.title + " " + action!.detail).toMatch(direction);
  expect(action!.kind).not.toBe("kill");
  expect(action!.xp ?? 0).toBe(0);
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it.each([[93739, 96, "Nazgrel"], [93963, 95, "Randal Emerson"]] as const)(
  "takes instructions first and speaks to all four contacts for the Skyborne tour %i", async (id, race, first) => {
    const steps = await run(world.questById.get(id)!, race, 1, 13);
    const visits = steps.filter(s => s.objectiveRefs?.length);
    expect(visits.map(s => s.kind)).toEqual(["talk", "talk", "talk", "talk"]);
    expect(visits[0].title).toContain(first);
    expect(visits.every(s => !s.xp)).toBe(true);
    expect(steps.at(-1)?.kind).toBe("turnin");
  });

it("takes the Camping 101 trainer lesson at profession skill 20 and skips a recipe already learned from a trainer", async () => {
  const q = world.questById.get(96044)!;
  const skill = (rank: number) => [{ id: 164, name: "Blacksmithing", skill: rank, max: 75 }];
  expect(await run(q, 3, 1, 6, { professions: skill(19) })).toHaveLength(0);
  const steps = await run(q, 3, 1, 6, { professions: skill(20) });
  expect(steps.find(s => s.kind === "talk")?.title).toContain("Tognus Flintfire");
  expect(steps.at(-1)?.kind).toBe("turnin");
  expect(await run(q, 3, 1, 6, { professions: skill(20), knownSpells: [1230171] })).toHaveLength(0);
});

it("keeps the Cooking introduction available to a beginner and locates the campfire belonging to each quest giver", async () => {
  const cooking = await run(world.questById.get(96661)!, 6, 1, 6);
  expect(cooking.find(s => s.kind === "talk")?.title).toContain("Pyall Silentstride");
  for (const q of world.quests.filter(q => q.name.startsWith("Camping 101: "))) {
    expect(q.objectives[0].type, q.name + " " + q.id).toBe("talk");
    if (q.requiredSkill) expect(q.objectives[0].requiredSkillValue).toBe(20);
  }
  for (const q of world.quests.filter(q => q.name === "The Great Outdoors")) {
    expect(q.objectives[0].locations.map(p => p.zone)).toEqual([q.start!.zone]);
    expect(q.objectives[0].actionTitle).toMatch(/sit.*campfire/i);
  }
});

it("keeps Alther's Mill egg and tarantula work tied to the client's counts and order", async () => {
  const q = world.questById.get(98386)!;
  expect(q.objectives.map(o => [o.i, o.target, o.amount])).toEqual([[1, 505, 12], [2, 673101, 6]]);
  const steps = await run(q, 1, 1, 21, { questLog: [{ questId: q.id, title: q.name, objectives: [
    { text: "Greater Tarantula: 12/12", done: true }, { text: "Tarantula Egg destroyed: 2/6", done: false },
  ] }] });
  const work = steps.filter(s => s.objectiveRefs?.length);
  expect(work).toHaveLength(1);
  expect(work[0].title).toMatch(/egg.*4/i);
  expect(work[0].xp ?? 0).toBe(0);
});

it.each([[1783, 3, "Narm Faulk"], [1786, 1, "Henze Faulk"], [94438, 5, "Deathguard Falgan"]] as const)(
  "uses the Symbol of Life to resurrect %s without forecasting kill XP", async (id, race, target) => {
    const q = world.questById.get(id)!;
    const steps = await run(q, race, 2, 12, { bagItems: { 6866: 1 } });
    const action = steps.find(s => s.kind === "use" && s.title.includes(target));
    expect(action?.detail).toMatch(/Symbol of Life/);
    expect(action?.xp ?? 0).toBe(0);
    expect(steps.at(-1)?.kind).toBe("turnin");
    const missing = await run(q, race, 2, 12, { bagItems: {} });
    if (id === 94438) expect(missing.find(s => s.kind === "collect")?.title).toMatch(/Danitha Morr/);
    else expect(missing.some(s => s.kind === "turnin")).toBe(false);
  });

it("uses the documented healing actions in Tirisfal and the Nightfang Den", async () => {
  const deathguards = await run(world.questById.get(90902)!, 5, 2, 2);
  expect(deathguards.find(s => s.kind === "use")?.title).toMatch(/Holy Light/);
  const wounded = world.questById.get(94489)!;
  expect(wounded.objectives.map(o => [o.i, o.type, o.amount])).toEqual([[1, "use", 7], [2, "use", 1]]);
  expect(new Set(wounded.objectives[0].locations.map(p => p.sourceId)).size).toBe(7);
});

it.each([[93546, 259229], [96060, 271992]])("has Vindael supply the tool required for quest %i", async (id, item) => {
  const q = world.questById.get(id)!;
  expect(q.start).toMatchObject({ id: 254717, zone: 16651 });
  expect(q.end?.id).toBe(254717);
  expect(q.itemOnAccept).toBe(item);
  expect(q.objectives[0].requiredTool).toBe(item);
  expect((await run(q, 1, 1, 45, { bagItems: {}, questLog: [{ questId: id, title: q.name }] }))
    .some(s => s.kind === "turnin")).toBe(false);
});

it("takes a non-miner carrying Vindael's pickaxe to a nearby named Spectral Iron Deposit", async () => {
  const quest = world.questById.get(93546)!;
  const pins = quest.objectives[0].locations;
  expect(new Set(pins.map(p => p.sourceId))).toEqual(new Set([613761, 613764]));
  for (const pin of pins) {
    const deposit = world.objects[String(pin.sourceId)];
    expect(deposit?.name).toBe("Spectral Iron Deposit");
    expect(deposit.locations).toContainEqual(expect.objectContaining({ zone: 16651, x: pin.x, y: pin.y }));
  }
  const steps = await run(quest, 1, 1, 45, { professions: [], x: 42.8, y: 87.8,
    bagItems: { 259229: 1 }, questLog: [{ questId: quest.id, title: quest.name }] });
  expect(steps.find(s => s.objectiveRefs?.length)).toMatchObject({ zone: 16651, x: 42.8, y: 87.8,
    detail: expect.stringMatching(/keep Vindael's Spectral Pickaxe in your bags/i) });
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("gets the right keys and remains before unlocking or burying them", async () => {
  for (const [id, race, level, needs] of [[498, 2, 24, [3467, 3499]], [6395, 5, 6, [16333]]] as const) {
    const q = world.questById.get(id)!;
    const steps = await run(q, race, 1, level, { bagItems: {} });
    expect(steps.filter(s => s.shoppingItem).map(s => s.shoppingItem!.id)).toEqual(needs);
    expect(steps.at(-1)?.kind).toBe("turnin");
  }
});

it("scares all three friends with Umi's Mechanical Yeti and requires returning it", async () => {
  const q = world.questById.get(5163)!;
  const steps = await run(q, 1, 1, 56, { bagItems: {} });
  const actions = steps.filter(s => s.objectiveRefs?.length);
  expect(actions.map(s => [s.kind, s.xp ?? 0])).toEqual([["use", 0], ["use", 0], ["use", 0]]);
  expect(actions.every(s => s.title.startsWith("Scare "))).toBe(true);
  expect(steps.at(-1)?.kind).toBe("turnin");
  expect(q.requiredParcel).toBe(12928);
  expect((await run(q, 1, 1, 56, { questLog: [{ questId: q.id, title: q.name }], bagItems: {} }))
    .some(s => s.kind === "turnin")).toBe(false);
});

it("plants an already assembled Witherbark pike without collecting the twenty skulls again", async () => {
  const q = world.questById.get(2932)!;
  const steps = await run(q, 2, 1, 43, { bagItems: { 9319: 1 }, questLog: [{ questId: q.id, title: q.name }] });
  expect(steps.some(s => s.shoppingItem)).toBe(false);
  expect(steps.find(s => s.objectiveRefs?.length)?.title).toBe("Plant Nimboya's Laden Pike");
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("returns each remaining kodo to Smeed and inspects it with the supplied Kombobulator still on hand", async () => {
  const q = world.questById.get(5561)!;
  const log = [{ questId: q.id, title: q.name, objectives: [{ text: "Kodos Tamed: 2/5", done: false }] }];
  const steps = await run(q, 1, 1, 34, { questLog: log, bagItems: { 13892: 1 } });
  const action = steps.find(s => s.objectiveRefs?.length);
  expect(action?.title).toMatch(/kodo.*3/i);
  expect(action?.detail).toMatch(/Smeed.*inspect/i);
  expect(action?.xp ?? 0).toBe(0);
  expect(steps.at(-1)?.kind).toBe("turnin");
  expect(await run(q, 1, 1, 34, { questLog: log, bagItems: {} })).toHaveLength(0);
});

it("sends a character to spar with the Novice Warriors until the log grants credit", async () => {
  const q = world.questById.get(99108)!;
  const action = (await run(q, 6, 7, 6)).find(s => s.objectiveRefs?.length);
  expect(action?.title).toMatch(/spar.*Novice Warriors/i);
  expect(action?.detail).toMatch(/three.*quest log/i);
  expect(action?.xp ?? 0).toBe(0);
});

it("exports a cast or interaction from a legacy credit row without promising kill XP", async () => {
  const original = world.questById.get(98386)!;
  for (const type of ["spell", "killcredit"]) {
    const q = { ...original, objectives: [{ ...original.objectives[0], type, target: 100, name: "Quest action" }] };
    const steps = await run(q, 1, 1, 21);
    const action = steps.find(s => s.objectiveRefs?.length);
    expect(action).toBeDefined();
    expect(action!.kind).not.toBe("kill");
    expect(action!.xp ?? 0).toBe(0);
  }
});

it("keeps the player with Faerleia for all four waves of Pyrewood Ambush", async () => {
  const q = world.questById.get(452)!;
  const steps = await run(q, 5, 1, 18);
  const action = steps.find(s => s.objectiveRefs?.length);
  expect(action?.detail).toMatch(/four waves.*Morrison/i);
  expect(action?.title).not.toMatch(/kill Councilman Smithers/i);
  expect(action?.minCombatLevel).toBe(18);
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("uses the supplied rod and returns it for all 18 hunter taming assignments", async () => {
  const ids = [6061, 6062, 6063, 6064, 6082, 6083, 6084, 6085, 6087, 6088, 6101, 6102,
    94013, 94792, 94863, 94864, 94978, 94979];
  for (const id of ids) {
    const quest = world.questById.get(id)!;
    expect(quest.itemOnAccept, String(id)).toBeGreaterThan(0);
    expect(quest.requiredParcel).toBe(quest.itemOnAccept);
    expect(quest.objectives[0]).toMatchObject({ type: "use", requiredTool: quest.itemOnAccept });
  }
  for (const [id, race] of [[6061, 6], [6064, 3], [94013, 96], [94792, 95]]) {
    const quest = world.questById.get(id)!;
    const steps = await run(quest, race, 3, 10, { bagItems: {} });
    const action = steps.find(s => s.kind === "use");
    expect(action?.title, String(id)).toMatch(/^Tame /);
    expect(action?.xp ?? 0).toBe(0);
    expect(steps.at(-1)?.kind).toBe("turnin");
    expect((await run(quest, race, 3, 10, { bagItems: {}, questLog: [{ questId: id, title: quest.name }] }))
      .some(s => s.kind === "turnin")).toBe(false);
  }
});

it.each([[6124, 4], [6129, 6]])("gives the druid ten cures for quest %i", async (id, race) => {
  const quest = world.questById.get(id)!;
  const work = (await run(quest, race, 11, 14, { bagItems: {} })).find(s => s.kind === "use");
  expect(work?.title).toMatch(/cure.*10/i);
  expect(work?.detail).toMatch(/salve/i);
  expect(work?.xp ?? 0).toBe(0);
});

it("summons each warlock's demon before asking the player to subdue it", async () => {
  for (const id of [1471, 1474, 1504, 1513, 1689, 1739, 1795, 65597, 65603, 65604]) {
    const quest = world.questById.get(id)!;
    expect(quest.objectives[0].eventCombatLevel, String(id)).toBeGreaterThan(0);
    expect(quest.objectives[0].actionTitle).toMatch(/summon and subdue/i);
    expect(quest.objectives[0].requiredTool).toBe(quest.requiredParcel);
    expect(quest.objectives[0].locations.map(p => p.zone)).toContain(quest.start!.zone);
  }
  for (const [id, race] of [[1471, 5], [1689, 1], [65597, 5]]) {
    const quest = world.questById.get(id)!;
    const steps = await run(quest, race, 9, quest.level, { bagItems: {} });
    expect(steps.find(s => s.kind === "use")?.detail).toMatch(/summoning circle/i);
    expect(steps.at(-1)?.kind).toBe("turnin");
  }
});

it.each([[1517, 2, 14], [1520, 6, 215]])("drinks Earth Sapta at quest %i's own rock", async (id, race, zone) => {
  const quest = world.questById.get(id)!;
  const steps = await run(quest, race, 7, 4, { bagItems: {} });
  expect(steps.find(s => /drink the earth sapta/i.test(s.title))).toMatchObject({ zone });
  expect(steps.at(-1)).toMatchObject({ kind: "turnin", zone });
});

it("collects Cozzle's key before opening the blueprints footlocker", async () => {
  const q = world.questById.get(1182)!;
  const fresh = await run(q, 2, 1, 43, { bagItems: {} });
  expect(fresh.find(s => s.shoppingItem)?.shoppingItem?.id).toBe(5851);
  expect(fresh.at(-1)?.kind).toBe("turnin");
  const held = await run(q, 2, 1, 43, { bagItems: { 5851: 1 } });
  expect(held.some(s => s.shoppingItem?.id === 5851)).toBe(false);
  expect(held.at(-1)?.kind).toBe("turnin");
});

it("collects only the missing Samophlange Manual pages before assembling the manual", async () => {
  const q = world.questById.get(3924)!;
  const steps = await run(q, 2, 1, 19, { bagItems: { 11147: 1, 11148: 4 } });
  expect(steps.filter(s => s.shoppingItem).map(s => s.shoppingItem)).toEqual([{ id: 11148, bagTarget: 5 }]);
  expect(steps.some(s => s.title.includes("Assemble the Samophlange Manual"))).toBe(true);
  expect(steps.at(-1)?.kind).toBe("turnin");
});

it("requires actual credit for mixed exterior and interior Maraudon khan gems", async () => {
  const q = world.questById.get(7067)!;
  expect(q.objectives[0].manualAction).toMatch(/five Khan/i);
  expect((await run(q, 1, 1, 50, { bagItems: {} })).some(s => s.kind === "turnin")).toBe(false);
  expect((await run(q, 1, 1, 50, { bagItems: { 17758: 1 } })).at(-1)?.kind).toBe("turnin");
});

it("gets the Den's reusable lantern key once, even when the first cache is already open", async () => {
  const q = world.questById.get(1089)!;
  const held = { questLog: [{ questId: q.id, title: q.name }], bagItems: { 5689: 1 } };
  const steps = await run(q, 2, 1, 27, held);
  expect(steps.filter(s => s.shoppingItem?.id === 5687)).toHaveLength(1);
  expect(steps.at(-1)?.kind).toBe("turnin");
});
