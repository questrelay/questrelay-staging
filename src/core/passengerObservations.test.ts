import { expect, it } from "vitest";
import { verifiedPassengerSnapshot, passengerPhaseMap } from "./passengerObservations";
import type { CharacterProfile } from "./types";

it("accepts only a recent personal observation from the exported character and realm", () => {
  const captured = 1_795_000_000;
  const profile = { source: "addon", realm: "Forever", playerGuid: "Player-1-AB",
    updatedAt: new Date(captured * 1000).toISOString(),
    passengerSnapshot: { realm: "Forever", playerGuid: "Player-1-AB", build: 71309,
      since: captured - 60, routes: [[12, 14.5, captured - 5]] } } as Partial<CharacterProfile>;
  const snapshot = verifiedPassengerSnapshot(profile);
  expect(passengerPhaseMap(snapshot)?.get(12)?.cycleStartSeconds).toBe(14.5);
  for (const invalid of [{ realm: "Other" }, { playerGuid: "Player-1-BC" }, { source: "manual" as const },
    { updatedAt: new Date((captured + 901) * 1000).toISOString() }]) {
    expect(verifiedPassengerSnapshot({ ...profile, ...invalid })).toBeUndefined();
  }
  expect(verifiedPassengerSnapshot({ ...profile, passengerSnapshot: { ...profile.passengerSnapshot!, since: captured } })).toBeUndefined();
});
