import type { ClassTravelSnapshot } from "./types";

export const CLASS_TRAVEL_BUILD = 71139;

/** Forever spell data for this build. GCD runs concurrently with the cast. */
export const CLASS_TRAVEL_SPELLS = {
  783: { classId: 11, minLevel: 30, name: "Travel Form", speedBonus: 40, castMs: 0, gcdMs: 1500 },
  2645: { classId: 7, minLevel: 20, name: "Ghost Wolf", speedBonus: 40, castMs: 3000, gcdMs: 1500 },
  5118: { classId: 3, minLevel: 20, name: "Aspect of the Cheetah", speedBonus: 30, castMs: 0, gcdMs: 1500 },
} as const;

export function sanitizeClassTravel(value: unknown, classId: number, level: number): ClassTravelSnapshot | undefined {
  if (!value || typeof value !== "object") return;
  const row = value as Partial<ClassTravelSnapshot>;
  const { build, spellId, active, canActivate, mana, manaCost, castMs } = row;
  if (build !== CLASS_TRAVEL_BUILD || (spellId !== 783 && spellId !== 2645 && spellId !== 5118)) return;
  const mode = CLASS_TRAVEL_SPELLS[spellId];
  if (mode.classId !== classId || level !== row.level || level < mode.minLevel ||
      typeof active !== "boolean" || typeof canActivate !== "boolean" || active === canActivate ||
      typeof mana !== "number" || !Number.isSafeInteger(mana) || mana < 0 ||
      typeof manaCost !== "number" || !Number.isSafeInteger(manaCost) || manaCost <= 0 || (canActivate && mana < manaCost) ||
      typeof castMs !== "number" || !Number.isSafeInteger(castMs) || castMs < 0 || castMs > mode.castMs) return;
  return { build, spellId, level, active, canActivate, mana, manaCost, castMs };
}
