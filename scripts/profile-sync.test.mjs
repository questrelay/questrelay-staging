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
  try {
    await page.getByRole("button", { name: "Paste profile" }).click();
    await page.getByPlaceholder("QRPROFILE:{...}").fill(JSON.stringify(pasted));
    await page.getByRole("button", { name: "Import profile" }).click();
    assert.equal(await name.inputValue(), pasted.name);
    await sync.click();
    await sync.waitFor();
    assert.equal(await name.inputValue(), disk.name);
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
