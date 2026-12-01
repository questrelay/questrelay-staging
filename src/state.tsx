import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { addonStatus as fetchAddonStatus, installAddon as writeAddon, isDesktop, readProfile, saveTextFile, pickTextFile } from "./core/desktop";
import { loadDataset } from "./core/data";
import { applyProfile, createProgress, defaultSettings, progressFraction } from "./core/guide";
import { questItemRequirements } from "./core/questItems";
import { GUIDE_ADDON_VERSION, parseProfile } from "./core/addon";
import { characterLocationKey, lastCharacterLocation, recordCharacterLocation, sameCharacterIdentity, type CharacterLocations } from "./core/characterLocations";

import {
  loadActiveGuideId,
  loadCharacterLocations,
  loadGuides,
  loadProfile,
  loadProgressMap,
  loadSettings,
  saveActiveGuideId,
  saveCharacterLocations,
  persistBackup,
  persistGuideLibrary,
  saveProfile,
  saveProgressMap,
  saveSettings,
  storageKeys,
  type Backup,
} from "./core/storage";
import type { AddonStatus, AppSettings, CharacterProfile, Dataset, Guide, GuideProgress } from "./core/types";

export type Route =
  | { page: "setup" }
  | { page: "dashboard" }
  | { page: "new" }
  | { page: "regenerate"; id: string }
  | { page: "guides" }
  | { page: "guide"; id: string }
  | { page: "reputation" }
  | { page: "addon" }
  | { page: "settings" };

interface Toast {
  id: number;
  message: string;
  tone: "info" | "success" | "error";
}

interface AppContextValue {
  dataset: Dataset | null;
  dataLoading: boolean;
  dataProgress: number;
  dataError: string | null;
  settings: AppSettings;
  setSettings: (next: AppSettings) => void;
  guides: Guide[];
  restoreBackup: (backup: Backup) => boolean;
  activeId: string | null;
  setActiveId: (id: string | null) => boolean;
  activeGuide: Guide | null;
  progressMap: Record<string, GuideProgress>;
  activeProgress: GuideProgress | null;
  updateProgress: (guideId: string, updater: (progress: GuideProgress) => GuideProgress) => void;
  profile: CharacterProfile | null;
  setProfile: (profile: CharacterProfile | null, options?: { apply?: boolean }) => void;
  characterLocation: (character: CharacterProfile) => string | undefined;
  savedCharacterLocations: CharacterLocations;
  addon: AddonStatus | null;
  addonBusy: boolean;
  refreshAddon: () => Promise<void>;
  syncAddon: () => Promise<void>;
  syncProfile: (options?: { silent?: boolean }) => Promise<CharacterProfile | null>;
  route: Route;
  navigate: (path: string) => void;
  /** Asked before leaving a page with unsaved work. Return false to stay. */
  setNavigationGuard: (guard: (() => Promise<boolean>) | null) => void;
  toasts: Toast[];
  notify: (message: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
  addGuide: (guide: Guide) => boolean;
  removeGuide: (id: string) => boolean;
  replaceGuide: (id: string, next: Guide, character: CharacterProfile) => Guide | null;
  exportGuideFile: (guide: Guide) => Promise<void>;
  importGuideFile: () => Promise<Guide | null>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettingsState] = useState<AppSettings>(() => loadSettings(defaultSettings()));
  const [guides, setGuidesState] = useState<Guide[]>(() => loadGuides());
  const [activeId, setActiveIdState] = useState<string | null>(() => loadActiveGuideId());
  const [progressMap, setProgressMapState] = useState<Record<string, GuideProgress>>(() => loadProgressMap());
  const currentProgress = useRef(progressMap);
  const [profile, setProfileState] = useState<CharacterProfile | null>(() => loadProfile());
  const [savedCharacterLocations, setCharacterLocationsState] = useState(loadCharacterLocations);
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataProgress, setDataProgress] = useState(0);
  const [dataError, setDataError] = useState<string | null>(null);
  const [addon, setAddon] = useState<AddonStatus | null>(null);
  const [addonBusy, setAddonBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [route, setRoute] = useState<Route>(() => parseRoute(canonicalRouteHash()));
  const navigationGuard = useRef<(() => Promise<boolean>) | null>(null);
  const pendingNavigation = useRef<Promise<boolean> | null>(null);
  const navigationAttempt = useRef(0);
  const lastHash = useRef(typeof window === "undefined" ? "" : window.location.hash);
  const historyIndex = useRef(0);
  const toastId = useRef(0);
  const lastProfile = useRef<{ dir: string; raw: string; parsed: CharacterProfile } | null>(null);
  const profileRequest = useRef(0);
  const explicitProfileRead = useRef(false);
  const lastCharacterKey = useRef<string>("");

  const setSavedCharacterLocations = useCallback((locations: CharacterLocations) => {
    saveCharacterLocations(locations);
    setCharacterLocationsState(locations);
  }, []);

  useEffect(() => {
    if (!dataset || !profile) return;
    const saved = loadCharacterLocations();
    const next = recordCharacterLocation(saved, profile, dataset);
    if (saved !== next) setSavedCharacterLocations(next);
  }, [dataset, profile, setSavedCharacterLocations]);

  useEffect(() => {
    const refreshLocations = (event: StorageEvent) => {
      if (event.key === null || event.key === storageKeys().characterLocations) {
        setCharacterLocationsState(loadCharacterLocations());
      }
    };
    window.addEventListener("storage", refreshLocations);
    return () => window.removeEventListener("storage", refreshLocations);
  }, []);

  // Older guides can supply a location even if the character hasn't synced since the upgrade.
  const knownLocations = useMemo(() => dataset
    ? guides.reduce((known, guide) => recordCharacterLocation(known, guide.character, dataset), savedCharacterLocations)
    : savedCharacterLocations, [dataset, guides, savedCharacterLocations]);
  const characterLocation = (character: CharacterProfile) =>
    dataset ? lastCharacterLocation(knownLocations, character, dataset) : undefined;

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((message: string, tone: Toast["tone"] = "info") => {
    const id = ++toastId.current;
    setToasts((list) => [...list, { id, message, tone }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 4200);
  }, []);

  const setNavigationGuard = useCallback((guard: (() => Promise<boolean>) | null) => {
    navigationGuard.current = guard;
    pendingNavigation.current = null;
  }, []);

  const changeRoute = useCallback(async (target: string, fromHistory: boolean) => {
    const attempt = ++navigationAttempt.current;
    const guard = navigationGuard.current;
    if (target !== lastHash.current && guard) {
      const decision = pendingNavigation.current ??= guard();
      const allowed = await decision;
      if (pendingNavigation.current === decision) pendingNavigation.current = null;
      if (attempt !== navigationAttempt.current) return;
      if (!allowed || guard !== navigationGuard.current) {
        if (window.location.hash !== lastHash.current) {
          const targetIndex = window.history.state?.questRelayIndex;
          if (typeof targetIndex === "number" && targetIndex !== historyIndex.current) {
            window.history.go(historyIndex.current - targetIndex);
          } else {
            window.history.replaceState({ questRelayIndex: historyIndex.current }, "", lastHash.current || "#/dashboard");
          }
        }
        return;
      }
    }

    if (fromHistory || window.location.hash === target) {
      // Back/Forward already moved the address bar. Tag new hash links so a declined Back can be undone.
      if (window.location.hash !== target || target === lastHash.current) return;
      historyIndex.current = window.history.state?.questRelayIndex ?? historyIndex.current + 1;
      window.history.replaceState({ ...window.history.state, questRelayIndex: historyIndex.current }, "", canonicalRouteHash(target) || window.location.href);
    } else {
      historyIndex.current = (window.history.state?.questRelayIndex ?? historyIndex.current) + 1;
      window.history.pushState({ questRelayIndex: historyIndex.current }, "", canonicalRouteHash(target));
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    lastHash.current = window.location.hash;
    setRoute(parseRoute(lastHash.current));
  }, []);

  useEffect(() => {
    historyIndex.current = window.history.state?.questRelayIndex ?? historyIndex.current;
    lastHash.current = canonicalRouteHash();
    window.history.replaceState({ ...window.history.state, questRelayIndex: historyIndex.current }, "", lastHash.current || window.location.href);
    const onHash = () => { void changeRoute(window.location.hash, true); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [changeRoute]);

  const navigate = useCallback((path: string) => {
    const target = path.startsWith("#") ? path : `#/${path.replace(/^\/+/, "")}`;
    void changeRoute(new URL(target, window.location.href).hash, false);
  }, [changeRoute]);

  useEffect(() => {
    let cancelled = false;
    setDataLoading(true);
    loadDataset((fraction) => {
      if (!cancelled) setDataProgress(fraction);
    })
      .then((data) => {
        if (!cancelled) {
          setDataset(data);
          if (!data.terrain) notify("Outdoor terrain could not be loaded. Walking times are estimates. Reopen Quest Relay to retry.", "info");
          setDataLoading(false);
          setDataProgress(1);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setDataError(String(error));
          setDataLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [notify]);

  const setSettings = useCallback((next: AppSettings) => {
    setSettingsState(next);
    saveSettings(next);
  }, []);

  const setActiveId = useCallback((id: string | null) => {
    try {
      saveActiveGuideId(id);
      setActiveIdState(id);
      return true;
    } catch {
      notify("Could not save the active guide. Local storage may be full or unavailable.", "error");
      return false;
    }
  }, [notify]);

  const applyLibrary = useCallback((next: Guide[], active: string | null, progress: Record<string, GuideProgress>) => {
    currentProgress.current = progress;
    setGuidesState(next);
    setActiveIdState(active);
    setProgressMapState(progress);
  }, []);

  const saveLibrary = useCallback((next: Guide[], active: string | null, progress: Record<string, GuideProgress>) => {
    try {
      persistGuideLibrary(next, active, progress);
      applyLibrary(next, active, progress);
      return true;
    } catch {
      notify("Could not save the guide library. Local storage may be full or unavailable.", "error");
      return false;
    }
  }, [applyLibrary, notify]);

  const restoreBackup = useCallback((backup: Backup) => {
    try {
      persistBackup(backup);
      applyLibrary(backup.guides, backup.active, backup.progress);
      setSettingsState(backup.settings);
      setProfileState(backup.profile);
      setCharacterLocationsState(backup.characterLocations ?? {});
      return true;
    } catch {
      notify("Could not restore the backup. Local storage may be full or unavailable.", "error");
      return false;
    }
  }, [applyLibrary, notify]);

  const updateProgress = useCallback(
    (guideId: string, updater: (progress: GuideProgress) => GuideProgress) => {
      const current = currentProgress.current;
      const guide = guides.find((g) => g.id === guideId);
      const existing = current[guideId] ?? (guide ? createProgress(guide, profile) : null);
      if (!existing) return;
      const next = { ...current, [guideId]: updater(existing) };
      try {
        saveProgressMap(next);
        currentProgress.current = next;
        setProgressMapState(next);
      } catch {
        notify("Could not save guide progress. Local storage may be full or unavailable.", "error");
      }
    },
    [guides, notify, profile],
  );

  const setProfile = useCallback(
    (next: CharacterProfile | null, options?: { apply?: boolean }) => {
      setProfileState(next);
      saveProfile(next);
      if (next && options?.apply !== false && dataset) {
        const guide = guideForProfile(guides, next, activeId);
        if (guide) {
          updateProgress(guide.id, (p) => applyProfile(dataset, guide, p, next));
        }
      }
    },
    [activeId, dataset, guides, updateProgress],
  );

  const activeGuide = useMemo(() => guides.find((g) => g.id === activeId) ?? null, [guides, activeId]);
  const activeProgress = useMemo(() => {
    if (!activeGuide) return null;
    return progressMap[activeGuide.id] ?? createProgress(activeGuide, profile);
  }, [activeGuide, progressMap, profile]);

  // When the synced character changes, follow that character's guide. A manual guide
  // choice is left alone until the next profile sync.
  useEffect(() => {
    if (!profile) return;
    const key = characterLocationKey(profile.name, profile.realm);
    if (!key || key === lastCharacterKey.current) return;
    lastCharacterKey.current = key;
    const match = guideForProfile(guides, profile, activeId);
    if (match && match.id !== activeId) setActiveId(match.id);
  }, [activeId, guides, profile, setActiveId]);

  const refreshAddon = useCallback(async () => {
    if (!isDesktop()) {
      setAddon(await fetchAddonStatus());
      return;
    }
    setAddonBusy(true);
    try {
      const status = await fetchAddonStatus(settings.wowDir || undefined);
      setAddon(status);
    } finally {
      setAddonBusy(false);
    }
  }, [settings.wowDir]);

  const writeLibrary = useCallback((library: Guide[], active: string | null, progress: Record<string, GuideProgress>) =>
    writeAddon(library, active, progress, settings.wowDir || undefined, dataset ? questItemRequirements(dataset) : undefined, dataset),
  [dataset, settings.wowDir]);

  const syncAddon = useCallback(async () => {
    if (!guides.length) {
      notify("Create a guide first.", "error");
      return;
    }
    setAddonBusy(true);
    try {
      const result = await writeLibrary(guides, activeId, progressMap);
      if (result.installed) {
        setSettings({ ...settings, addonInstalled: true, addonVersion: GUIDE_ADDON_VERSION });
        notify("Guides written to the game's addon folder.", "success");
      } else {
        notify(result.message, "info");
      }
      await refreshAddon();
    } catch (error) {
      notify(String(error), "error");
    } finally {
      setAddonBusy(false);
    }
  }, [activeId, guides, notify, progressMap, refreshAddon, setSettings, settings, writeLibrary]);

  useEffect(() => () => {
    profileRequest.current++;
    explicitProfileRead.current = false;
  }, [settings.wowDir]);

  const syncProfile = useCallback(async (options?: { silent?: boolean }): Promise<CharacterProfile | null> => {
    if (!isDesktop()) {
      if (!options?.silent) notify("In the browser, paste the profile from /qr profile in the Addon page.", "info");
      return null;
    }
    if (!dataset || (options?.silent && explicitProfileRead.current)) return null;
    const request = ++profileRequest.current;
    explicitProfileRead.current = !options?.silent;
    try {
      const raw = await readProfile(settings.wowDir || undefined);
      if (request !== profileRequest.current) return null;
      if (!raw) {
        if (!options?.silent) {
          notify(
            "No addon profile found yet. Log in with the addon installed, then type /reload (or log out) once so WoW writes the profile file.",
            "info",
          );
        }
        return null;
      }
      const cached = lastProfile.current;
      const unchanged = cached?.dir === settings.wowDir && cached.raw === raw;
      if (unchanged && (options?.silent || profile === cached.parsed)) {
        if (!options?.silent) notify(`Profile is already up to date: ${cached.parsed.name} · level ${cached.parsed.level}.`, "info");
        return cached.parsed;
      }
      const parsed = unchanged ? cached.parsed : parseProfile(raw, dataset);
      lastProfile.current = { dir: settings.wowDir, raw, parsed };
      setProfile(parsed, { apply: true });
      notify(`Synced ${parsed.name} · level ${parsed.level}.`, "success");
      return parsed;
    } catch (error) {
      if (request === profileRequest.current && !options?.silent) notify(String(error), "error");
      return null;
    } finally {
      if (request === profileRequest.current) explicitProfileRead.current = false;
    }
  }, [dataset, notify, profile, setProfile, settings.wowDir]);

  useEffect(() => {
    if (!isDesktop()) {
      fetchAddonStatus().then(setAddon).catch(() => undefined);
      return;
    }
    if (!settings.wowDir) return;
    const id = window.setTimeout(() => {
      refreshAddon();
    }, 400);
    return () => window.clearTimeout(id);
  }, [refreshAddon, settings.wowDir]);

  useEffect(() => {
    if (!isDesktop() || !settings.wowDir) return;
    let cancelled = false;
    const run = async () => {
      if (cancelled) return;
      await syncProfile({ silent: true });
    };
    const first = window.setTimeout(run, 1200);
    const interval = window.setInterval(run, 45_000);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [settings.wowDir, syncProfile]);

  useEffect(() => {
    if (!isDesktop() || !settings.addonInstalled || !dataset || !guides.length) return;
    const id = window.setTimeout(() => {
      writeLibrary(guides, activeId, progressMap).catch((error) => console.warn("Could not sync addon", error));
    }, 900);
    return () => window.clearTimeout(id);
  }, [activeId, dataset, guides, progressMap, settings.addonInstalled, writeLibrary]);

  const addGuide = useCallback(
    (guide: Guide) => {
      const next = [guide, ...guides];
      const progress = createProgress(guide, profile);
      const nextProgress = { ...currentProgress.current, [guide.id]: progress };
      if (!saveLibrary(next, guide.id, nextProgress)) return false;
      if (isDesktop() && settings.addonInstalled) {
        writeLibrary(next, guide.id, nextProgress).catch(() => undefined);
      }
      return true;
    },
    [guides, profile, saveLibrary, settings.addonInstalled, writeLibrary],
  );

  const removeGuide = useCallback(
    (id: string) => {
      const next = guides.filter((g) => g.id !== id);
      const nextProgress = { ...currentProgress.current };
      delete nextProgress[id];
      return saveLibrary(next, activeId === id ? next[0]?.id ?? null : activeId, nextProgress);
    },
    [activeId, guides, saveLibrary],
  );

  const replaceGuide = useCallback(
    (id: string, next: Guide, character: CharacterProfile): Guide | null => {
      const original = guides.find((guide) => guide.id === id);
      if (!original) return null;
      const updated: Guide = { ...next, id, routeRevision: next.id, name: original.name, createdAt: original.createdAt };
      const nextGuides = guides.map((guide) => (guide.id === id ? updated : guide));
      const nextProgress = { ...currentProgress.current, [id]: createProgress(updated, character) };
      if (!saveLibrary(nextGuides, activeId, nextProgress)) return null;
      if (isDesktop() && settings.addonInstalled) {
        writeLibrary(nextGuides, activeId, nextProgress).catch(() => undefined);
      }
      return updated;
    },
    [activeId, guides, saveLibrary, settings.addonInstalled, writeLibrary],
  );

  const exportGuideFile = useCallback(
    async (guide: Guide) => {
      try {
        const { GUIDE_FILE_SUFFIX, guideToFile } = await import("./core/addon");
        const ok = await saveTextFile(`${safeName(guide.name)}${GUIDE_FILE_SUFFIX}`, guideToFile(guide), [{ name: "Quest Relay guide", extensions: ["json"] }]);
        if (ok) notify("Guide exported.", "success");
      } catch (error) {
        notify(`Could not export the guide. ${String(error)}`, "error");
      }
    },
    [notify],
  );

  const importGuideFile = useCallback(async (): Promise<Guide | null> => {
    const text = await pickTextFile([{ name: "Quest Relay guide", extensions: ["json"] }]);
    if (!text) return null;
    try {
      const { guideFromFile } = await import("./core/addon");
      const guide = guideFromFile(text);
      // The addon stores guides by name; keep imported guides distinct so a
      // second import cannot overwrite the guide that is already in progress.
      const used = new Set(guides.map((entry) => entry.name.trim().toLowerCase()));
      let name = guide.name.trim() || "Imported guide";
      if (used.has(name.toLowerCase())) {
        const base = name;
        let index = 2;
        while (used.has(`${base} (${index})`.toLowerCase())) index += 1;
        name = `${base} (${index})`;
      }
      const imported = name === guide.name ? guide : { ...guide, name };
      if (!addGuide(imported)) return null;
      notify(`Imported ${imported.name}.`, "success");
      return imported;
    } catch (error) {
      notify(String(error), "error");
      return null;
    }
  }, [addGuide, guides, notify]);

  const value: AppContextValue = {
    dataset,
    dataLoading,
    dataProgress,
    dataError,
    settings,
    setSettings,
    guides,
    restoreBackup,
    activeId,
    setActiveId,
    activeGuide,
    progressMap,
    activeProgress,
    updateProgress,
    profile,
    setProfile,
    characterLocation,
    savedCharacterLocations,
    addon,
    addonBusy,
    refreshAddon,
    syncAddon,
    syncProfile,
    route,
    navigate,
    setNavigationGuard,
    toasts,
    notify,
    dismissToast,
    addGuide,
    removeGuide,
    replaceGuide,
    exportGuideFile,
    importGuideFile,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}

export function useActiveProgress(): number {
  const { activeGuide, activeProgress } = useApp();
  return activeGuide && activeProgress ? progressFraction(activeGuide, activeProgress) : 0;
}

function canonicalRouteHash(hash = typeof window === "undefined" ? "" : window.location.hash): string {
  // Browser bookmarks from the old welcome wizard now open the dashboard.
  return !isDesktop() && /^#\/?setup\/?$/.test(hash) ? "#/dashboard" : hash;
}

function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, "").replace(/\/$/, "");
  if (!path || path === "dashboard") return { page: "dashboard" };
  if (path === "setup") return { page: "setup" };
  if (path === "new") return { page: "new" };
  if (path === "guides") return { page: "guides" };
  if (path.startsWith("guide/")) return { page: "guide", id: decodeURIComponent(path.slice(6)) };
  if (path.startsWith("regenerate/")) return { page: "regenerate", id: decodeURIComponent(path.slice(11)) };
  if (path === "reputation") return { page: "reputation" };
  if (path === "addon") return { page: "addon" };
  if (path === "settings") return { page: "settings" };
  return { page: "dashboard" };
}

function safeName(name: string): string {
  return name.replace(/[^\w -]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "guide";
}

export function sameCharacter(a: CharacterProfile, b: CharacterProfile): boolean {
  if (a.name.trim().toLowerCase() !== b.name.trim().toLowerCase()) return false;
  const realmA = (a.realm ?? "").trim().toLowerCase();
  const realmB = (b.realm ?? "").trim().toLowerCase();
  return !realmA || !realmB || realmA === realmB;
}

export function guideForProfile(guides: Guide[], profile: CharacterProfile, activeId: string | null): Guide | undefined {
  const nameKey = characterLocationKey(profile.name);
  const profileKey = characterLocationKey(profile.name, profile.realm);
  if (!profileKey) return undefined;

  const namesakes = guides.filter(guide => characterLocationKey(guide.character?.name) === nameKey);
  if (profileKey !== nameKey) {
    const exact = namesakes.filter(guide => sameCharacterIdentity(guide.character, profile));
    if (exact.length) return exact.find(guide => guide.id === activeId) ?? exact[0];
  }

  // A missing realm can identify a guide only when its character name is unique in the library.
  if (namesakes.length !== 1) return undefined;
  const guide = namesakes[0];
  const guideKey = characterLocationKey(guide.character.name, guide.character.realm);
  return guideKey && (guideKey === nameKey || profileKey === nameKey) ? guide : undefined;
}
