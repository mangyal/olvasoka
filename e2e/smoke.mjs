// Kiadás utáni füstteszt az élő oldalon (headless Chrome). A deploy workflow futtatja minden kiadás
// után; helyben: BASE_URL=https://mangyal.github.io/olvasoka/ node --test e2e/smoke.mjs
//
// Ellenőrzi:
//   - a / az éles oldal: nincs DEV címke, van verziószám
//   - a /dev és a /dev/ is a dev oldalra visz: DEV címke és verziószám
//   - a /dev akkor is a dev oldalra visz, ha az éles service worker már telepítve van (v1.0.1 hiba)
//   - a dev verziója ≥ az élesé (a +N utótag nélkül; ha kisebb: egy hotfix után a main-t nem
//     olvasztották vissza a dev-be)
//   - a keresők a dev oldalait nem indexelhetik (noindex), az éles oldalait igen
//   - friss böngészőben a / a nyitóoldalra visz (docs/nyitooldal-specifikacio.md), ha a kiadásban már van nyitóoldal
//
// Az app címét a verzióellenőrzések `?indulas=app`-pal nyitják meg (mint a telepített app): friss böngészőben
// a sima cím a nyitóoldalra irányítana. A régi (nyitóoldal nélküli) kód a paramétert figyelmen kívül hagyja.
//
// EXPECT_PROD / EXPECT_DEV (opcionális): a frissen kiadott verziók. Ha meg vannak adva, a teszt
// addig vár (legfeljebb WAIT_S mp), amíg az oldal ezeket mutatja – a GitHub Pages gyorsítótára
// a kiadás után néhány percig még a régi fájlokat adhatja.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = new URL(process.env.BASE_URL || 'https://mangyal.github.io/olvasoka/');
const WAIT_MS = Number(process.env.WAIT_S || 300) * 1000;
const EXPECT = { prod: process.env.EXPECT_PROD || '', dev: process.env.EXPECT_DEV || '' };
// a dev címkéjén utótag is lehet: a ki nem adott commitok száma (pl. v1.0.2+5)
const LABEL = /^(DEV · )?v(\d+\.\d+\.\d+(?:\+\d+)?)$/;

const url = (p) => new URL(p, BASE).href;
const DEV_NO_SLASH = BASE.pathname.replace(/\/$/, '') + '/dev'; // /olvasoka/dev

let browser;
// CHROME / CHROME_ARGS: helyi futtatáshoz (saját Chrome, pl. önaláírt tanúsítványú tesztszerver)
before(async () => {
  browser = await chromium.launch({
    ...(process.env.CHROME && { executablePath: process.env.CHROME }),
    args: (process.env.CHROME_ARGS || '').split(' ').filter(Boolean),
  });
});
after(async () => { await browser?.close(); });

// Az élő oldalon fut: a statisztikát (Umami) letiltjuk, hogy a füstteszt ne számítson látogatásnak.
async function newContext() {
  const ctx = await browser.newContext();
  await ctx.route('https://cloud.umami.is/**', (r) => r.abort());
  return ctx;
}

/** Az app címe átirányítás nélkül (docs/nyitooldal-specifikacio.md, 3.1). */
const APP = '?indulas=app';

/** Megnyitja a címet friss böngészőben (service worker és tároló nélkül), és kiolvassa a fejlécet. */
async function open(path, { page } = {}) {
  const own = !page;
  page ??= await (await newContext()).newPage();
  try {
    await page.goto(url(path + APP), { waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('appVersion')?.textContent, null, { timeout: 15000 });
    const label = (await page.textContent('#appVersion')).trim();
    const m = label.match(LABEL);
    return {
      url: new URL(page.url()).pathname,
      label,
      dev: (await page.evaluate(() => document.documentElement.dataset.env)) === 'dev',
      version: m?.[2] || '',
      badge: !!m?.[1],
    };
  } finally {
    if (own) await page.context().close();
  }
}

/** Addig nyitja újra, amíg a várt verzió meg nem jelenik (CDN gyorsítótár), vagy le nem jár az idő. */
async function openExpecting(path, want) {
  const until = Date.now() + (want ? WAIT_MS : 0);
  for (;;) {
    const r = await open(path);
    if (!want || r.version === want || Date.now() > until) return r;
    console.log(`  ${path}: még ${r.version || '?'} látszik, várt ${want} – újrapróbálás 20 mp múlva`);
    await new Promise((res) => setTimeout(res, 20000));
  }
}

const cmp = (a, b) => {
  const num = (v) => v.split('+')[0].split('.').map(Number);
  const x = num(a), y = num(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

const seen = {};

test('éles (/): nincs DEV címke, van verziószám', async () => {
  const r = await openExpecting(BASE.pathname, EXPECT.prod);
  assert.equal(r.url, BASE.pathname, 'nem maradt az éles címen');
  assert.equal(r.dev, false, 'az éles oldal dev-nek jelöli magát');
  assert.equal(r.badge, false, `DEV címke az éles oldalon: „${r.label}”`);
  assert.match(r.label, LABEL, `nincs érvényes verziószám: „${r.label}”`);
  if (EXPECT.prod) assert.equal(r.version, EXPECT.prod, 'az éles nem a most kiadott verziót mutatja');
  seen.prod = r.version;
});

test('dev (/dev/): DEV címke és verziószám', async () => {
  const r = await openExpecting('dev/', EXPECT.dev);
  assert.equal(r.url, DEV_NO_SLASH + '/');
  assert.equal(r.dev, true, 'a /dev/ nem a dev oldal');
  assert.equal(r.badge, true, `nincs DEV címke: „${r.label}”`);
  assert.match(r.label, LABEL, `nincs érvényes verziószám: „${r.label}”`);
  if (EXPECT.dev) assert.equal(r.version, EXPECT.dev, 'a dev nem a most kiadott verziót mutatja');
  seen.dev = r.version;
});

test('dev (/dev, perjel nélkül): a dev oldalra visz', async () => {
  const r = await open(DEV_NO_SLASH);
  assert.equal(r.url, DEV_NO_SLASH + '/', 'nem irányított át a /dev/-re');
  assert.equal(r.dev, true);
  assert.equal(r.badge, true, `nincs DEV címke: „${r.label}”`);
  assert.match(r.label, LABEL);
});

test('dev (/dev, perjel nélkül) telepített éles service workerrel is a dev oldalra visz', async () => {
  const ctx = await newContext();
  const page = await ctx.newPage();
  try {
    await page.goto(url(BASE.pathname + APP));
    // az éles service worker települ és átveszi az oldalt (skipWaiting + clients.claim)
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 30000 });
    const r = await open(DEV_NO_SLASH, { page });
    assert.equal(r.url, DEV_NO_SLASH + '/', 'nem irányított át a /dev/-re');
    assert.equal(r.badge, true, `az éles service worker az éles oldalt adta: „${r.label}”`);
  } finally {
    await ctx.close();
  }
});

test('a dev verziója ≥ az élesé', () => {
  assert.ok(seen.prod && seen.dev, 'az előző tesztek nem olvasták ki mindkét verziót');
  assert.ok(cmp(seen.dev, seen.prod) >= 0,
    `a dev (${seen.dev}) régebbi, mint az éles (${seen.prod}): olvaszd vissza a main-t a dev-be`);
});

// Jogi oldalak (docs/jogi-szovegek-specifikacio.md): a dev-en kötelezők; az élesen akkor, ha a kiadás már
// tartalmazza őket (amíg nem: kihagyva). A szöveg a jogi/*.md-ből töltődik be.
for (const [dir, h1] of [['impresszum', 'Impresszum'], ['adatkezeles', 'Adatkezelési tájékoztató']]) {
  for (const env of ['dev', 'prod']) {
    test(`jogi oldal (${env}): /${env === 'dev' ? 'dev/' : ''}${dir}/ betölt, a szöveg megjelenik`, async (t) => {
      const ctx = await newContext();
      const page = await ctx.newPage();
      try {
        // A GitHub Pages a füstteszt sűrű kéréseire percekig 429-et adhat (a futó gépnek szól, nem az oldal hibája).
        // Ilyenkor újrapróbál, és ha még mindig 429, a teszt kimarad (nem piros), hogy a kiadás címkézése ne álljon meg.
        let res;
        for (let n = 0; ; n++) {
          res = await page.goto(url(`${env === 'dev' ? 'dev/' : ''}${dir}/`), { waitUntil: 'load' });
          if (!(res?.status() === 429 || res?.status() >= 500) || n >= 3) break;
          console.log(`  ${dir} (${env}): HTTP ${res.status()}, újrapróbálás 20 mp múlva`);
          await new Promise((r) => setTimeout(r, 20000));
        }
        if (res?.status() === 429) { t.skip('a GitHub Pages 429-et ad (túl sok kérés), nem ellenőrizhető'); return; }
        if (env === 'prod' && res?.status() === 404) { t.skip('az éles kiadásban még nincs jogi oldal'); return; }
        assert.equal(res?.status(), 200);
        await page.waitForFunction(() => !document.getElementById('jogi')?.hasAttribute('aria-busy'), null, { timeout: 15000 });
        assert.equal((await page.textContent('#jogi h1')).trim(), h1);
        assert.ok(await page.locator('#jogi h2, #jogi li').count() > 0, 'a Markdown szöveg nem jelent meg');
        assert.equal(await page.locator('.jogi-error').isVisible(), false, 'betöltési hiba látszik');
      } finally {
        await ctx.close();
      }
    });
  }
}

// Nincs Google-kérés (docs/lists-json-specifikacio.md 7a/1., 8.): az a környezet, amelyik már a lists.json-ból
// tölt, első betöltéskor (üres tárolóval) és a csomagok megjelenéséig semmilyen Google-domainre nem küld
// kérést. A még régi kódú (lists.json nélküli) környezet kimarad: az élesen a release (D5) előtt ez a helyzet.
const GOOGLE = /(^|\.)(google\.com|googleapis\.com|gstatic\.com|googleusercontent\.com)$/;
for (const env of ['dev', 'prod']) {
  test(`nincs Google-kérés (${env}): első betöltés a csomagok megjelenéséig`, async (t) => {
    const ctx = await newContext();
    const google = [];
    ctx.on('request', (r) => { if (GOOGLE.test(new URL(r.url()).hostname)) google.push(r.url()); });
    const page = await ctx.newPage();
    try {
      const root = env === 'dev' ? 'dev/' : BASE.pathname;
      const lists = await page.request.get(url(`${root}lists.json`), { failOnStatusCode: false });
      if (lists.status() === 404) { t.skip('ez a környezet még nem a lists.json-ból tölt (régi kód)'); return; }
      if (lists.status() === 429) { t.skip('a GitHub Pages 429-et ad (túl sok kérés), nem ellenőrizhető'); return; }
      await page.goto(url(root + APP), { waitUntil: 'load' });
      await page.locator('#listNav .nav-item').first().waitFor({ timeout: 20000 });
      await page.waitForTimeout(1000);
      assert.deepEqual(google, [], 'Google-domainre nem mehet kérés');
    } finally {
      await ctx.close();
    }
  });
}

// Nyitóoldal (docs/nyitooldal-specifikacio.md, 3., 11.): friss böngészőben a / a nyitóoldalra visz. Az élesen akkor
// kötelező, ha a kiadás már tartalmazza (amíg nem: kihagyva), ugyanúgy, mint a jogi oldalaknál.
for (const env of ['dev', 'prod']) {
  test(`nyitóoldal (${env}): friss böngészőben a /${env === 'dev' ? 'dev/' : ''} a nyitóoldalra visz`, async (t) => {
    const root = env === 'dev' ? DEV_NO_SLASH + '/' : BASE.pathname;
    const ctx = await newContext();
    const page = await ctx.newPage();
    try {
      const head = await page.request.get(url(`${root}bemutatkozas/`), { failOnStatusCode: false });
      if (head.status() === 429) { t.skip('a GitHub Pages 429-et ad (túl sok kérés), nem ellenőrizhető'); return; }
      if (env === 'prod' && head.status() === 404) { t.skip('az éles kiadásban még nincs nyitóoldal'); return; }
      assert.equal(head.status(), 200);
      await page.goto(url(root), { waitUntil: 'load' });
      await page.waitForURL((u) => u.pathname === `${root}bemutatkozas/`, { timeout: 15000 });
      assert.equal((await page.textContent('h1')).trim(), 'Gyakoroljátok együtt az olvasást!');
      assert.equal(await page.getAttribute('a[data-place="hero"]', 'href'), '../?indulas=bemutato');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.env === 'dev'), env === 'dev', 'DEV jelzés');
    } finally {
      await ctx.close();
    }
  });
}

// Keresők (.github/scripts/make-dev-variant.py): a dev minden oldala noindex, az élesen viszont soha nem lehet az.
for (const env of ['dev', 'prod']) {
  for (const dir of ['', 'bemutatkozas/', 'impresszum/', 'adatkezeles/']) {
    const path = (env === 'dev' ? 'dev/' : '') + dir;
    test(`keresők (${env}): /${path} ${env === 'dev' ? 'noindex' : 'indexelhető'}`, async (t) => {
      // a kiadás után a Pages gyorsítótára egy ideig még a régi aloldalt adhatja: újrapróbál
      const until = Date.now() + (EXPECT.prod || EXPECT.dev ? WAIT_MS : 0);
      let res, noindex;
      for (;;) {
        res = await fetch(url(path), { cache: 'no-store' });
        noindex = /<meta name="robots" content="noindex">/.test(await res.text())
          || /noindex/i.test(res.headers.get('x-robots-tag') || '');
        if ((res.ok && noindex === (env === 'dev')) || Date.now() > until) break;
        await new Promise((r) => setTimeout(r, 20000));
      }
      if (res.status === 429) { t.skip('a GitHub Pages 429-et ad (túl sok kérés), nem ellenőrizhető'); return; }
      assert.equal(res.status, 200);
      assert.equal(noindex, env === 'dev');
    });
  }
}
