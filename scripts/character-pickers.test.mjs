// npm run build && npx playwright install firefox webkit && node scripts/character-pickers.test.mjs
// Pass a deployed site URL as the first argument to check the same flows there.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test, after, before } from "node:test";
import { firefox, webkit } from "playwright";
import { preview } from "vite";

const { races, classes } = JSON.parse(await readFile(new URL("../public/data/forever/meta.json", import.meta.url)));
let site = process.argv[2];
let server;
before(async () => {
  if (site) return;
  server = await preview({ base: "/picker-check/", preview: { host: "127.0.0.1", port: 0 } });
  site = server.resolvedUrls.local[0];
});
after(async () => { await server?.close(); });

async function checkIcon(row, name) {
  const image = row.locator("img");
  assert.equal(await image.count(), 1, `Missing image in ${name}`);
  await image.scrollIntoViewIfNeeded();
  const result = await image.evaluate(async (img) => {
    await img.decode();
    const rect = img.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    const owner = img.closest('[role="option"], [role="combobox"]');
    return {
      painted: img.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        img.naturalWidth > 0 && rect.width >= 12 && rect.height >= 12 && owner?.contains(hit),
      url: img.currentSrc,
    };
  });
  assert.ok(result.painted, `${name} icon did not occupy a visible point in its row`);
  const filename = name.endsWith("Skyborne") ? "skyborne" : name.toLowerCase().replaceAll(" ", "-");
  assert.equal(result.url, new URL(`character-icons/${filename}.webp`, site).href);
}

async function checkEditor(page, activate) {
  const racePicker = page.getByRole("combobox", { name: /^Race\b/ });
  const classPicker = page.getByRole("combobox", { name: /^Class\b/ });
  const list = page.getByRole("listbox");
  async function choose(picker, name) {
    const row = list.getByRole("option", { name, exact: true });
    await checkIcon(row, name);
    await activate(row);
    await list.waitFor({ state: "hidden" });
    assert.equal((await picker.innerText()).trim(), name);
    await checkIcon(picker, name);
  }

  const checkedClasses = new Set();
  for (const race of races) {
    await activate(racePicker);
    assert.ok(await list.getByRole("option").locator("img").count(), "Opened Race menu has no option images");
    assert.deepEqual((await list.getByRole("option").allTextContents()).sort(), races.map(r => r.name).sort());
    await choose(racePicker, race.name);
    await activate(classPicker);
    const allowed = classes.filter(cls => race.classes.includes(cls.id)).map(cls => cls.name);
    const rows = list.getByRole("option");
    assert.deepEqual((await rows.allTextContents()).sort(), [...allowed].sort(), race.name);
    for (const cls of allowed) await checkIcon(list.getByRole("option", { name: cls, exact: true }), cls);
    for (const cls of allowed.filter(name => !checkedClasses.has(name))) {
      await choose(classPicker, cls);
      checkedClasses.add(cls);
      await activate(classPicker);
    }
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "hidden" });
  }
  assert.equal(races.length, 10);
  assert.equal(checkedClasses.size, 9);
}

for (const engine of [firefox, webkit]) {
  test(`${engine.name()} shows race and class icons in setup and New guide`, async () => {
    const touch = engine === webkit;
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({
        viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        hasTouch: touch, isMobile: touch, reducedMotion: "reduce",
      });
      const activate = locator => touch ? locator.tap() : locator.click();
      await page.goto(site);
      await activate(page.getByRole("button", { name: "Character", exact: true }));
      await checkEditor(page, activate);
      await activate(page.getByRole("button", { name: "Continue", exact: true }));
      await activate(page.getByRole("button", { name: "Create my first guide" }));
      await checkEditor(page, activate);
    } finally {
      await browser.close();
    }
  });
}
