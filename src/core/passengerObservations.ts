import type { CharacterProfile, PassengerSnapshot } from "./types";

const lifetime = 15 * 60;

export function verifiedPassengerSnapshot(profile: Partial<CharacterProfile>): PassengerSnapshot | undefined {
  const raw = profile.passengerSnapshot;
  const capture = Date.parse(profile.updatedAt ?? "") / 1000;
  if (profile.source !== "addon" || !raw || !Number.isFinite(capture) || !raw.realm || raw.realm !== profile.realm ||
      !/^Player-\d+-[a-f\d]+$/i.test(raw.playerGuid) || raw.playerGuid !== profile.playerGuid ||
      !Number.isSafeInteger(raw.build) || raw.build <= 0 || !Number.isSafeInteger(raw.since) ||
      raw.since <= 0 || raw.since > capture || !Array.isArray(raw.routes) || raw.routes.length > 32) return;
  const routes = raw.routes.filter(row => Array.isArray(row) && row.length === 3 &&
    Number.isSafeInteger(row[0]) && row[0] > 0 && Number.isFinite(row[1]) && row[1] >= 0 &&
    Number.isFinite(row[2]) && row[2] > raw.since && row[2] <= capture + 1 && capture - row[2] < lifetime);
  if (!routes.length || new Set(routes.map(row => row[0])).size !== routes.length) return;
  return { realm: raw.realm, playerGuid: raw.playerGuid, build: raw.build, since: raw.since, routes };
}

export function passengerPhaseMap(snapshot?: PassengerSnapshot) {
  if (!snapshot) return;
  return new Map(snapshot.routes.map(([service, phase, observedAt]) => [service, {
    cycleStartSeconds: phase, validFromSeconds: observedAt, validUntilSeconds: observedAt + lifetime,
  }]));
}
