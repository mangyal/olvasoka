// Adat-füstteszt (docs/lists-json-specifikacio.md 5.2/4. és 12. pont): egy új snapshot az appban.
//
// A „Listák importálása (dev)” workflow a dev kódfában futtatja: a friss dev.json-t a kódfa gyökerébe
// másolja lists.json-ként, és ezt a tesztet indítja (node --test e2e/lists-data.mjs). Hibánál nincs commit.
// A kódfát saját statikus szerver szolgálja ki; a service worker ki van kapcsolva.
//
// Ellenőrzi (üres tárolóval, első betöltés):
//   - nincs betöltési hiba (oldalhiba, konzolhiba, figyelmeztetés a szülői felületen),
//   - minden csomag megjelenik, a snapshot sorrendjében, a helyes kártyaszámmal (különböző kártyák),
//   - az alapból kijelölt csomagok = a default csomagok,
//   - egy Felolvasás kör elindul, és a kártyája az alapból kijelölt csomagokból jön.
//
// Helyben, más snapshottal: LISTS_JSON_FILE=<fájl> node --test e2e/lists-data.mjs

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { snapshotLists } from '../js/core/snapshot.js';
import { distinctItems } from '../js/core/items.js';

const ROOT = new URL('..', import.meta.url).pathname;
const FILE = process.env.LISTS_JSON_FILE || join(ROOT, 'lists.json');
const SNAP = JSON.parse(readFileSync(FILE, 'utf8'));
const { lists, preset } = snapshotLists(SNAP);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
  '.md': 'text/markdown; charset=utf-8',
};
let server, base, browser, page;
const problems = [];

before(async () => {
  server = createServer(async (req, res) => {
    let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (p.endsWith('/')) p += 'index.html';
    try {
      const body = await readFile(p === '/lists.json' ? FILE : join(ROOT, p));
      res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${server.address().port}/`;
  browser = await chromium.launch({ ...(process.env.CHROME && { executablePath: process.env.CHROME }) });
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
  // a statisztika nem megy ki; a súgó és a bemutató nem nyílik (különben semmi nincs tárolva: első betöltés)
  await ctx.route('https://cloud.umami.is/**', (r) => r.abort());
  await ctx.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem('olvasoka-dev', JSON.stringify({ v: 4, hideHelp: true })); sessionStorage.setItem('seeded', '1'); }
  });
  page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`oldalhiba: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`konzol: ${m.text()}`); });
  await page.goto(base);
  await page.locator('#listNav .nav-item').first().waitFor({ timeout: 15000 });
});
after(async () => { await browser?.close(); server?.close(); });

test(`adat: a snapshot (${SNAP.environment}, ${SNAP.generatedAt}) betöltődik, hiba nélkül`, async () => {
  assert.deepEqual(problems, []);
  const warnings = await page.locator('#warnings .warn-item').allTextContents();
  assert.deepEqual(warnings, [], 'nincs figyelmeztetés a szülői felületen');
});

test('adat: minden csomag megjelenik, a snapshot sorrendjében, a helyes kártyaszámmal', async () => {
  const shown = await page.locator('#listNav .nav-item').evaluateAll((bs) => bs.map((b) => [
    b.querySelector('.nav-name').textContent, Number(b.querySelector('.nav-count').textContent),
  ]));
  assert.equal(lists.length, SNAP.packs.length, 'az app minden csomagot betölt');
  assert.deepEqual(shown, lists.map((l) => [l.name, distinctItems(l.items).length]));
});

test('adat: az alapból kijelölt csomagok = a default csomagok', async () => {
  const sel = await page.locator('#listNav .nav-item').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-checked') === 'true'));
  assert.deepEqual(sel, lists.map((l) => preset.includes(l.id)));
  assert.ok(sel.some(Boolean), 'van alapból kijelölt csomag');
});

test('adat: egy Felolvasás kör elindul az alapból kijelölt csomagokkal', async () => {
  const allowed = new Set(lists.filter((l) => preset.includes(l.id)).flatMap((l) => l.items));
  await page.waitForFunction(() => !document.getElementById('startBtn').disabled, null, { timeout: 15000 });
  await page.locator('#startBtn').click();
  await page.locator('#stage').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.getElementById('itemText').textContent);
  const card = await page.locator('#itemText').textContent();
  assert.ok(allowed.has(card), `a kártya („${card}”) az alapból kijelölt csomagokból jön`);
  assert.deepEqual(problems, []);
});
