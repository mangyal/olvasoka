// Nincs Google-kérés (docs/lists-json-specifikacio.md 7a/1. és 8.): az app futás közben semmilyen
// Google-domainre nem küld kérést. A látogató IP-címe így nem jut el a Google-höz; erre épül az
// Adatkezelési tájékoztató (jogi/adatkezeles.md), amelyben a Google már nem címzett.
//
// Mindkét környezetben (dev és prod), a repó helyi másolatán, saját statikus szerverrel:
//   - dev:  http://localhost:<port>/   (env.js: a localhost dev)
//   - prod: http://127.0.0.2:<port>/   (szintén a gép maga, de nem „helyi” név, ezért az env.js prodnak veszi)
// A lists.json a tesztek mintasnapshotja. Üres tárolóval (első betöltés, üdvözlő ablak), majd egy teljes
// Felolvasás kör a jutalomjátékig, egy Keresd meg! kör, a Haladás és a két jogi oldal.
//
// Minden kérést rögzít: Google-domainre egy sem mehet, és a saját szerveren kívül csak az Umami
// (statisztika) szerepelhet; azt a teszt letiltja, hogy ne számítson látogatásnak.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const ROOT = new URL('..', import.meta.url).pathname;
const LISTS = join(ROOT, 'test', 'fixtures', 'lists-json', 'app.json');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
  '.md': 'text/markdown; charset=utf-8',
};
/** A spec 7a/1. pontjának domainjei (és aldomainjeik). */
const GOOGLE = /(^|\.)(google\.com|googleapis\.com|gstatic\.com|googleusercontent\.com)$/;
const ALLOWED_EXTERNAL = new Set(['cloud.umami.is']);

let server, port, browser;
before(async () => {
  server = createServer(async (req, res) => {
    let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (p.endsWith('/')) p += 'index.html';
    try {
      const body = await readFile(p === '/lists.json' ? LISTS : join(ROOT, p));
      res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, '0.0.0.0', r));
  port = server.address().port;
  browser = await chromium.launch({ ...(process.env.CHROME && { executablePath: process.env.CHROME }) });
});
after(async () => { await browser?.close(); server?.close(); });

for (const [env, host] of [['dev', 'localhost'], ['prod', '127.0.0.2']]) {
  test(`${env}: első betöltés, egy teljes kör, Keresd meg!, Haladás és jogi oldalak alatt nincs Google-kérés`, async () => {
    const base = `http://${host}:${port}/`;
    const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
    const google = [], external = [], errors = [];
    ctx.on('request', (r) => {
      const h = new URL(r.url()).hostname;
      if (GOOGLE.test(h)) google.push(r.url());
      else if (h !== host && !ALLOWED_EXTERNAL.has(h)) external.push(r.url());
    });
    await ctx.route('https://cloud.umami.is/**', (r) => r.abort());
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      // első betöltés üres tárolóval: a nyitóoldal, onnan a Kipróbálom a bemutatóval, amit kihagy (docs/nyitooldal-specifikacio.md)
      await page.goto(base);
      await page.waitForURL((u) => u.pathname === '/bemutatkozas/');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.env || 'prod'), env, `a ${env} környezet fut`);
      await page.click('a[data-place="hero"]');
      await page.locator('.tour-bubble').waitFor({ state: 'visible' });
      await page.keyboard.press('Escape');
      await page.locator('#listNav .nav-item').first().waitFor();

      // egy teljes Felolvasás kör (kézi léptetés, 2 kártya), a jutalomválasztó, egy jutalomjáték, vissza
      await page.locator('#gap0').check();
      await page.locator('#flashIn').focus();
      await page.locator('#flashIn').press('Home');
      await page.locator('#countIn').fill('2');
      await page.locator('#countIn').press('Enter');
      await page.waitForFunction(() => !document.getElementById('startBtn').disabled, null, { timeout: 10000 });
      await page.locator('#startBtn').click();
      await page.waitForFunction(() => document.getElementById('itemText').textContent);
      await page.keyboard.press('Space');
      await page.keyboard.press('Space');
      await page.waitForFunction(() => document.getElementById('stage').dataset.mode === 'choose');
      await page.waitForTimeout(700);                        // a választó bemenetzára
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('Space');
      await page.waitForFunction(() => document.getElementById('stage').dataset.mode === 'reward');
      await page.waitForTimeout(500);
      await page.keyboard.press('Escape');
      await page.locator('#admin').waitFor({ state: 'visible' });

      // egy Keresd meg! kör kezdete (a rács is betölti a párokat és a betűkészletet)
      await page.locator('#tabFind').click();
      await page.waitForFunction(() => !document.getElementById('startBtn').disabled, null, { timeout: 10000 });
      await page.locator('#startBtn').click();
      await page.locator('#findGrid .card').first().waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#admin').waitFor({ state: 'visible' });

      // Haladás, a két jogi oldal és a nyitóoldal
      await page.goto(`${base}#haladas`);
      await page.waitForTimeout(500);
      for (const dir of ['impresszum', 'adatkezeles', 'bemutatkozas']) {
        await page.goto(`${base}${dir}/`);
        await page.locator('h1').waitFor();
      }
      await page.waitForTimeout(300);

      assert.deepEqual(google, [], 'Google-domainre nem mehet kérés');
      assert.deepEqual(external, [], 'a saját szerveren kívül csak az Umami');
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}
