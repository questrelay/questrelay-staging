import type { ProfessionInfo, ProfessionState } from "./types";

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
