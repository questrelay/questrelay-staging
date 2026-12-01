/** Median outdoor reference timers for measured rare elite, world boss and rare spawns, in seconds. */
export const medianRareRespawn: Readonly<Partial<Record<number, number>>> = { 2: 47_700, 3: 259_200, 4: 23_400 };

/** Idle time after clearing the initial live spawns. Fractional kills express mean loot yield. */
export function respawnIdleMinutes(kills: number, slots: number, respawnSeconds: number, secondsPerPull: number): number {
  if (kills <= slots || slots < 1) return 0;
  const idleSeconds = Math.max(0, respawnSeconds - (slots - 1) * secondsPerPull);
  const fullKills = Math.floor(kills);
  const waits = Math.floor((fullKills - 1) / slots) + (fullKills % slots === 0 ? kills - fullKills : 0);
  return waits * idleSeconds / 60;
}
