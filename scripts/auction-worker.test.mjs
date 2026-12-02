// npm run build && node --test scripts/auction-worker.test.mjs
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { firefox } from "playwright";
import { preview } from "vite";

let server, browser, workerAsset, character;
before(async () => {
  const catalog = new URL("../public/data/forever/", import.meta.url);
  const json = async file => JSON.parse(await readFile(new URL(file, catalog), "utf8"));
  const ids = [7825, 94227];
  const quests = (await json("quests.json")).filter(q => ids.includes(q.id));
  const cloth = quests.find(q => q.id === 7825);
  const writ = quests.find(q => q.id === 94227);
  const { zone, x, y } = writ.end.locations[0];
  character = { source: "addon", race: 6, class: 1, level: 60, xp: 0, zone, x, y,
    bagItems: { 14047: 20, [writ.requiredWrit]: 1 }, moneyCopper: 1000,
    questsDone: cloth.preAny, questLog: [], professions: [], reputations: [[81,2950], [76,3100], [2587,2925]].map(([id,value]) =>
      ({ id, value, name: "Standing", standing: value < 3000 ? 4 : 5, min: 0, max: 6000 })) };
  const overrides = new Map([["quests.json", quests], ["repeatables.json", (await json("repeatables.json")).filter(q => ids.includes(q.id))],
    ["dungeons.json", []], ["mobReputation.json", []]]);
  server = await preview({ preview: { host: "127.0.0.1", port: 0 }, plugins: [{ name: "real-writ-fixture", configurePreviewServer(s) {
    s.middlewares.use("/writ-profile", (req, res) => {
      const file = req.url.slice(1).split("?")[0];
      if (overrides.has(file)) {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(overrides.get(file)));
      } else {
        res.writeHead(302, { Location: "/data/forever/" + file });
        res.end();
      }
    });
  } }] });
  browser = await firefox.launch();
  workerAsset = (await readdir(new URL("../dist/assets/", import.meta.url))).find(name => /^planner\.worker-.*\.js$/.test(name));
  assert.ok(workerAsset);
});
after(async () => { await browser?.close(); await server?.close(); });

test("compiled search retains and upgrades the independently supported Thunder Bluff goal in either arrival order", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(server.resolvedUrls.local[0]);
  async function search(goals) {
    return page.evaluate(({ workerAsset, character, goals }) => new Promise((resolve, reject) => {
      const worker = new Worker(new URL("assets/" + workerAsset, document.baseURI), { type: "module" });
      const history = [];
      let header;
      const stop = (error) => { worker.terminate(); clearTimeout(limit); error ? reject(error) : resolve(history); };
      const limit = setTimeout(() => stop(new Error("Worker did not finish its deterministic variations")), 30000);
      worker.onerror = e => stop(new Error(e.message));
      worker.onmessage = ({ data }) => {
        if (data.type === "error") return stop(new Error(data.message));
        if (data.type === "candidate") { header = data.score; return; }
        if (data.type === "initial" || header) {
          const score = header ?? data.score;
          const guide = header ? data : data.guide;
          header = undefined;
          const floor = guide.summary.reputations.find(r => r.factionId === 81).auctionIndependentFloor;
          history.push({ floor, planned: score.reputationDeficits, conditional: score.auctionDeficits, minutes: score.minutes });
        } else if (data.type === "stats" && data.runs >= 12) stop();
      };
      worker.postMessage({ type: "start", initial: true, lane: 0, seed: 1,
        dataRoot: new URL("writ-profile", document.baseURI).href, request: { character,
          preferences: { targetLevel: 60, excludedZones: [], preferredZones: [], professions: [], dungeons: [], mandatoryDungeons: [],
            includeClassQuests: true, reputationGoals: goals.map(factionId => ({ factionId, target: "friendly" })) } } });
    }), { workerAsset, character, goals });
  }
  const fromSupported = await search([81, 2587, 76]);
  assert.ok(fromSupported.every(r => r.floor === 3000));
  const fromAuction = await search([2587, 81, 76]);
  assert.equal(fromAuction[0].floor, 2950);
  const winner = fromAuction.at(-1);
  assert.equal(winner.floor, 3000);
  assert.ok(winner.minutes > fromAuction[0].minutes, "The slower candidate secures Thunder Bluff before auction");
  assert.deepEqual(winner.planned, { 76: 0, 81: 0, 2587: 0 });
  assert.deepEqual(winner.conditional, { 2587: 75 });
});
