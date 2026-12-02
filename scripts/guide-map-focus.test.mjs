// npm run build && npx playwright install firefox && node scripts/guide-map-focus.test.mjs
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { firefox } from "playwright";
import { preview } from "vite";

let server, browser, guide;

test("route replay separates base fares and purchases from quest income", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const steps = [
    { ...guide.steps[0], kind: "fly", title: "Fly to Grom'gol", fareCopper: 630 },
    { ...guide.steps[1], title: "Buy Thunder Ale", vendorCopper: 50 },
    { ...guide.steps[2], kind: "collect", title: "Buy Frost Oil at the auction house" },
    { ...guide.steps[3], kind: "fly", title: "Flight from an older guide" },
  ];
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), { ...guide, steps });
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + guide.id);
  await page.getByRole("tab", { name: "Replay" }).click();
  const expenses = page.locator(".replay-expenses");
  const toggle = expenses.locator("summary");
  await toggle.waitFor();
  assert.match(await toggle.innerText(), /6s 80c/);
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expenses.getByText("Flight base fares").waitFor();
  assert.deepEqual(await expenses.locator("dd").allTextContents(), ["6s 30c","50c","1","1"]);
  await page.getByText(/6s 30c in known costs so far/).waitFor();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByText(/6s 80c in known costs so far/).waitFor();
});
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await firefox.launch();
  const steps = [
    { id: "start", kind: "accept", title: "Report to Kargath", zone: 3, zoneName: "Badlands", x: 2.9, y: 45.6 },
    { id: "camp", kind: "collect", title: "Collect Singing Blue Crystals", zone: 33, zoneName: "Stranglethorn Vale", x: 41.55, y: 43.48 },
    { id: "finish", kind: "turnin", title: "Return to Booty Bay", zone: 33, zoneName: "Stranglethorn Vale", x: 27.1, y: 77.4 },
    { id: "note", kind: "note", title: "Route note", zone: 0, zoneName: "" },
  ];
  guide = { id: "map-focus", format: "questrelay", version: 1, edition: "forever", name: "Map focus test",
    createdAt: "2026-01-01T00:00:00Z", steps,
    character: { name: "Test warrior", source: "manual", race: 6, class: 1, level: 46, xp: 0,
      questsDone: [], questLog: [], professions: [] },
    preferences: { targetLevel: 47, excludedZones: [], preferredZones: [], professions: [], dungeons: [], reputationGoals: [] },
    summary: { startLevel: 46, targetLevel: 47, reachedLevel: 46, totalXp: 0, questCount: 1, stepCount: steps.length,
      estimatedMinutes: 15, zones: [], dungeons: 0, classQuests: 0, professions: [], reputations: [], levelCurve: [],
      xpBreakdown: { quests: 0, mobs: 0, dungeons: 0, exploration: 0 } } };
});
after(async () => { await browser?.close(); await server?.close(); });

async function openGuide(context) {
  const page = context ? await context.newPage() : await browser.newPage({ reducedMotion: "reduce" });
  await page.addInitScript(guide => localStorage.setItem("questrelay.v1.guides", JSON.stringify([guide])), guide);
  await page.goto(`${server.resolvedUrls.local[0]}#/guide/${guide.id}`);
  await page.getByRole("heading", { name: guide.name }).waitFor();
  return page;
}

test("a saved farm shows its opening standing and target when another character is synced", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, character: { ...guide.character, source: "addon", realm: "Ember",
    reputations: [{ id: 21, name: "Booty Bay", min: 3000, max: 9000, standing: 5, value: 8995 }] },
    steps: [{ ...guide.steps[0], kind: "reputation", title: "Farm Booty Bay reputation",
      reputationTarget: { faction: 21, name: "Booty Bay", points: 9000 } }] };
  await page.addInitScript(g => {
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([g]));
    localStorage.setItem("questrelay.v1.active", JSON.stringify(g.id));
    localStorage.setItem("questrelay.v1.profile", JSON.stringify({ ...g.character, realm: "Ash",
      reputations: [{ ...g.character.reputations[0], value: 3000 }] }));
  }, saved);
  for (const view of ["guide/" + saved.id, "dashboard"]) {
    await page.goto(server.resolvedUrls.local[0] + "#/" + view);
    await page.getByText(/Booty Bay · At guide start Friendly 5,995 · Target Honored · 5 rep needed at start/).waitFor({timeout: 5000});
    if (view.startsWith("guide/")) {
      await page.getByRole("tab", { name: /^Steps/ }).click();
      await page.getByRole("button", { name: /Current step.*5 rep needed at start/i }).waitFor({timeout: 5000});
    }
  }
});

test("an exact quest search explains a closed Hammerfall pickup from the guide's starting log", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, character: { ...guide.character, source: "addon",
    questLog: [{ questId: 677, title: "Call to Arms" }] },
    steps: [{ ...guide.steps[0], title: "Collect 676 supplies" }] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const search = page.getByPlaceholder("Find a step or quest…");
  for (const query of ["The Hammer May Fall", "676", "#676"]) {
    await search.fill(query);
    const result = page.getByRole("region", { name: "Quest catalog matches" });
    await result.waitFor({ timeout: 3000 });
    assert.match(await result.innerText(), /The Hammer May Fall/);
    assert.match(await result.innerText(), /Call to Arms \(#677\) was already in the quest log/i);
    assert.match(await result.innerText(), /Quest giver · Tallow · Hillsbrad Foothills \(61\.9, 19\.6\)/);
    assert.match(await result.innerText(), /Turn-in · Drum Fel · Arathi Highlands \(74\.2, 33\.9\)/);
    assert.equal(await page.getByRole("button", { name: "Collect 676 supplies", exact: true }).count(), 0);
  }
  await search.fill("#339");
  await page.getByText(/The Green Hills of Stranglethorn \(#338\) must be in your quest log/).waitFor();
  await page.getByRole("button", { name: "Travel", exact: true }).click();
  assert.equal(await page.getByRole("region", { name: "Quest catalog matches" }).count(), 0);
});

test("quest search finds shared objectives and the dungeon run that earns the quest reward", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, steps: [
    { ...guide.steps[0], kind: "collect", title: "Collect supplies", questId: 4449, questName: "Caught!",
      objectiveRefs: [{questId:4449,index:2,name:"Silk Cloth"},{questId:617,index:1,name:"Akiris Reed"}] },
    { ...guide.steps[1], kind: "dungeon", title: "Run Razorfen Kraul", dungeonId:491,
      questRewards:[{ id:79360,name:"Elemental Aid",xp:100,money:0 }] },
    { ...guide.steps[0], id:"walk", title:"Walk to the inn", kind:"travel" },
  ] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
  await page.getByRole("tab", {name:/^Steps/}).click();
  const rows = page.getByRole("region", {name:"Route steps"});
  const search = page.getByPlaceholder("Find a step or quest…");
  await page.getByRole("button", {name:"Quests",exact:true}).click();
  await rows.getByText("Run Razorfen Kraul", {exact:true}).waitFor({timeout:5000});
  assert.equal(await rows.getByText("Walk to the inn", {exact:true}).count(), 0);
  for (const lookup of ["Akiris by the Bundle", "Silk Cloth", "#617", "Caught!"]) {
    await search.fill(lookup);
    await rows.getByText("Collect supplies", {exact:true}).waitFor();
    assert.equal(await rows.getByText("Run Razorfen Kraul", {exact:true}).count(), 0);
  }
  await search.fill("Elemental Aid");
  await rows.getByRole("button", {name:"Run Razorfen Kraul",exact:true}).click();
});

for (const width of [1440, 760]) {
  test(`opening Steps resumes a long guide and Current step returns keyboard focus at ${width}px`, async t => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    t.after(() => page.close());
    const steps = Array.from({ length: 240 }, (_, i) => ({
      ...guide.steps[i % 3], id: String(i), title: `Route objective ${i + 1}`,
    }));
    const route = { ...guide, steps, summary: { ...guide.summary, stepCount: steps.length } };
    const progress = { guideId: route.id, currentStepId: "179", completed: steps.slice(0, 179).map(s => s.id),
      level: 46, xp: 0, source: "addon", updatedAt: route.createdAt };
    await page.addInitScript(({ route, progress }) => {
      localStorage.setItem("questrelay.v1.guides", JSON.stringify([route]));
      localStorage.setItem("questrelay.v1.progress", JSON.stringify({ [route.id]: progress }));
    }, { route, progress });
    await page.goto(server.resolvedUrls.local[0] + "#/guide/" + route.id);
    const tab = page.getByRole("tab", { name: /^Steps/ });
    await tab.click();
    const rows = page.getByRole("region", { name: "Route steps" });
    const current = rows.getByRole("button", { name: "Route objective 180", exact: true });
    const visibleInList = () => current.evaluate(button => {
      const bounds = button.closest(".step-scroll").getBoundingClientRect();
      const target = button.getBoundingClientRect();
      return target.top >= bounds.top && target.bottom <= bounds.bottom;
    });
    assert.ok(await visibleInList(), "resuming should reveal the stored step inside its scroll pane");
    assert.ok(await tab.evaluate(button => button === document.activeElement), "opening the tab keeps keyboard focus");
    await rows.evaluate(list => { list.scrollTop = 0; });
    assert.equal(await visibleInList(), false);
    const banner = page.getByRole("button", { name: /Current step.*Route objective 180/ });
    await banner.focus();
    await banner.press("Enter");
    assert.ok(await visibleInList());
    assert.ok(await current.evaluate(button => button === document.activeElement));
    assert.deepEqual(await page.evaluate(id => JSON.parse(localStorage.getItem("questrelay.v1.progress"))[id], route.id), progress);
  });
}

test("neutral goals and legacy negative starting standings use the actual route gain", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, character: { ...guide.character, reputations: [
    { id: 87, name: "Bloodsail Buccaneers", standing: 3, value: -3000, min: -3000, max: 0 },
  ] }, summary: { ...guide.summary, reputations: [
    { factionId: 87, name: "Bloodsail Buccaneers", earned: -750, standing: "unfriendly", target: "neutral", targetPoints: 0, reached: false },
    { factionId: 21, name: "Booty Bay", startingPoints: -1000, earned: 0, standing: "neutral", target: "neutral", targetPoints: 0, reached: true },
  ] } };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(`${server.resolvedUrls.local[0]}#/guide/${saved.id}`);
  await page.getByRole("tab", { name: "Insights" }).click();
  const bloodsail = page.locator(".reputation-result").filter({ hasText: "Bloodsail Buccaneers" });
  await bloodsail.waitFor();
  assert.equal(await bloodsail.getByRole("progressbar").getAttribute("aria-valuenow"), "75");
  assert.match(await bloodsail.innerText(), /750 rep short/);
  const bootyBay = page.locator(".reputation-result").filter({ hasText: "Booty Bay" });
  assert.equal(await bootyBay.getByRole("progressbar").getAttribute("aria-valuenow"), "100");
  assert.match(await bootyBay.innerText(), /1,000 rep gained/);
  await page.getByRole("button", { name: "Regenerate", exact: true }).click();
  await page.getByRole("tab", { name: /Reputation/ }).click();
  const picker = page.getByRole("combobox", { name: "Booty Bay target", exact: true });
  await picker.selectOption("neutral");
  assert.equal(await picker.inputValue(), "neutral");
});

test("Show on map opens the selected replay waypoint with its guide step number", async () => {
  const page = await openGuide();
  try {
    await page.getByRole("tab", { name: "Replay" }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Show on map" }).click();
    const map = page.locator("svg.world-map");
    assert.equal(await map.getAttribute("aria-label"), "Map of Stranglethorn Vale");
    assert.equal(await map.locator(".map-pin.active text").textContent(), "2");
    await page.getByRole("tab", { name: "Overview" }).click();
    await page.getByRole("button", { name: "Show on map" }).click();
    assert.equal(await map.getAttribute("aria-label"), "Map of Badlands");
    assert.equal(await map.locator(".map-pin.active text").textContent(), "1");
    await page.getByRole("tab", { name: "Overview" }).click();
    await page.getByRole("tab", { name: "Map", exact: true }).click();
    assert.equal(await map.getAttribute("aria-label"), "Route map of Azeroth");
  } finally { await page.close(); }
});

test("replay separates the flight arrival from ground travel to the quest", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const route = { ...guide, steps: [
    { ...guide.steps[0], kind: "fly", title: "Fly to Gadgetzan", time: 9.303, landingWalkMinutes: 4.375,
      journeyDestination: { zone: 440, x: 72.79, y: 45.34 } },
    { ...guide.steps[1], title: "Find OOX-17/TN!", zone: 440, x: 72.79, y: 45.34, time: 52.398 },
    { ...guide.steps[2], title: "Speak to the flight master", time: 53, travelMinutes: 0.3 },
    { ...guide.steps[0], id: "old-flight", kind: "fly", title: "Older flight", time: 68,
      arrival: { zone: 440, x: 51.62, y: 25.52 }, journeyDestination: { zone: 440, x: 72.79, y: 45.34 } },
  ] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), route);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + guide.id);
  await page.getByRole("tab", { name: "Replay" }).click();
  const card = page.locator(".replay-current");
  await card.getByText(/at 5m/).waitFor();
  assert.equal(await card.getByText(/ground travel/).count(), 0);
  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.click();
  await card.getByText(/at 52m.*4m ground travel/).waitFor({ timeout: 4000 });
  await next.click();
  await card.getByText(/18s ground travel/).waitFor();
  await next.click();
  await card.getByText(/journey ends at 1h 8m/).waitFor();
});

test("the Steps map follows completed steps and leaves a replay preview when returning to the list", async t => {
  const page = await openGuide();
  t.after(() => page.close());
  const stepsTab = page.getByRole("tab", { name: /^Steps/ });
  const rows = page.getByRole("region", { name: "Route steps" });
  await stepsTab.click();
  await rows.getByRole("button", { name: guide.steps[1].title, exact: true }).click();
  await page.getByRole("img", { name: "Map of Stranglethorn Vale" }).waitFor();
  await rows.getByRole("button", { name: `Mark ${guide.steps[1].title} done`, exact: true }).click();
  await page.getByRole("button", { name: /Current step.*Report to Kargath/ }).waitFor();
  await page.getByRole("img", { name: "Map of Badlands" }).waitFor({ timeout: 5000 });
  await page.getByRole("tab", { name: "Replay" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Show on map" }).click();
  await page.getByRole("img", { name: "Map of Stranglethorn Vale" }).waitFor();
  await stepsTab.click();
  await page.getByRole("img", { name: "Map of Badlands" }).waitFor({ timeout: 5000 });
});

test("reward cards use the guide character's race and label conditional standing at hand-in", async t => {
  for (const [race, faction] of [[95, "High Order"], [96, "Windshapers"]]) {
    const page = await browser.newPage();
    t.after(() => page.close());
    const saved = { ...guide, character: { ...guide.character, race }, steps: [
      { ...guide.steps[0], kind: "turnin", questId: 96996, title: "Turn in: Your First Riding Galestrider" },
      { ...guide.steps[1], kind: "dungeon", title: "Recorded rewards", questRewards: [
        { id: 96996, name: "Your First Riding Galestrider", xp: 0, money: 0 },
        { id: 10, name: "The Scrimshank Redemption", xp: 1400, money: 6600 },
      ] },
    ] };
    await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
    await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
    await page.getByRole("tab", { name: /^Steps/ }).click();
    const rewards = page.getByRole("region", { name: "Selected quest rewards" });
    const amounts = rewards.locator(".quest-reward-stats small");
    await amounts.first().waitFor();
    assert.deepEqual(await amounts.allTextContents(), [`+25 ${faction}`]);
    await page.getByRole("region", { name: "Route steps" }).getByRole("button", { name: "Recorded rewards", exact: true }).click();
    const picker = rewards.getByRole("combobox", { name: "Quest rewards for" });
    await picker.selectOption("10");
    await rewards.getByText("+50 Steamwheedle Cartel (if below Revered at hand-in)", { exact: true }).waitFor();
    assert.ok((await amounts.allTextContents()).includes("+100 Gadgetzan"));
    await picker.selectOption("96996");
    assert.deepEqual(await amounts.allTextContents(), [`+25 ${faction}`]);
  }
});

test("Old Fire-Eye shows whole-point ranges for allied shares and its exact Earthen Ring payout", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, character: { ...guide.character, race: 5, class: 2, level: 26 },
    steps: [{ ...guide.steps[0], kind: "turnin", questId: 95140, questName: "Old Fire-Eye", title: "Turn in: Old Fire-Eye" }] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const rows = page.getByRole("region", { name: "Selected quest rewards" }).locator(".quest-reward-stats small");
  await rows.first().waitFor();
  assert.deepEqual(await rows.allTextContents(), [
    "+56–57 Horde (if below Revered at hand-in)", "+168–169 Undercity", "+112–113 Orgrimmar",
    "+56–57 Thunder Bluff", "+56–57 Darkspear Trolls", "+150 Earthen Ring",
  ]);
});

test("a saved Diplomat rank shows the adjusted Scrimshank payout and the cartel's standing limit", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, character: { ...guide.character, race: 6, source: "addon", diplomatRank: 5 },
    steps: [{ ...guide.steps[0], kind: "turnin", questId: 10, questName: "The Scrimshank Redemption", title: "Turn in: The Scrimshank Redemption" }] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const card = page.getByRole("region", { name: "Selected quest rewards" });
  await card.getByText("Reputation · Diplomat +10%", { exact: true }).waitFor();
  const payouts = await card.locator(".quest-reward-stats small").allTextContents();
  assert.ok(payouts.includes("+110 Gadgetzan"));
  assert.ok(payouts.includes("+55 Steamwheedle Cartel (if below Revered at hand-in)"));
});

test("shared quest rewards show each quest, its recorded payout, and guaranteed versus choice items", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, steps: [
    { ...guide.steps[0], kind: "collect", title: "Collect supplies", questId: 4449, questName: "Caught!",
      objectiveRefs: [{ questId: 4449, index: 2, name: "Silk Cloth" }, { questId: 617, index: 1, name: "Akiris Reed" }] },
    { ...guide.steps[1], kind: "dungeon", title: "Run the dungeon", questRewards: [
      { id: 55, name: "Morbent Fel", xp: 123, money: 7500 },
      { id: 799999, name: "Archived quest", xp: 0, money: -5000 },
    ] },
  ] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const rewards = page.getByRole("region", { name: "Selected quest rewards" });
  const picker = rewards.getByRole("combobox", { name: "Quest rewards for" });
  await picker.selectOption({ label: "Akiris by the Bundle" }, { timeout: 5000 });
  await rewards.getByText("Scorching Sash", { exact: true }).waitFor();
  await page.getByRole("region", { name: "Route steps" }).getByRole("button", { name: "Run the dungeon", exact: true }).click();
  await rewards.getByText("123", { exact: true }).waitFor();
  await rewards.getByText("75s", { exact: true }).waitFor();
  await rewards.getByRole("group", { name: "Guaranteed items" }).getByText("Torch of Holy Flame").waitFor();
  await rewards.getByRole("group", { name: "Choose one" }).getByText("Sparkmetal Coif").waitFor();
  await picker.selectOption({ label: "Archived quest" });
  await rewards.getByText("0", { exact: true }).waitFor();
  await rewards.getByText("-50s", { exact: true }).waitFor();
  assert.equal(await rewards.getByText("No item rewards.", { exact: true }).count(), 0);
});

test("a capped character sees zero upcoming quest XP and can inspect an earlier completed payout", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const route = { ...guide, steps: [
    { ...guide.steps[0], kind: "turnin", questId: 617, title: "Earlier hand-in", level: 49, xp: 123 },
    { ...guide.steps[1], kind: "dungeon", title: "Upcoming dungeon", level: 50,
      questRewards: [{ id: 55, name: "Morbent Fel", xp: 2500, money: 0 }] },
  ] };
  await page.addInitScript(route => {
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([route]));
    localStorage.setItem("questrelay.v1.progress", JSON.stringify({ [route.id]: { guideId: route.id,
      completed: ["start"], currentStepId: "camp", level: 60, xp: 0, updatedAt: route.createdAt, source: "addon" } }));
  }, route);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + route.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const rewards = page.getByRole("region", { name: "Selected quest rewards" });
  await rewards.getByText("0", { exact: true }).waitFor({ timeout: 5000 });
  await page.getByRole("region", { name: "Route steps" }).getByRole("button", { name: "Earlier hand-in", exact: true }).click();
  await rewards.getByText("123", { exact: true }).waitFor();
});

test("selecting another step in a zoomed zone brings its pin into view at the same zoom", async () => {
  const page = await openGuide();
  try {
    await page.getByRole("tab", { name: /^Steps/ }).click();
    await page.getByRole("button", { name: guide.steps[1].title, exact: true }).click();
    const map = page.getByRole("img", { name: "Map of Stranglethorn Vale" });
    await map.waitFor();
    for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: guide.steps[2].title, exact: true }).click();
    const pinVisible = () => {
      const svg = document.querySelector("svg.world-map");
      const pin = svg.querySelector(".map-pin.active");
      const point = pin.transform.baseVal.getItem(0).matrix;
      const r = svg.viewBox.baseVal;
      return point.e >= r.x && point.e <= r.x + r.width && point.f >= r.y && point.f <= r.y + r.height;
    };
    assert.ok(await page.evaluate(pinVisible), "Selected step is outside the zoomed map");
    assert.equal(await page.locator(".map-zoom-level").textContent(), "400%");
  } finally { await page.close(); }
});

test("a regenerated guide with the same number of steps opens replay at its own start", async () => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  try {
    const page = await openGuide(context);
    await page.getByRole("tab", { name: "Replay" }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    const cursor = page.getByRole("slider", { name: "Route step" });
    assert.equal(await cursor.inputValue(), "1");
    const writer = await page.context().newPage();
    await writer.goto(server.resolvedUrls.local[0]);
    const storeGuide = g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g]));
    const renamed = { ...guide, name: "Renamed route" };
    await writer.evaluate(storeGuide, renamed);
    await page.getByRole("heading", { name: renamed.name }).waitFor();
    assert.equal(await cursor.inputValue(), "1");
    const regenerated = { ...renamed, name: "Regenerated route", routeRevision: "replacement", steps: [...guide.steps].reverse() };
    await writer.evaluate(storeGuide, regenerated);
    await page.getByRole("heading", { name: regenerated.name }).waitFor();
    assert.equal(await cursor.inputValue(), "0");
    assert.match(await page.locator(".replay-current").innerText(), /Route note/);
  } finally { await context.close(); }
});
