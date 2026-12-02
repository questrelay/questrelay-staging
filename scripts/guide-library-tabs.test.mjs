import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { firefox } from "playwright";
import { preview } from "vite";

let server, browser;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await firefox.launch();
});
after(async () => { await browser?.close(); await server?.close(); });

const guide = {
  id: "shared", format: "questrelay", version: 1, edition: "forever", name: "Shared guide",
  createdAt: "2026-01-01T00:00:00Z",
  character: { name: "Warrior", source: "manual", race: 6, class: 1, level: 46, xp: 0, questsDone: [], questLog: [], professions: [] },
  preferences: { targetLevel: 47, excludedZones: [], preferredZones: [], professions: [], dungeons: [], reputationGoals: [] },
  steps: ["Visit Kargath", "Return to Booty Bay"].map((title, index) => ({
    id: String(index), kind: "accept", zone: 33, zoneName: "Stranglethorn Vale", title,
  })),
  summary: { startLevel: 46, targetLevel: 47, reachedLevel: 46, totalXp: 0, questCount: 1, stepCount: 2,
    estimatedMinutes: 15, zones: [], dungeons: 0, classQuests: 0, professions: [], reputations: [], levelCurve: [],
    xpBreakdown: { quests: 0, mobs: 0, dungeons: 0, exploration: 0 } },
};

async function selectJsonFile(page, button, name, contents) {
  // Headless Firefox cancels an intercepted native chooser before Playwright
  // can supply a file. Let setInputFiles dispatch the browser's change event.
  await page.evaluate(() => {
    const nativeClick = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function () {
      if (this.type !== "file") return nativeClick.call(this);
      HTMLInputElement.prototype.click = nativeClick;
      this.hidden = true;
      this.dataset.testPicker = "";
      document.body.append(this);
    };
  });
  await button.click();
  const input = page.locator("input[data-test-picker]");
  await input.setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(contents) });
  await input.evaluate(el => el.remove());
}

async function twoTabs(t, { withoutWebLocks = false, guides = [guide] } = {}) {
  const context = await browser.newContext();
  t.after(() => context.close());
  // Register before the application listener so a suspended tab can be modeled
  // consistently in engines that dispatch storage events directly to Window.
  await context.addInitScript(() => window.addEventListener("storage", event => {
    if (window.delayStorageEvents) event.stopImmediatePropagation();
  }));
  if (withoutWebLocks) await context.addInitScript(() => Object.defineProperty(navigator, "locks", { value: undefined }));
  const first = await context.newPage();
  await first.goto(server.resolvedUrls.local[0]);
  await first.evaluate(gs => localStorage.setItem("questrelay.v1.guides", JSON.stringify(gs)), guides);
  await first.reload();
  const second = await context.newPage();
  await Promise.all([first, second].map(async page => {
    await page.goto(server.resolvedUrls.local[0] + "#/guide/shared");
    await page.getByRole("tab", { name: /^Steps/ }).click();
  }));
  return [first, second];
}

for (const withoutWebLocks of [false, true]) {
  test(`two tabs retain simultaneous completions and additions using ${withoutWebLocks ? "IndexedDB" : "Web Locks"}`, async t => {
    const [a, b] = await twoTabs(t, { withoutWebLocks });
    if (!withoutWebLocks) {
      // Hold the origin lock until both clicks have actually arrived; each was
      // made while both tabs still showed the original uncompleted steps.
      await a.evaluate(() => new Promise(ready => {
        void navigator.locks.request("questrelay.v1.library", () => new Promise(release => {
          window.releaseLibraryLock = release;
          ready();
        }));
      }));
    } else {
      // Keep an older-webview transaction active while both tabs queue behind it.
      await a.evaluate(() => new Promise(ready => {
        const open = indexedDB.open("questrelay.v1.library");
        open.onsuccess = () => {
          const tx = open.result.transaction("lock", "readwrite");
          const store = tx.objectStore("lock");
          let held = true;
          window.releaseLibraryLock = () => { held = false; };
          const wait = () => { if (held) store.get(0).onsuccess = wait; };
          store.get(0).onsuccess = () => { ready(); wait(); };
          tx.oncomplete = () => open.result.close();
        };
      }));
    }
    await Promise.all([a, b].map((page, i) =>
      page.getByRole("button", { name: `Mark ${guide.steps[i].title} done`, exact: true }).click()));
    if (!withoutWebLocks) {
      await a.waitForFunction(async () =>
        (await navigator.locks.query()).pending.filter(lock => lock.name === "questrelay.v1.library").length >= 2);
    }
    await a.evaluate(() => window.releaseLibraryLock());
    for (const page of [a, b]) await page.getByText("2 done", { exact: true }).waitFor({ timeout: 15000 });
    await Promise.all([a, b].map(page => page.getByRole("button", { name: "Clone", exact: true }).click()));
    for (const page of [a, b]) {
      await page.goto(server.resolvedUrls.local[0] + "#/guides");
      await page.locator("article.guide-card").nth(2).waitFor();
      assert.equal(await page.locator("article.guide-card").count(), 3);
    }
  });
}

test("a tab with delayed storage events cannot recreate progress for a deleted guide", async t => {
  const [a, b] = await twoTabs(t);
  // Model a suspended tab then a click already dispatched against its old route.
  await b.evaluate(() => window.delayStorageEvents = true);
  a.once("dialog", d => d.accept());
  await a.getByRole("button", { name: "Delete guide" }).click();
  await a.getByText("No guides yet", { exact: true }).waitFor();
  await b.getByRole("button", { name: "Mark Visit Kargath done" }).click();
  await b.getByRole("heading", { name: "Guide not found" }).waitFor({ timeout: 15000 });
  assert.deepEqual(await b.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress"))), {});
});

test("Done & next only completes the step the player saw in a delayed tab", async t => {
  const [a, b] = await twoTabs(t);
  for (const page of [a, b]) await page.getByRole("tab", { name: "Overview" }).click();
  await b.evaluate(() => window.delayStorageEvents = true);
  await a.getByRole("button", { name: "Done & next" }).click();
  await a.getByRole("heading", { name: "Return to Booty Bay" }).waitFor();
  await b.getByRole("heading", { name: "Visit Kargath" }).waitFor();
  await b.getByRole("button", { name: "Done & next" }).click();
  await b.waitForFunction(() => document.querySelector(".guide-progress-head h2")?.textContent !== "Visit Kargath");
  assert.equal(await b.locator(".guide-progress-head h2").textContent(), "Return to Booty Bay");
});

test("deleting the final desktop guide also removes that route from the data addon", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(guide => {
    localStorage.setItem("questrelay.v1.settings", JSON.stringify({ addonInstalled: true, onboardingDone: true }));
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([guide]));
    window.addonWrites = [];
    window.__TAURI_INTERNALS__ = { invoke: async (command, args) => {
      if (command === "install_addon") {
        window.addonWrites.push(args.lua);
        return { installed: true, message: "Written" };
      }
      return null;
    } };
  }, guide);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/shared");
  await page.getByRole("tab", { name: /^Steps/ }).click();
  await page.waitForFunction(() => window.addonWrites.some(lua => lua.includes("Visit Kargath")));
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Delete guide" }).click();
  await page.getByText("No guides yet", { exact: true }).waitFor();
  await page.waitForFunction(() => window.addonWrites.at(-1)?.includes("QuestRelayActive = nil"), undefined, { timeout: 5000 });
  assert.doesNotMatch(await page.evaluate(() => window.addonWrites.at(-1)), /Visit Kargath/);
});

test("a clone queued before Reset everything finishes cannot repopulate the cleared library", async t => {
  const [settings, library] = await twoTabs(t);
  await settings.goto(server.resolvedUrls.local[0] + "#/settings");
  await settings.getByRole("tab", { name: "Data & backups" }).click();
  // Queue the two UI actions in a reproducible order, before either tab sees the reset.
  await library.evaluate(() => new Promise(held => {
    void navigator.locks.request("questrelay.v1.library", () => new Promise(release => {
      window.releaseLibraryLock = release;
      held();
    }));
  }));
  settings.once("dialog", dialog => dialog.accept());
  await settings.getByRole("button", { name: "Reset everything" }).click();
  const waitForQueued = count => library.waitForFunction(async n =>
    (await navigator.locks.query()).pending.filter(lock => lock.name === "questrelay.v1.library").length >= n, count);
  await waitForQueued(1);
  await library.getByRole("button", { name: "Clone", exact: true }).click();
  await waitForQueued(2);
  await library.evaluate(() => window.releaseLibraryLock());
  await settings.waitForURL("**/#/dashboard");
  await library.getByRole("heading", { name: "Guide not found" }).waitFor();
  const fresh = await library.context().newPage();
  await fresh.goto(server.resolvedUrls.local[0] + "#/guides");
  await fresh.getByRole("heading", { name: "My guides", exact: true }).waitFor();
  assert.equal(await fresh.locator("article.guide-card").count(), 0);
  await selectJsonFile(fresh, fresh.getByRole("button", { name: "Import", exact: true }), "guide.json", JSON.stringify(guide));
  await fresh.locator("article.guide-card").first().waitFor();
  assert.equal(await fresh.locator("article.guide-card").count(), 1);
});

test("restoring a backup protects its progress against pending edits to the same guide ID", async t => {
  const [a, b] = await twoTabs(t);
  await b.evaluate(() => window.delayStorageEvents = true);
  const restored = { ...guide, name: "Restored guide" };
  const other = { ...guide, id: "other", name: "Second guide", character: { ...guide.character, name: "Other warrior" } };
  const backup = {
    format: "questrelay.backup", version: 1, exportedAt: guide.createdAt, guides: [restored, other], active: guide.id,
    progress: { shared: { guideId: guide.id, completed: ["1"], currentStepId: "0", level: 46, xp: 0,
      updatedAt: guide.createdAt, source: "manual" } },
    settings: { wowDir: "", addonInstalled: false, addonVersion: null, onboardingDone: false, theme: "slate", compactSidebar: false },
    profile: other.character,
  };
  await a.goto(server.resolvedUrls.local[0] + "#/settings");
  await a.getByRole("tab", { name: "Data & backups" }).click();
  await selectJsonFile(a, a.getByRole("button", { name: "Restore backup" }), "backup.json", JSON.stringify(backup));
  await a.getByText("Backup restored.", { exact: true }).waitFor();
  await b.getByRole("button", { name: "Mark Visit Kargath done" }).click();
  await b.getByRole("heading", { name: "Restored guide" }).waitFor();
  await b.getByText("1 done", { exact: true }).waitFor();
  assert.equal(await b.evaluate(() => document.documentElement.dataset.theme), "slate");
  assert.equal(await a.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.active"))), guide.id);
  assert.deepEqual(await b.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress")).shared.completed), ["1"]);
  await b.getByRole("button", { name: "Mark Visit Kargath done" }).click();
  await b.getByText("2 done", { exact: true }).waitFor();
  await a.goto(server.resolvedUrls.local[0] + "#/guide/shared");
  await a.getByRole("tab", { name: /^Steps/ }).click();
  await a.getByText("2 done", { exact: true }).waitFor();
});

test("a backup exported from a stale tab includes the other tab's latest completion", async t => {
  const [a, b] = await twoTabs(t);
  await a.goto(server.resolvedUrls.local[0] + "#/settings");
  await a.getByRole("tab", { name: "Data & backups" }).click();
  await a.evaluate(() => window.delayStorageEvents = true);
  await b.getByRole("button", { name: "Mark Visit Kargath done" }).click();
  await b.getByText("1 done", { exact: true }).waitFor();
  const downloaded = a.waitForEvent("download");
  await a.getByRole("button", { name: "Export backup" }).click();
  const file = await downloaded;
  const backup = JSON.parse(await readFile(await file.path(), "utf8"));
  assert.deepEqual(backup.progress.shared.completed, ["0"]);
  assert.equal(backup.guides[0].id, guide.id);
});

test("empty guide and backup files report the selected file and preserve the library", async t => {
  const [page] = await twoTabs(t);
  for (const [location, action, error] of [
    ["guides", "Import", "The guide file is empty."],
    ["settings", "Restore backup", "The backup file is empty."],
  ]) {
    await page.goto(server.resolvedUrls.local[0] + "#/" + location);
    if (location === "settings") await page.getByRole("tab", { name: "Data & backups" }).click();
    await selectJsonFile(page, page.getByRole("button", { name: action, exact: true }), "empty.json", "");
    await page.getByText(error, { exact: false }).waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.guides"))[0].id), guide.id);
  }
});

async function previewReplacement(page) {
  // Give the UI a reproducible new route whose step IDs collide with the old route.
  await page.addInitScript(guide => {
    window.Worker = class {
      postMessage(msg) {
        if (msg.initial) setTimeout(() => this.onmessage?.({ data: { type: "initial", score: {},
          guide: { ...guide, id: "candidate", character: msg.request.character, steps: [
            { ...guide.steps[0], kind: "turnin", questId: 617, title: "Turn in Akiris by the Bundle" },
            { ...guide.steps[1], questId: 572, title: "Accept Mok'thardin's Enchantment" },
          ] },
        } }), 0);
      }
      terminate() {}
    };
  }, guide);
  await page.goto(server.resolvedUrls.local[0] + "#/regenerate/shared");
  await page.reload();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Regenerate guide", exact: true }).click();
  await page.getByRole("button", { name: "Apply & save" }).waitFor({ timeout: 10000 });
}

async function importGameProfile(page, character) {
  await page.goto(server.resolvedUrls.local[0] + "#/addon");
  await page.getByRole("tab", { name: "Character profile" }).click();
  await page.getByPlaceholder("QRPROFILE:{...}").fill("QRPROFILE:" + JSON.stringify(character));
  await page.getByRole("button", { name: "Import profile" }).click();
  await page.getByText(`Imported ${character.name} · level ${character.level}.`, { exact: true }).waitFor();
}

test("saving a regenerated route follows a newer profile from the other tab using the replacement quest IDs", async t => {
  const [wizard, other] = await twoTabs(t);
  await other.getByRole("button", { name: "Mark Return to Booty Bay done" }).click();
  await other.getByText("1 done", { exact: true }).waitFor();
  await previewReplacement(wizard);
  const latest = { ...guide.character, realm: "Forever", level: 47, xp: 177, questsDone: [617], updatedAt: "2026-12-01T10:00:00Z" };
  await importGameProfile(other, latest);
  await wizard.getByRole("button", { name: "Apply & save" }).click();
  await wizard.waitForURL("**/#/guide/shared");
  const progress = await wizard.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress")).shared);
  assert.deepEqual(progress.completed, ["0"]);
  assert.equal(progress.currentStepId, "1");
  assert.equal(progress.level, 47);
  assert.equal(progress.xp, 177);
});

test("regenerating leaves the other tab's guide and progress intact when a profile's realm is ambiguous", async t => {
  const namesake = { ...guide, id: "namesake", name: "Another realm",
    character: { ...guide.character, realm: "Other realm" } };
  const [wizard, other] = await twoTabs(t, { guides: [guide, namesake] });
  await previewReplacement(wizard);
  await other.goto(server.resolvedUrls.local[0] + "#/guide/namesake");
  await other.getByRole("button", { name: "Follow this guide" }).click();
  await other.getByRole("tab", { name: /^Steps/ }).click();
  await other.getByRole("button", { name: "Mark Return to Booty Bay done" }).click();
  await other.getByText("1 done", { exact: true }).waitFor();
  const otherProgress = await other.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress")).namesake);
  await importGameProfile(other, { ...guide.character, level: 47, questsDone: [617], updatedAt: "2026-12-01T10:00:00Z" });
  await wizard.getByRole("button", { name: "Apply & save" }).click();
  await wizard.waitForURL("**/#/guide/shared");
  const progress = await wizard.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress")));
  assert.deepEqual(progress.shared.completed, []);
  assert.equal(progress.shared.level, 46);
  assert.deepEqual(progress.namesake, otherProgress);
  assert.equal(await other.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.active"))), namesake.id);
  await other.goto(server.resolvedUrls.local[0] + "#/guide/namesake");
  await other.getByRole("tab", { name: /^Steps/ }).click();
  await other.getByText("1 done", { exact: true }).waitFor();
  await other.getByRole("heading", { name: namesake.name, exact: true }).waitFor();
});

test("a wizard predating another tab's backup restore cannot overwrite the restored player's route", async t => {
  const [wizard, other] = await twoTabs(t);
  await previewReplacement(wizard);
  const restored = { ...guide, name: "Restored alt", character: { ...guide.character, name: "Alt" } };
  const backup = { format: "questrelay.backup", version: 1, exportedAt: guide.createdAt,
    guides: [restored], active: guide.id, progress: { shared: { guideId: guide.id, completed: ["1"],
      currentStepId: "0", level: 46, xp: 0, updatedAt: guide.createdAt, source: "manual" } },
    settings: { wowDir: "", addonInstalled: false, addonVersion: null, onboardingDone: false, theme: "slate", compactSidebar: false },
    profile: restored.character };
  await other.goto(server.resolvedUrls.local[0] + "#/settings");
  await other.getByRole("tab", { name: "Data & backups" }).click();
  await selectJsonFile(other, other.getByRole("button", { name: "Restore backup" }), "backup.json", JSON.stringify(backup));
  await other.getByText("Backup restored.", { exact: true }).waitFor();
  await wizard.waitForFunction(() => document.documentElement.dataset.theme === "slate");
  await wizard.getByRole("button", { name: "Apply & save" }).click();
  await wizard.getByRole("button", { name: "Export unsaved route" }).waitFor({ timeout: 3000 });
  const stored = await other.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.guides"))[0]);
  assert.equal(stored.character.name, "Alt");
  assert.equal(stored.routeRevision, undefined);
  assert.deepEqual(await other.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress")).shared.completed), ["1"]);
});
