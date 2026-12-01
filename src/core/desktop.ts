import type { AddonStatus, Guide, GuideProgress } from "./types";
import type { QuestItemRequirements } from "./questItems";
import { DATA_ADDON_TOC, GUIDE_ADDON_TOC, crlf, guideToLua } from "./addon";

export function isDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
  return tauriInvoke<T>(command, args);
}

export async function pickWowFolder(current?: string): Promise<string | null> {
  if (!isDesktop()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({ directory: true, multiple: false, title: "Choose your World of Warcraft folder", defaultPath: current || undefined });
  return typeof selected === "string" ? selected : null;
}

export async function detectWowFolder(): Promise<string | null> {
  if (!isDesktop()) return null;
  try {
    return await invoke<string | null>("detect_wow_folder");
  } catch {
    return null;
  }
}

export async function addonStatus(wowDir?: string): Promise<AddonStatus> {
  if (!isDesktop()) {
    return {
      found: false,
      wowDir: null,
      client: null,
      addonInstalled: false,
      dataWrittenAt: null,
      profileFound: false,
      profilePath: null,
      message: "Addon installation is available in the desktop app. In the browser, use the guide import string or download the data addon.",
    };
  }
  return invoke<AddonStatus>("addon_status", { wowDir: wowDir ?? null });
}

export async function installAddon(guides: Guide[], activeId: string | null, progress: Record<string, GuideProgress>, wowDir?: string, questItems?: QuestItemRequirements): Promise<{ installed: boolean; path: string | null; message: string }> {
  if (!isDesktop()) {
    downloadText("Guides.lua", guideToLua(guides, activeId, progress, questItems), "text/plain");
    downloadText("Wayfarer_Data.toc", crlf(DATA_ADDON_TOC), "text/plain");
    return {
      installed: false,
      path: null,
      message: "Downloaded the data addon files. Put Wayfarer_Data in Interface/AddOns, and install Wayfarer_Guide from the addon folder.",
    };
  }
  return invoke("install_addon", {
    wowDir: wowDir ?? null,
    lua: guideToLua(guides, activeId, progress, questItems),
  });
}

export async function installGuideAddonFiles(wowDir?: string): Promise<{ installed: boolean; path: string | null; message: string }> {
  if (!isDesktop()) {
    downloadAddonZip();
    return { installed: false, path: null, message: "Downloaded the addon zip. Extract Wayfarer_Guide and Wayfarer_Data into Interface/AddOns." };
  }
  return invoke("install_addon_files", { wowDir: wowDir ?? null });
}

export function downloadAddonZip(): void {
  const link = document.createElement("a");
  link.href = `${import.meta.env.BASE_URL}addon/Wayfarer_Addon.zip`;
  link.download = "Wayfarer_Addon.zip";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export async function readProfile(wowDir?: string): Promise<string | null> {
  if (!isDesktop()) return null;
  try {
    return await invoke<string | null>("read_profile", { wowDir: wowDir ?? null });
  } catch {
    return null;
  }
}

export async function openPath(path: string): Promise<void> {
  if (!isDesktop()) return;
  const { openPath: open } = await import("@tauri-apps/plugin-opener");
  await open(path);
}

export async function saveTextFile(defaultName: string, contents: string, filters?: { name: string; extensions: string[] }[]): Promise<boolean> {
  if (!isDesktop()) {
    downloadText(defaultName, contents, "application/json");
    return true;
  }
  const { save } = await import("@tauri-apps/plugin-dialog");
  const path = await save({ defaultPath: defaultName, filters });
  if (!path) return false;
  await invoke("write_text_file", { path, contents });
  return true;
}

export async function pickTextFile(filters?: { name: string; extensions: string[] }[]): Promise<string | null> {
  if (!isDesktop()) return pickTextFileWeb(filters);
  const { open } = await import("@tauri-apps/plugin-dialog");
  const path = await open({ multiple: false, filters });
  if (typeof path !== "string") return null;
  return invoke<string>("read_text_file", { path });
}

export function downloadText(filename: string, text: string, mime = "text/plain"): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pickTextFileWeb(filters?: { name: string; extensions: string[] }[]): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    if (filters?.[0]?.extensions?.length) input.accept = filters[0].extensions.map((e) => `.${e}`).join(",");
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      file.text().then(resolve).catch(() => resolve(null));
    };
    input.click();
  });
}

/** The addon source files are shipped in `public/addon` for browser users to download. */
export function addonFiles(): [string, string][] {
  return [
    ["Wayfarer_Guide.toc", crlf(GUIDE_ADDON_TOC)],
    ["Guides.lua", "-- Import a guide in game, or let the desktop app write Wayfarer_Data.\nWayfarerGuides = {}\n"],
  ];
}
