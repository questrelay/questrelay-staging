import type { PlanPreferences, ProfessionInfo, ProfessionState } from "./types";

export const PRIMARY_PROFESSION_LIMIT = 2;
// Forever skill lines, including Jewelcrafting (755) and Inscription (773),
// which occupy slots even though their training routes are not yet verified.
const primaryIds = new Set([164, 165, 171, 182, 186, 197, 202, 333, 393, 755, 773]);

export function isPrimaryProfession(id: number): boolean {
  return primaryIds.has(id);
}

export function learnedPrimaryProfessionIds(professions: Iterable<ProfessionState>): Set<number> {
  return new Set(Array.from(professions).filter(p => p.skill > 0 && isPrimaryProfession(p.id)).map(p => p.id));
}

/** Older guides could select any number of professions for quests. Reserve learned
 * skills first, then explicit training targets, then quest choices in saved order. */
export function plannedPrimaryProfessionIds(professions: Iterable<ProfessionState>,
  choices: Pick<PlanPreferences, "professions" | "professionTargets">): Set<number> {
  const slots = new Set<number>();
  const targets = (choices.professionTargets ?? []).map(goal => goal.id);
  for (const id of [...learnedPrimaryProfessionIds(professions), ...targets, ...choices.professions]) {
    if (isPrimaryProfession(id)) slots.add(id);
    if (slots.size === PRIMARY_PROFESSION_LIMIT) break;
  }
  return slots;
}

export function limitProfessionPreferences(professions: readonly ProfessionState[], choices: PlanPreferences): PlanPreferences {
  if (!choices.professions.length && !choices.professionTargets?.length) return choices;
  const slots = plannedPrimaryProfessionIds(professions, choices);
  const allowed = (id: number) => !isPrimaryProfession(id) || slots.has(id);
  const quests = choices.professions.filter(allowed);
  const targets = choices.professionTargets?.filter(goal => allowed(goal.id));
  if (quests.length === choices.professions.length && targets?.length === choices.professionTargets?.length) return choices;
  return { ...choices, professions: quests, ...(targets && { professionTargets: targets }) };
}

/** Older addon exports used zero for skill-line IDs. Repair recognized names on import or regeneration. */
export function normalizeProfessions(rows: readonly ProfessionState[] = [], definitions: readonly ProfessionInfo[] = []): ProfessionState[] {
  const ids = new Map(definitions.map(p => [p.name.toLowerCase(), p.id]));
  for (const p of rows) {
    if (p && Number.isSafeInteger(p.id) && p.id > 0 && p.name) ids.set(String(p.name).trim().toLowerCase(), p.id);
  }
  const result = new Map<number | string, ProfessionState>();
  for (const p of rows) {
    if (!p) continue;
    const name = String(p.name ?? "").trim();
    const id = Number(p.id) > 0 && Number.isSafeInteger(Number(p.id)) ? Number(p.id) : ids.get(name.toLowerCase()) ?? 0;
    if (!name && !id) continue;
    const key = id || name.toLowerCase();
    const known = result.get(key);
    const skill = Number(p.skill);
    const max = Number(p.max);
    const bonus = typeof p.bonus === "number" && Number.isSafeInteger(p.bonus) ? p.bonus : undefined;
    result.set(key, {
      id, name: known?.name || name,
      skill: Math.max(known?.skill ?? 0, Number.isSafeInteger(skill) ? skill : 0),
      max: Math.max(known?.max ?? 0, Number.isSafeInteger(max) ? max : 0),
      ...((known?.bonus ?? bonus) != null ? { bonus: known?.bonus ?? bonus } : {}),
    });
  }
  return [...result.values()];
}

export function canGather(professions: readonly ProfessionState[] | undefined, id: number, rank: number): boolean {
  return professions?.some(p => p.id === id && p.skill > 0 && p.skill + (p.bonus ?? 0) >= rank) ?? false;
}
