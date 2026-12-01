import type { AppSettings, CharacterProfile, Guide, GuideProgress } from "./types";

const PREFIX = "wayfarer.v1";

const KEYS = {
  settings: `${PREFIX}.settings`,
  guides: `${PREFIX}.guides`,
  active: `${PREFIX}.active`,
  progress: `${PREFIX}.progress`,
  profile: `${PREFIX}.profile`,
  onboarding: `${PREFIX}.onboarding`,
} as const;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error(`Could not save ${key}`, error);
  }
}

export function loadSettings(fallback: AppSettings): AppSettings {
  return { ...fallback, ...read<Partial<AppSettings>>(KEYS.settings, {}) };
}

export function saveSettings(settings: AppSettings): void {
  write(KEYS.settings, settings);
}

export function loadGuides(): Guide[] {
  const guides = read<Guide[]>(KEYS.guides, []);
  if (!Array.isArray(guides)) return [];
  return guides
    .filter((guide) => Boolean(guide) && guide.format === "wayfarer" && Array.isArray(guide.steps))
    .map((guide) => ({ ...guide, format: "wayfarer" as const }));
}

export function saveGuides(guides: Guide[]): void {
  write(KEYS.guides, guides);
}

export function loadActiveGuideId(): string | null {
  return read<string | null>(KEYS.active, null);
}

export function saveActiveGuideId(id: string | null): void {
  write(KEYS.active, id);
}

export function loadProgressMap(): Record<string, GuideProgress> {
  return read<Record<string, GuideProgress>>(KEYS.progress, {});
}

export function saveProgressMap(progress: Record<string, GuideProgress>): void {
  write(KEYS.progress, progress);
}

export function loadProfile(): CharacterProfile | null {
  return read<CharacterProfile | null>(KEYS.profile, null);
}

export function saveProfile(profile: CharacterProfile | null): void {
  write(KEYS.profile, profile);
}

export function hasSeenOnboarding(): boolean {
  return read<boolean>(KEYS.onboarding, false);
}

export function markOnboardingSeen(): void {
  write(KEYS.onboarding, true);
}

export function storageKeys() {
  return KEYS;
}

export interface Backup {
  format: "wayfarer.backup";
  version: 1;
  exportedAt: string;
  settings: AppSettings;
  guides: Guide[];
  active: string | null;
  progress: Record<string, GuideProgress>;
  profile: CharacterProfile | null;
}

export function exportBackup(settings: AppSettings, guides: Guide[], active: string | null, progress: Record<string, GuideProgress>, profile: CharacterProfile | null): string {
  const backup: Backup = {
    format: "wayfarer.backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    guides,
    active,
    progress,
    profile,
  };
  return JSON.stringify(backup, null, 2);
}

export function importBackup(text: string): Backup {
  const value = JSON.parse(text) as Backup & { format?: string };
  if (value?.format !== "wayfarer.backup" || !Array.isArray(value.guides)) {
    throw new Error("This is not a Wayfarer backup file.");
  }
  return {
    ...value,
    format: "wayfarer.backup",
    guides: value.guides.map((guide) => ({ ...guide, format: "wayfarer" as const })),
  };
}

export function resetAll(): void {
  try {
    for (const key of Object.values(KEYS)) localStorage.removeItem(key);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}
