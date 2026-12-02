// Exercise the desktop UI with synthetic responses from the native SavedVariables reader.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { firefox } from "playwright";
import { preview } from "vite";

let server, browser;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await firefox.launch();
});
after(async () => { await browser?.close(); await server?.close(); });

const disk = { name: "Diskwarrior", level: 49, race: 6, class: 1 };
const pasted = { name: "Pastedmage", level: 35, race: 1, class: 8 };
async function openWizard() {
  const page = await browser.newPage();
  await page.addInitScript(profile => {
    localStorage.setItem("questrelay.v1.settings", JSON.stringify({ onboardingDone: true }));
    window.diskResult = JSON.stringify(profile);
    window.__TAURI_INTERNALS__ = {
      invoke: async command => {
        if (command !== "read_profile") return null;
        if (window.diskError) throw new Error(window.diskError);
        return window.diskResult;
      },
    };
  }, disk);
  await page.goto(server.resolvedUrls.local[0] + "#/new");
  const sync = page.getByRole("button", { name: "From addon", exact: true });
  const name = page.getByLabel("Character name", { exact: true });
  await sync.click();
  await page.waitForFunction(expected => document.querySelector("#character-name")?.value === expected, disk.name);
  return { page, sync, name };
}

test("From addon restores the disk character after another profile was pasted", async () => {
  const { page, sync, name } = await openWizard();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  try {
    await page.getByRole("button", { name: "Paste profile" }).click();
    const paste = page.getByPlaceholder("QRPROFILE:{...}");
    await paste.fill(JSON.stringify(pasted));
    // Another tab may own storage when the player presses Import.
    const lock = "questrelay.v1.library";
    await page.evaluate(lock => new Promise(ready => {
      void navigator.locks.request(lock, () => new Promise(release => { window.releaseImport = release; ready(); }));
    }), lock);
    await page.getByRole("button", { name: "Import profile" }).click();
    await page.waitForFunction(async lock => (await navigator.locks.query()).pending.some(request => request.name === lock), lock);
    assert.equal(await name.inputValue(), disk.name);
    const savedName = () => page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")).name);
    assert.equal(await savedName(), disk.name);
    await page.evaluate(() => window.releaseImport());
    await paste.waitFor({ state: "hidden" });
    assert.equal(await name.inputValue(), pasted.name);
    assert.equal(await savedName(), pasted.name);
    assert.deepEqual(await page.locator(".toast.error").allTextContents(), []);
    await sync.click();
    await sync.waitFor();
    assert.equal(await name.inputValue(), disk.name);
    assert.equal(await savedName(), disk.name);
    assert.deepEqual(await page.locator(".toast.error").allTextContents(), []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a failed disk read remains an error when retried", async () => {
  const { page, sync, name } = await openWizard();
  try {
    await page.evaluate(() => { window.diskResult = "{bad profile"; });
    await sync.click();
    await page.getByText(/SyntaxError/).first().waitFor();
    await sync.click();
    await sync.waitFor();
    assert.equal(await page.getByText(/SyntaxError/).count(), 2);
    assert.equal(await name.inputValue(), disk.name);
    await page.evaluate(() => { window.diskError = "Cannot read the saved profile"; });
    await sync.click();
    await page.getByText(/Cannot read the saved profile/).first().waitFor({ timeout: 3000 });
  } finally { await page.close(); }
});

const savedCharacter = { ...disk, realm: "Forever", level: 47, source: "addon", xp: 0,
  zone: 3, zoneName: "Badlands", x: 40, y: 40, hearth: "Kargath", questsDone: [], questLog: [],
  professions: [{ id: 186, name: "Mining", rank: 200 }], updatedAt: "2026-01-02T12:00:00Z" };
const savedGuide = {
  id: "original", format: "questrelay", version: 1, edition: "forever", name: "Warrior route",
  createdAt: savedCharacter.updatedAt, character: savedCharacter, steps: [],
  preferences: { targetLevel: 55, professions: [], preferredZones: [], excludedZones: [], dungeons: [], reputationGoals: [] },
  summary: { startLevel: 47, targetLevel: 55, questCount: 0, estimatedMinutes: 0, zones: [], professions: [],
    levelCurve: [], xpBreakdown: { quests: 0 } },
};

async function openSavedWizard(route, profile, original = savedGuide) {
  const page = await browser.newPage();
  await page.addInitScript(({ guide, profile }) => {
    for (const [key, value] of Object.entries({ guides: [guide], active: guide.id, profile })) {
      localStorage.setItem("questrelay.v1." + key, JSON.stringify(value));
    }
  }, { guide: original, profile });
  await page.goto(server.resolvedUrls.local[0] + "#/" + route);
  if (route.startsWith("regenerate/")) await page.getByRole("button", { name: "Character", exact: true }).click();
  await page.getByLabel("Character name", { exact: true }).waitFor();
  return page;
}

test("a new guide starts with the synced alt when the active guide belongs to another character", async () => {
  const alt = { ...savedCharacter, ...pasted, zone: 12, zoneName: "Elwynn Forest", professions: [] };
  const page = await openSavedWizard("new", alt);
  try {
    assert.equal(await page.getByLabel("Character name").inputValue(), alt.name);
    assert.deepEqual(await page.locator(".stepper-value").allTextContents(), [String(alt.level), "60"]);
    assert.match(await page.locator(".profile-note").innerText(), /Elwynn Forest/);
  } finally { await page.close(); }
});

test("a newer dungeon snapshot can clear the old bind, location, and professions", async () => {
  const { hearth, x, y, ...character } = savedCharacter;
  const page = await openSavedWizard("regenerate/original", { ...character, zone: 1337, zoneName: "Uldaman",
    professions: [], level: 48, updatedAt: "2026-01-03T12:00:00Z" });
  try {
    assert.equal(await page.locator(".stepper-value").first().textContent(), "48");
    const note = await page.locator(".profile-note").innerText();
    assert.match(note, /0 professions/);
    assert.match(note, /Uldaman/);
    assert.doesNotMatch(note, /Kargath|Badlands/);
  } finally { await page.close(); }
});

test("regeneration keeps a newer guide snapshot when the cached sync predates it", async () => {
  const page = await openSavedWizard("regenerate/original", { ...savedCharacter, level: 44, zone: 1,
    zoneName: "Dun Morogh", updatedAt: "2026-01-01T12:00:00Z" });
  try {
    assert.equal(await page.locator(".stepper-value").first().textContent(), "47");
    assert.match(await page.locator(".profile-note").innerText(), /Badlands/);
  } finally { await page.close(); }
});

test("regeneration and profile import keep a confirmed Call to Arms turn-in across a partial history export", async () => {
  const original = { ...savedGuide, character: { ...savedCharacter, questsDone: [677, 822], bagItems: { 4458: 1 } } };
  const recent = { ...savedCharacter, level: 48, questsDone: [655], bagItems: {}, questLog: [{ questId: 672, title: "Raising Spirits" }],
    updatedAt: "2026-01-03T12:00:00Z" };
  const page = await openSavedWizard("regenerate/original", recent, original);
  try {
    await page.getByText(/2 completed quests · 1 in log/).waitFor();
    await page.getByRole("button", { name: "Paste profile" }).click();
    const field = page.getByPlaceholder("QRPROFILE:{...}");
    await field.fill(JSON.stringify(recent));
    await page.getByRole("button", { name: "Import profile" }).click();
    await field.waitFor({ state: "hidden" });
    const saved = await page.evaluate(() => ({
      profile: JSON.parse(localStorage.getItem("questrelay.v1.profile")),
      guides: JSON.parse(localStorage.getItem("questrelay.v1.guides")),
    }));
    assert.deepEqual(saved.profile.questsDone, [655, 677]);
    assert.deepEqual(saved.profile.bagItems, {});
    assert.deepEqual(saved.profile.questLog.map(q => q.questId), [672]);
    assert.deepEqual(saved.guides, [original]);
  } finally { await page.close(); }
});
