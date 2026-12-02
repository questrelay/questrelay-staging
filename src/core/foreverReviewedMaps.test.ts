import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import type { Dungeon, Quest } from "./types";
import { loadDataset } from "./data";
import { defaultPreferences } from "./guide";
import { planRoute } from "./planner";
import { encodeGuide, decodeGuide } from "./addon";
import { fetchForeverFixture } from "../../tests/foreverFixture";

const root = new URL("../../public/data/forever/", import.meta.url);
const quests: Quest[] = JSON.parse(readFileSync(new URL("quests.json", root), "utf8"));
const byId = new Map(quests.map(q => [q.id, q]));
const dungeons: Dungeon[] = JSON.parse(readFileSync(new URL("dungeons.json", root), "utf8"));

it("uses the recorded giver, the appropriate floor and the Forever map for reviewed quests", () => {
  expect(byId.get(94532)?.start).toMatchObject({ name: "Neza Bloodsnout", zone: 16591 });
  expect(byId.get(94532)?.end).toMatchObject({ name: "Neza Bloodsnout", zone: 16591 });
  const stash = byId.get(96785)!.objectives[0];
  expect(stash.instruction).toMatch(/upstairs/i);
  expect(stash.locations).toContainEqual(expect.objectContaining({ sourceId: 656405, zone: 45, x: 29.4, y: 65 }));
  expect(byId.get(98293)?.objectives[0].locations.map(p => p.sourceId)).toEqual(expect.arrayContaining([672334, 672336, 672337]));
  expect(byId.get(94614)?.objectives[0].locations[0]).toMatchObject({ zone: 16591 });
});

it("describes the Blackrock Mountain approach and assigns the imp ritual to Scholomance", () => {
  const bodley = byId.get(8960)!.end!;
  expect(bodley).toMatchObject({ id: 16033, area: 25, locations: [expect.objectContaining({ source: "approach" })] });
  expect(byId.get(8994)?.start).toMatchObject({ id: 16033, area: 25 });
  expect(byId.get(7629)?.objectives[0]).toMatchObject({ type: "use", instruction: expect.stringMatching(/alchemy lab/i) });
  expect(dungeons.find(d => d.id === 2057)?.quests).toContain(7629);
  expect(dungeons.filter(d => d.quests.includes(7629)).map(d => d.name)).not.toContain("Dire Maul");
});

it("exports the alchemy lab directions in a Warlock's Scholomance run", async () => {
  vi.stubGlobal("fetch", fetchForeverFixture);
  try {
    const data = await loadDataset();
    const q = data.questById.get(7629)!;
    const dungeon = data.dungeons.find(d => d.id === 2057)!;
    const world = { ...data, quests: [q], questById: new Map([[q.id, q]]), dungeons: [dungeon], repeatables: [], mobReputation: [] };
    const guide = await planRoute(world, {
      character: { name: "Tester", race: 1, class: 9, source: "addon", level: 60, xp: 0, zone: dungeon.entrance.zone!,
        professions: [], bagItems: { 18688: 1 }, questsDone: [...q.preAll, ...q.preAny], questLog: [{ questId: q.id, title: q.name }] },
      preferences: { ...defaultPreferences(60), dungeons: [2057], mandatoryDungeons: [2057] },
    });
    expect(decodeGuide(encodeGuide(guide)).steps.find(s => s.kind === "dungeon")?.detail).toMatch(/Imp in a Jar.*Scholomance alchemy lab/);
  } finally {
    vi.unstubAllGlobals();
  }
});
