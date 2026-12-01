import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Quest } from "./types";

it("retains every Duskwood mission for quest history and marks its Forever availability", () => {
  const file = new URL("../../public/data/forever/quests.json", import.meta.url);
  const quests: Quest[] = JSON.parse(readFileSync(file, "utf8"));
  const missions = quests.filter(q => q.name.startsWith("Duskwood Mission "));
  expect(missions.map(q => q.id)).toEqual(Array.from({ length: 18 }, (_, i) => 81730 + i));
  for (const mission of missions) {
    expect(mission.routeRestriction, mission.name).toMatch(/unavailable in Forever/);
    expect(mission.objectives.length, mission.name).toBeGreaterThan(0);
    expect(mission.unresolvedRequirements, mission.name).toBeUndefined();
  }
});
