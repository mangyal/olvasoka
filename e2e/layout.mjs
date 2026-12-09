// Elrendezés-teszt a szülői felületre és a játékképernyőre (design spec 10. elfogadási kritériumai).
// Headless Chrome-mal, a repó helyi másolatán: saját statikus szerver; a lists.json a fixture snapshot
// (test/fixtures/lists-json/app.json, a régi lists.txt tartalma), így a teszt nem függ a hálózattól.
//
// CI-ban a Tesztek workflow futtatja minden pushra és PR-ra. Helyben:
//   npm ci && npx playwright install chromium && npm run layout
//   (vagy saját Chrome-mal: CHROME=/usr/bin/google-chrome npm run layout)

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { chromium } from 'playwright';
import { seedRoot, repoLists } from './haladas-seed.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const LISTS_FIXTURE = join(ROOT, 'test', 'fixtures', 'lists-json', 'app.json');
const KEY = 'olvasoka-dev';         // localhoston a dev tárolási kulcs él (js/core/env.js)

let server, base, browser;
before(async () => {
  server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    try {
      const file = path.endsWith('/lists.json') ? LISTS_FIXTURE : join(ROOT, path.endsWith('/') ? `${path}index.html` : path);
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || (path.endsWith('/') ? 'text/html' : 'application/octet-stream') });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${server.address().port}/`;
  browser = await chromium.launch({ ...(process.env.CHROME && { executablePath: process.env.CHROME }) });
});
after(async () => { await browser?.close(); server?.close(); });

const DESKTOP = { viewport: { width: 1280, height: 800 } };
const SMALL = { viewport: { width: 1024, height: 600 } };
const TABLET = { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true };
const IPAD_LAND = { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const PHONE_LAND = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true };

/** Új böngésző-környezet tárolt állapottal; a táblázat letiltva, a súgó nem nyílik magától.
 *  tour: a nyitóoldal Kipróbálom gombjával érkezik (?indulas=bemutato), így indul a bemutató, ha még nem látta
 *  (docs/nyitooldal-specifikacio.md, 4.). A tárolt állapot miatt nincs átirányítás. */
async function open(opts, state = {}, { font, tour = false } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', ...opts });
  // a felület betűje system-ui: géppenként más (helyben pl. Inter, a CI Ubuntun DejaVu Sans); a tesztek ezzel rögzíthetik
  if (font) await ctx.addInitScript((f) => document.addEventListener('DOMContentLoaded', () => {
    const st = document.createElement('style'); st.textContent = `:root{--f-ui:${f}!important}`; document.head.append(st);
  }), font);
  await ctx.addInitScript(([k, s]) => {
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('seeded', '1'); }
  }, [KEY, { v: 3, hideHelp: true, ...state }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(tour ? `${base}?indulas=bemutato` : base);
  await page.waitForFunction(() => !document.getElementById('startBtn').disabled, null, { timeout: 15000 });
  return { page, ctx, errors };
}

/** A gomb teljes egészében a látható ablakban van-e (görgetés nélkül). */
const inViewport = (page, sel) => page.$eval(sel, (e) => {
  const r = e.getBoundingClientRect();
  return r.width > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
});
const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);

test('desktop 1280×800: nincs alsó sor, jobb panel két füllel, fülváltás', async () => {
  const { page, ctx, errors } = await open(DESKTOP);
  assert.equal(await page.$('footer.roundbar'), null, 'nincs alsó beállítósáv');
  assert.ok(await page.isVisible('aside.panel'));
  assert.equal(await page.getAttribute('#tabRead', 'aria-selected'), 'true');
  assert.equal(await page.getAttribute('#tabFind', 'aria-disabled'), null);
  await page.click('#tabFind');
  assert.equal(await page.getAttribute('#tabFind', 'aria-selected'), 'true', 'kattintásra vált');
  assert.ok(await page.isVisible('#panelFind'));
  assert.equal(await page.isVisible('#panelRead'), false);
  // U-A8: ha a panel nem fér ki, csak a beállítások görgetnek, az Indítás látszik
  assert.ok(await inViewport(page, '#startBtn'), 'Keresd meg!: az Indítás látszik');
  assert.ok(await page.isVisible('#sample .sample-card'), 'a minta látszik');
  await page.click('#tabRead');
  assert.equal(await page.getAttribute('#tabRead', 'aria-selected'), 'true');
  assert.equal(await page.$$eval('#startBtn, .btn-primary', (b) => b.filter((x) => /Indítás/.test(x.textContent)).length), 1, 'egy Indítás gomb');
  assert.ok(await inViewport(page, '#startBtn'));
  assert.ok(await page.$eval('#panelScroll', (e) => e.scrollHeight <= e.clientHeight + 1), '1280×800-on a panel nem görget');
  assert.equal(await page.textContent('#startMsg'), '', 'a gomb alatt nincs információs üzenet');
  assert.ok(await page.isVisible('.start-keys'), 'desktopon látszik a Ctrl+Enter hint');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('beállítások: ugyanúgy mentődnek és töltődnek vissza; becslés minden változásra', async () => {
  const { page, ctx } = await open(DESKTOP, { settings: { flashMs: 4000, gapMs: 2500, count: 10 } });
  assert.equal(await page.isChecked('#gap2000'), true, 'a régi 2,5 mp → 2 mp');
  assert.deepEqual(await page.$$eval('#gapOpts span', (s) => s.map((x) => x.textContent)), ['0', '0,5', '1', '2', '3']);
  assert.equal(await page.textContent('#estimate'), '10 kártya · kb. 1 perc');
  await page.click('label:has(#gap1000)');
  await page.click('#countInc');
  await page.click('#sidebar label:has(input[value="all"])');
  assert.equal(await page.textContent('#estimate'), '11 kártya · kb. 55 mp');
  await page.$eval('#flashIn', (e) => { e.value = '0'; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); });
  assert.equal(await page.textContent('#estimate'), '11 kártya · kézi léptetés');
  const s = await stored(page);
  assert.equal(s.v, 4);
  assert.equal(s.mode, 'read');
  assert.deepEqual(s.settings, { flashMs: 0, gapMs: 1000, count: 11, source: 'all', mixed: false });
  await page.reload();
  await page.waitForFunction(() => !document.getElementById('startBtn').disabled);
  assert.equal(await page.isChecked('#gap1000'), true);
  assert.equal(await page.inputValue('#countIn'), '11');
  assert.equal(await page.isChecked('#sidebar input[value="all"]'), true);
  assert.equal(await page.textContent('#flashOut'), 'kézi');
  await ctx.close();
});

test('tárolt mode: "find" esetén a Keresd meg! nyílik', async () => {
  const { page, ctx } = await open(DESKTOP, { v: 4, mode: 'find' });
  await page.waitForFunction(() => !document.getElementById('startBtn').disabled);
  assert.equal(await page.getAttribute('#tabFind', 'aria-selected'), 'true');
  assert.equal((await stored(page)).mode, 'find');
  await ctx.close();
});

test('Ctrl+Enter indít; pöttysor a számláló helyett, visszalépésre visszamegy; Esc kilép', async () => {
  const { page, ctx } = await open(DESKTOP, { settings: { flashMs: 0, gapMs: 0, count: 10 } });
  await page.keyboard.press('Control+Enter');
  await page.waitForSelector('#stage:not([hidden])');
  assert.equal(await page.$('#counter'), null);
  assert.equal(await page.$$eval('#progress .dot', (d) => d.length), 10);
  await page.keyboard.press('Space'); await page.keyboard.press('Space');
  assert.equal(await page.getAttribute('#progress', 'aria-label'), '3. kártya a 10-ből');
  assert.equal(await page.$$eval('#progress .dot.is-done', (d) => d.length), 2);
  assert.equal(await page.$$eval('#progress .dot.is-current', (d) => d.length), 1);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.getAttribute('#progress', 'aria-label'), '2. kártya a 10-ből');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#admin:not([hidden])');
  await ctx.close();
});

test('20 tétel fölött sáv + „N/M”; a jutalom alatt rejtett', async () => {
  const { page, ctx } = await open(DESKTOP, { settings: { flashMs: 0, gapMs: 0, count: 30 } });
  await page.click('#startBtn');
  await page.waitForSelector('#progress.bar');
  assert.equal(await page.textContent('#progress .ptext'), '1/30');
  assert.equal(await page.$$('#progress .dot').then((d) => d.length), 0);
  for (let i = 0; i < 30; i++) await page.keyboard.press('Space');
  await page.waitForSelector('#stage[data-mode=choose]');
  assert.equal(await page.isVisible('#progress'), false, 'a jutalomválasztón rejtett');
  await page.waitForTimeout(700);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Space');
  await page.waitForSelector('#stage[data-mode=reward]');
  assert.equal(await page.isVisible('#progress'), false, 'a jutalom alatt rejtett');
  await ctx.close();
});

/* ---------- Jutalomválasztó (spec 12.5b, ellenőrzés 38.) ---------- */
/** Egy 1 tételes kör vége: a választó két kártyájának helye, a beúszás után. */
async function chooserAt(opts) {
  const { page, ctx, errors } = await open(opts, { settings: { flashMs: 0, gapMs: 0, count: 1 } });
  await page.click('#startBtn');
  await page.waitForSelector('#stage[data-mode=practice]');
  await page.keyboard.press('Space');
  await page.waitForSelector('#stage[data-mode=choose]');
  await page.waitForTimeout(500);
  const boxes = await page.$$eval('#chooser .choice', (cs) => cs.map((c) => {
    const r = c.getBoundingClientRect();
    return { game: c.dataset.game, x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom };
  }));
  return { page, ctx, errors, boxes, W: opts.viewport.width, H: opts.viewport.height };
}
const SIZES = [
  ['asztali 1280×800', DESKTOP, 'row', 260],
  ['álló telefon 390×844', PHONE, 'column', 220],
  ['fekvő telefon 844×390', PHONE_LAND, 'row', 200],
  ['álló tablet 820×1180', TABLET, 'row', 260],
  ['legkisebb 320×256', { viewport: { width: 320, height: 256 }, hasTouch: true, isMobile: true }, 'row', 200],
  ['keskeny álló 320×568', { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true }, 'column', 220],
];
for (const [name, opts, dir, max] of SIZES) {
  test(`jutalomválasztó ${name}: két négyzet a képen belül, nem fedik egymást, ${dir === 'row' ? 'Lufi balra' : 'Lufi fent'} (38.)`, async () => {
    const { ctx, errors, boxes, W, H } = await chooserAt(opts);
    assert.deepEqual(boxes.map((b) => b.game), ['lufi', 'panda']);
    const [a, b] = boxes;
    for (const k of boxes) {
      assert.ok(Math.abs(k.w - k.h) < 1, `négyzet: ${k.w}×${k.h}`);
      assert.ok(k.w <= max + 0.5, `legfeljebb ${max} px: ${k.w}`);
      assert.ok(k.w >= 44, `érinthető: ${k.w}`);
      assert.ok(k.x >= 0 && k.y >= 0 && k.r <= W && k.b <= H, `a képen belül: ${JSON.stringify(k)}`);
    }
    if (dir === 'row') { assert.ok(a.r < b.x, 'egymás mellett, Lufi balra'); assert.ok(Math.abs(a.y - b.y) < 1); }
    else { assert.ok(a.b < b.y, 'egymás alatt, Lufi fent'); assert.ok(Math.abs(a.x - b.x) < 1); }
    // középen mindkét irányban
    const cx = (Math.min(a.x, b.x) + Math.max(a.r, b.r)) / 2, cy = (Math.min(a.y, b.y) + Math.max(a.b, b.b)) / 2;
    assert.ok(Math.abs(cx - W / 2) < 2 && Math.abs(cy - H / 2) < 2, `középen: ${cx},${cy}`);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

test('jutalomválasztó asztali: 260 px, 48 px rés; álló telefon: 24 px; fekvő: 32 px rés (U-C1)', async () => {
  for (const [opts, w, gap] of [[DESKTOP, 260, 48], [PHONE, 218.4, 24], [PHONE_LAND, 200, 32]]) {
    const { ctx, boxes: [a, b] } = await chooserAt(opts);
    assert.ok(Math.abs(a.w - w) < 1, `kártya ${a.w} ≈ ${w}`);
    const g = a.r < b.x ? b.x - a.r : b.y - a.b;
    assert.ok(Math.abs(g - gap) < 1, `rés ${g} ≈ ${gap}`);
    await ctx.close();
  }
});

test('jutalomválasztó érintéssel: koppintás a Pandára indít; a ✕ végig látszik', async () => {
  const { page, ctx, errors } = await chooserAt(PHONE);
  assert.equal(await page.$eval('#cClose', (e) => getComputedStyle(e.parentElement).opacity), '1', 'a ✕ látszik');
  await page.waitForTimeout(300);
  await page.tap('#chooser .choice[data-game=panda]');
  await page.waitForFunction(() => document.getElementById('stage').dataset.reward === 'panda');
  await page.tap('#cClose');
  await page.waitForSelector('#admin:not([hidden])');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('jutalomválasztó csökkentett mozgással: nincs beúszás és lebegés', async () => {
  const { page, ctx } = await chooserAt({ ...DESKTOP, reducedMotion: 'reduce' });
  const anim = await page.$$eval('#chooser .choice, #chooser .cb-bob, #chooser .hopper', (es) => es.map((e) => getComputedStyle(e).animationName));
  assert.ok(anim.every((n) => n === 'none'), anim.join());
  await ctx.close();
});

test('„Így játsszátok” desktopon popover: fókusz a ✕-re, Esc és kívülre kattintás zár, a fókusz visszatér', async () => {
  const { page, ctx } = await open(DESKTOP);
  await page.click('#howBtn');
  assert.equal(await page.getAttribute('#howBtn', 'aria-expanded'), 'true');
  assert.equal(await page.$eval('#howPop', (d) => d.open && !d.matches(':modal')), true, 'nem modális popover');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'howClose');
  await page.keyboard.press('Escape');
  assert.equal(await page.$eval('#howPop', (d) => d.open), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'howBtn');
  assert.equal(await page.getAttribute('#howBtn', 'aria-expanded'), 'false');
  await page.click('#howBtn');
  await page.mouse.click(400, 600);
  assert.equal(await page.$eval('#howPop', (d) => d.open), false, 'kívülre kattintás zár');
  await page.click('#howBtn'); await page.click('#howBtn');
  assert.equal(await page.$eval('#howPop', (d) => d.open), false, 'a súgógomb újra megnyomása zár');
  await page.click('#howBtn'); await page.click('#howClose');
  assert.equal(await page.$eval('#howPop', (d) => d.open), false);
  await ctx.close();
});

test('1024×600: csak a beállítások görgetnek, az Indítás látszik', async () => {
  const { page, ctx } = await open(SMALL);
  assert.ok(await inViewport(page, '#startBtn'));
  assert.ok(await page.$eval('#panelScroll', (e) => e.scrollHeight > e.clientHeight), 'a beállítások görgethetők');
  await ctx.close();
});

test('álló tablet: chip-sor összesítővel, a súgó alsó lap, az Indítás tapadó sávban', async () => {
  const { page, ctx } = await open(TABLET, { lastLists: [] });
  assert.ok(await page.isVisible('#listChecks'));
  assert.equal(await page.isVisible('#listsBtn'), false);
  assert.match(await page.textContent('#pickSum'), /^1 csomag · \d+ kártya$/);
  await page.tap('#listChecks label:nth-child(2)');
  assert.match(await page.textContent('#pickSum'), /^2 csomag · \d+ kártya$/);
  // 4.2: a chip-sor fölött a kapcsoló, a legend „Kártyacsomagok”; előnézet nincs, a frissítés sora marad
  assert.equal((await page.textContent('#listPick legend')).trim(), 'Kártyacsomagok');
  const [sw, chips] = await Promise.all(['#listPick .src-switch', '#listChecks'].map((q) => page.$eval(q, (e) => e.getBoundingClientRect().toJSON())));
  assert.ok(sw.height > 0 && sw.bottom <= chips.top + 1, 'a kapcsoló a chip-sor fölött');
  assert.equal(await page.isVisible('#listBody'), false, 'nincs előnézet');
  assert.equal(await page.isVisible('#phonePreview'), false);
  assert.ok(await page.isVisible('#refreshBtn'));
  assert.equal(await page.locator('.seg-src, #srcAll').count(), 0, 'a játékpanelen nincs Tételek mező');
  // Összes csomag: a chipek szürkén bepipálva; egy kivétele Kijelöltre vált
  await page.tap('#listPick label:has(input[value="all"])');
  assert.equal(await page.$$eval('#listChecks input', (c) => c.every((x) => x.checked)), true);
  assert.equal(await page.locator('#listPick.all').count(), 1);
  await page.tap('#listChecks label:nth-child(1)');
  assert.equal(await page.isChecked('#listPick input[value="list"]'), true);
  assert.equal(await page.$$eval('#listChecks input', (c) => c.filter((x) => !x.checked).length), 1);
  assert.ok(await inViewport(page, '#startBtn'));
  await page.tap('#howBtn');
  assert.equal(await page.$eval('#howPop', (d) => d.matches(':modal')), true, 'alsó lap');
  assert.ok(await page.isVisible('#howOk'));
  await page.tap('#howOk');
  assert.equal(await page.$eval('#howPop', (d) => d.open), false);
  await ctx.close();
});

/** A Kevert sorrend és az információs doboza: a panelen belül, semmi nem lóg ki, nem fedik egymást. */
async function mixedFits(page, label) {
  const [box, chk, panel] = await Promise.all(['#mixedInfo', '#mixedIn', '#panelRead'].map((q) => page.$eval(q, (e) => e.getBoundingClientRect().toJSON())));
  assert.ok(box.left >= panel.left - 1 && box.right <= panel.right + 1, `${label}: a doboz a panelen belül`);
  assert.ok(chk.bottom <= box.top + 1, `${label}: a jelölőnégyzet a doboz fölött`);
  assert.equal(await page.$eval('#mixedInfo p', (p) => p.scrollWidth <= p.clientWidth + 1), true, `${label}: a szöveg nem lóg ki`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${label}: nincs vízszintes görgetés`);
}

test('Kevert sorrend (2.14, F-1–F-3): jelölőnégyzet + a Nehézség információs doboza; minden méretben elfér', async () => {
  for (const [opts, label] of [[DESKTOP, '1280×800'], [TABLET, 'álló tablet'], [PHONE, 'álló telefon'], [PHONE_LAND, 'fekvő telefon']]) {
    const { page, ctx, errors } = await open(opts);
    // ugyanaz a komponens, mint a Nehézség alatt: ikon + szöveg, azonos stílussal
    const look = (q) => page.$eval(q, (e) => { const c = getComputedStyle(e); return [e.className, c.backgroundColor, c.borderRadius, c.paddingLeft, e.querySelector('svg.icon') ? 1 : 0]; });
    assert.deepEqual(await look('#mixedInfo'), await look('#levelInfo'), `${label}: azonos komponens`);
    await page.$eval('#mixedIn', (e) => e.scrollIntoView({ block: 'center' }));
    assert.ok(await page.isVisible('#mixedInfo'), `${label}: a magyarázat mindig látszik`);
    await mixedFits(page, label);
    // felirat balra, jelölőnégyzet jobbra, a Tételek a körben stepperével egy vonalban
    const [lab, step] = await Promise.all(['.ctl-mixed .check span', '.ctl-count .stepper'].map((q) => page.$eval(q, (e) => e.getBoundingClientRect().toJSON())));
    const chkR = await page.$eval('#mixedIn', (e) => e.getBoundingClientRect().toJSON());
    assert.ok(lab.right <= chkR.left, `${label}: a felirat a jelölőnégyzettől balra`);
    assert.ok(Math.abs(chkR.right - step.right) <= 1, `${label}: a jelölőnégyzet jobbra igazítva (${chkR.right} / ${step.right})`);
    // a Szünet felirata ugyanolyan, mint a Tételek a körben és a Kevert sorrend felirata
    const font = (q) => page.$eval(q, (e) => { const c = getComputedStyle(e); return [c.fontSize, c.color, c.fontWeight]; });
    assert.deepEqual(await font('.seg-gap legend'), await font('.ctl-count label'), `${label}: Szünet = Tételek a körben`);
    assert.deepEqual(await font('.ctl-flash .ctl-head label'), await font('.ctl-count label'), `${label}: Felvillanás = Tételek a körben`);
    if (opts.hasTouch) {
      const h = await page.$eval('.ctl-mixed .check', (e) => e.getBoundingClientRect().height);
      assert.ok(h >= 44, `${label}: érintési cél ${h} px`);
    }
    await page.click('#tabFind');
    assert.equal(await page.isVisible('#mixedIn'), false, `${label}: a Keresd meg!-ben nincs`);
    assert.deepEqual(await font('.ctl-level .ctl-head label'), await font('.ctl-tasks label'), `${label}: Nehézség = Feladatok a körben`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('Kevert sorrend: a kattintás a feliratra is kapcsol, és mentődik', async () => {
  const { page, ctx } = await open(DESKTOP);
  await page.click('.ctl-mixed .check span');
  assert.equal(await page.isChecked('#mixedIn'), true);
  assert.equal((await stored(page)).settings.mixed, true);
  await ctx.close();
});

test('mobil: lenyíló + alsó lap; a pipálás azonnal frissít, üres kijelölésnél az Indítás tilt', async () => {
  const { page, ctx } = await open(PHONE);
  assert.ok(await page.isVisible('#listsBtn'));
  assert.equal(await page.isVisible('#listChecks'), false);
  assert.equal(await page.isVisible('.start-keys'), false, 'mobil nézetben nincs Ctrl+Enter hint');
  assert.ok(await inViewport(page, '#startBtn'));
  await page.tap('#listsBtn');
  assert.equal(await page.$eval('#dlgLists', (d) => d.matches(':modal')), true);
  assert.equal((await page.textContent('#listsH')).trim(), 'Kártyacsomagok');
  assert.equal(await page.locator('#listsAll, #listsEdit').count(), 0, 'nincs Mind gomb és szerkesztő link');
  await page.tap('#listsNone');
  assert.equal(await page.isDisabled('#startBtn'), true);
  assert.equal(await page.textContent('#listsSum'), 'Jelölj ki legalább egy csomagot.');
  assert.equal(await page.isVisible('#listsNone'), false, 'üres kijelölésnél nincs Egyik sem');
  assert.equal(await page.isEnabled('#listsDone'), true, 'üres kijelölésnél a Kész aktív');
  await page.tap('#listsRows label:nth-child(1)');
  await page.tap('#listsRows label:nth-child(2)');
  assert.match(await page.textContent('#listsSum'), /^\d+ kártya$/);
  assert.equal(await page.textContent('#listsCount'), '2 csomag kijelölve');
  assert.equal(await page.isEnabled('#startBtn'), true);
  assert.ok(await page.$$eval('#listsRows .ls-row', (r) => r.every((x) => x.getBoundingClientRect().height >= 48)), 'a sorok legalább 48 px magasak');
  await page.tap('#listsDone');
  assert.equal(await page.$eval('#dlgLists', (d) => d.open), false);
  assert.match(await page.textContent('#listsBtnLabel'), /^Kijelölt csomagok · \d+ kártya$/);
  assert.match(await page.textContent('#listsBtnNames'), /, /);
  // a Mind gombot az Összes csomag váltja ki
  await page.tap('#listsBtn'); await page.tap('#dlgLists label:has(input[value="all"])');
  assert.equal(await page.$$eval('#listsRows input', (c) => c.every((x) => x.checked)), true, 'Összes csomag');
  assert.equal(await page.textContent('#listsCount'), `Mind a ${await page.locator('#listsRows .ls-row').count()} csomag`);
  assert.match(await page.textContent('#listsBtnLabel'), /^Összes csomag · \d+ kártya$/);
  await page.keyboard.press('Escape');
  assert.equal(await page.$eval('#dlgLists', (d) => d.open), false, 'Esc zár');
  await ctx.close();
});

/** Az Indítás a jobb oszlopban, a beállítások alatt (döntés 2026-11-09). A fülek is a jobb oszlopban, a
    beállítások fölött; a csomag gomb balra (docs/kartyacsomagok-specifikacio.md, 4.3). */
async function startOnRight(page) {
  const [btn, set, tabs, lists] = await Promise.all(['#startBtn', '#panelRead', '#modeTabs', '#listsBtn'].map((q) => page.$eval(q, (e) => e.getBoundingClientRect().toJSON())));
  assert.ok(btn.left >= set.left - 1 && btn.right <= set.right + 5, 'a jobb oszlopban');
  assert.ok(btn.top >= set.bottom - 1, 'a beállítások alatt');
  assert.ok(tabs.left >= set.left - 1 && tabs.bottom <= set.top + 1, 'a fülek a jobb oszlopban, a beállítások fölött');
  assert.ok(lists.right <= tabs.left, 'a csomag gomb a bal oszlopban');
}

test('mobil fekvő (844×390): az Indítás görgetés nélkül látszik, jobb oldalt', async () => {
  const { page, ctx } = await open(PHONE_LAND);
  assert.ok(await inViewport(page, '#startBtn'));
  assert.ok(await page.isVisible('#tabRead'));
  assert.ok(await page.isVisible('#listsBtn'));
  await startOnRight(page);
  assert.equal(await page.isVisible('.start-keys'), false, 'mobil nézetben nincs Ctrl+Enter hint');
  await ctx.close();
});

test('alacsony széles ablak (1270×480): fekvő elrendezés, az Indítás jobb oldalt', async () => {
  const { page, ctx } = await open({ viewport: { width: 1270, height: 480 } });
  assert.ok(await inViewport(page, '#startBtn'));
  await startOnRight(page);
  assert.equal(await page.isVisible('.start-keys'), false, 'mobil nézetben nincs Ctrl+Enter hint');
  await ctx.close();
});

test('nagyon alacsony fekvő (740×320): a becslés az Indítás mellett, nem csúszik a súgógombra', async () => {
  const { page, ctx } = await open({ ...PHONE_LAND, viewport: { width: 740, height: 320 } }, { settings: { flashMs: 5500, gapMs: 500, count: 20 } });
  assert.ok(await inViewport(page, '#startBtn'));
  await startOnRight(page);
  const [est, btn, how] = await Promise.all(['#estimate', '#startBtn', '#howBtn'].map((q) => page.$eval(q, (e) => e.getBoundingClientRect().toJSON())));
  assert.ok(est.left > how.right || est.top >= how.bottom, 'a becslés nem csúszik a súgógombra');
  assert.ok(est.right <= btn.left && btn.left - est.right <= 24, 'a becslés jobbra zárva az Indítás mellett');
  await ctx.close();
});

for (const [w, h] of [[740, 256], [568, 256]]) {
  test(`legalacsonyabb fekvő (${w}×${h}): nincs külön fejlécsor, az Indítás látszik (#40)`, async () => {
    const { page, ctx } = await open({ ...PHONE_LAND, viewport: { width: w, height: h } });
    assert.ok(await inViewport(page, '#startBtn'), 'az Indítás görgetés nélkül látszik');
    await startOnRight(page);
    const [top, set, pick] = await Promise.all(['.top', '#panelRead', '#picker'].map((q) => page.$eval(q, (e) => e.getBoundingClientRect().toJSON())));
    assert.ok(top.right <= set.left, 'a fejléc a bal oszlopban, nem a teljes szélességben');
    assert.ok(top.bottom <= pick.top + 1, 'a fejléc a listaválasztó fölött');
    for (const id of ['#helpBtn', '#appVersion']) assert.ok(await inViewport(page, id), `${id} elérhető`);
    assert.equal(await page.getAttribute('#helpBtn', 'title'), 'Súgó');
    assert.equal((await page.textContent('#helpBtn')).trim(), 'Súgó', 'a felolvasó a feliratot kapja');
    await page.tap('#helpBtn');
    assert.equal(await page.$eval('#dlgHelp', (d) => d.open), true, 'a Súgó nyílik');
    await ctx.close();
  });
}

// ---------- keskeny fekvő (< 568 px; nagyítás, összehúzott ablak): egy görgethető oszlop, alul Indítás (#44) ----------
/** A látható, nem rejtett vezérlők közül fedik-e egymást valamelyek (a görgető terület látható részén). */
const overlaps = (page) => page.evaluate(() => {
  const sel = '#helpBtn, #appVersion, #listsBtn, #tabRead, #tabFind, #howBtn, .seg-opts label, #flashIn, #countDec, #countIn, #countInc, #startBtn, #estimate';
  const rs = [...document.querySelectorAll(sel)].map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width > 1 && r.height > 1);
  const bar = document.getElementById('panelStart').getBoundingClientRect(), top = document.querySelector('.top').getBoundingClientRect();
  const out = [];
  for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
    const [a, ra] = rs[i], [b, rb] = rs[j];
    if (a.contains(b) || b.contains(a)) continue;
    // a görgető tartalom a tapadó sáv és a fejléc alá is becsúszhat: csak a ténylegesen látható részt nézzük
    const vis = (e, r) => e.closest('#panelStart, .top') ? r : { ...r.toJSON(), top: Math.max(r.top, top.bottom), bottom: Math.min(r.bottom, bar.top) };
    const A = vis(a, ra), B = vis(b, rb);
    if (A.bottom <= A.top || B.bottom <= B.top) continue;
    if (A.left < B.right - 0.5 && B.left < A.right - 0.5 && A.top < B.bottom - 0.5 && B.top < A.bottom - 0.5) out.push(`${a.id || a.className} × ${b.id || b.className}`);
  }
  return out;
});

const WIDE_FONT = "'DejaVu Sans',Verdana,sans-serif";   // széles betű: a CI Ubuntun ez a system-ui
for (const [w, touch, font] of [[320, true], [320, false], [480, true], [567, true], [320, true, WIDE_FONT], [320, false, WIDE_FONT], [480, true, WIDE_FONT]]) {
  test(`keskeny fekvő ${w}×256${touch ? ' (érintő)' : ' (desktop, 400% nagyítás)'}${font ? ', széles betűvel' : ''}: egy oszlop, az Indítás látszik, semmi sem fedi egymást (#44)`, async () => {
    const { page, ctx } = await open({ viewport: { width: w, height: 256 }, hasTouch: touch, isMobile: touch }, {}, { font });
    assert.ok(await inViewport(page, '#startBtn'), 'az Indítás görgetés nélkül látszik');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nincs vízszintes görgetés');
    for (const id of ['#helpBtn', '#appVersion', '#estimate']) assert.ok(await inViewport(page, id), `${id} látszik`);
    const [lists, tabs, set] = await Promise.all(['#listsBtn', '#modeTabs', '#panelRead'].map((q) => page.$eval(q, (e) => e.getBoundingClientRect().toJSON())));
    assert.ok(Math.abs(lists.left - tabs.left) < 1 && Math.abs(tabs.left - set.left) < 1, 'egy oszlopban, egymás alatt');
    assert.ok(tabs.top >= lists.bottom && set.top >= tabs.bottom);
    assert.deepEqual(await overlaps(page), [], 'nem fedik egymást');
    // minden beállítás elérhető függőleges görgetéssel, a fejléc és a tapadó sáv között
    for (const q of ['#pvMore', '#flashIn', '#gapOpts', '#countInc', '#howBtn']) {
      await page.$eval(q, (e) => e.scrollIntoView({ block: 'center' }));
      const ok = await page.$eval(q, (e) => {
        const r = (e.type === 'radio' ? e.parentElement : e).getBoundingClientRect();
        const bar = document.getElementById('panelStart').getBoundingClientRect(), top = document.querySelector('.top').getBoundingClientRect();
        return r.top >= top.bottom - 0.5 && r.bottom <= bar.top + 0.5;
      });
      assert.ok(ok, `${q} görgetéssel elérhető`);
    }
    assert.deepEqual(await overlaps(page), [], 'görgetés után sem fedik egymást');
    await ctx.close();
  });
}

for (const [w, h] of [[320, 568], [360, 800]]) {
  test(`álló mobil ${w}×${h} széles betűvel: nincs vízszintes görgetés, a fejléc elfér`, async () => {
    const { page, ctx } = await open({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true }, {}, { font: WIDE_FONT });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nincs vízszintes görgetés');
    for (const id of ['#helpBtn', '#appVersion', '#startBtn']) assert.ok(await inViewport(page, id), `${id} látszik`);
    assert.deepEqual(await overlaps(page), []);
    await ctx.close();
  });
}

// ---------- Súgó: Adatvédelem rész, Betűteszt a gombsorban (docs/analitika-specifikacio.md 5.) ----------
const PRIVACY = 'A program névtelen használati statisztikát küld, például hogy hány kört játszotok, melyik játékkal, melyik csomagokból, és mennyi idő után indul az első kör. Sütit nem használ, regisztráció nincs. A gyerekről, a kártyákról és a haladásról semmi nem hagyja el ezt a készüléket.';
const rect = (page, q) => page.$eval(q, (e) => e.getBoundingClientRect().toJSON());
/** Megnyitja a Súgót a fejléc gombjával (érintőn koppintással). */
async function openHelp(page, touch) {
  await (touch ? page.tap('#helpBtn') : page.click('#helpBtn'));
  assert.equal(await page.$eval('#dlgHelp', (d) => d.open), true, 'a Súgó nyílik');
}
const openDialogs = (page) => page.$$eval('dialog[open]', (ds) => ds.map((d) => d.id));

test('fejléc: nincs Betűteszt gomb; asztalon Haladás és Súgó, ikonos fejlécben két ikon; a verziócímke marad', async () => {
  const { page, ctx } = await open(DESKTOP);
  assert.equal(await page.locator('.top #fontBtn').count(), 0, 'a fejlécben nincs Betűteszt');
  assert.deepEqual(await page.$$eval('.top-actions button', (b) => b.map((x) => x.id)), ['progressBtn', 'helpBtn']);
  assert.ok(await inViewport(page, '#appVersion'), 'a verziócímke a fejlécben');
  await ctx.close();
  const narrow = await open({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true }, {}, { font: WIDE_FONT });
  const icons = await narrow.page.$$eval('.top-actions .top-btn', (b) => b.filter((x) => x.getBoundingClientRect().width > 0).map((x) => [x.id, getComputedStyle(x.querySelector('.icon')).display]));
  assert.deepEqual(icons, [['progressBtn', 'block'], ['helpBtn', 'block']], 'két ikon: Haladás, Súgó');
  assert.ok(await inViewport(narrow.page, '#appVersion'));
  await narrow.ctx.close();
});

test('Súgó: Adatvédelem rész a telepítési sor alatt, a szöveg szó szerint, nem szürke', async () => {
  const { page, ctx } = await open(DESKTOP);
  await openHelp(page, false);
  const info = await page.evaluate(() => {
    const h = document.getElementById('helpPrivacyH'), p = h.nextElementSibling, inst = document.querySelector('#dlgHelp .help-install');
    const cs = getComputedStyle(p);
    return {
      h: h.tagName + ':' + h.textContent.trim(), cls: p.className, text: p.textContent.replace(/\s+/g, ' ').trim(),
      afterInstall: inst.nextElementSibling === h,
      // a jogi linkek sora (docs/jogi-szovegek-specifikacio.md, 3.) az Adatvédelem szöveg és a gombsor között
      beforeActions: p.nextElementSibling.classList.contains('help-legal') && p.nextElementSibling.nextElementSibling.classList.contains('help-actions'),
      legal: [...p.nextElementSibling.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')]),
      size: cs.fontSize, color: cs.color, ink: getComputedStyle(document.body).color, instColor: getComputedStyle(inst).color,
      hGap: parseFloat(getComputedStyle(h).marginTop),
    };
  });
  assert.equal(info.h, 'H3:Adatvédelem');
  assert.equal(info.cls, 'help-privacy');
  assert.equal(info.text, PRIVACY, 'a szöveg szó szerint');
  assert.match(info.text, /névtelen használati statisztikát/);
  assert.match(info.text, /nem hagyja el ezt a készüléket/);
  assert.doesNotMatch(info.text, /személyes adat/);
  assert.ok(info.afterInstall && info.beforeActions, 'a telepítési sor és a gombsor között');
  assert.equal(info.size, '14px');
  assert.equal(info.color, info.ink, 'a szövegszín, nem szürke');
  assert.notEqual(info.color, info.instColor);
  assert.equal(info.hGap, 20, '20 px felső térköz');
  // a nyitóoldal is innen érhető el, ugyanabban a lapban (docs/nyitooldal-specifikacio.md, 5.)
  assert.deepEqual(info.legal, [['Mi az Olvasóka?', 'bemutatkozas/'], ['Adatkezelési tájékoztató', 'adatkezeles/'], ['Impresszum', 'impresszum/']]);
  await ctx.close();
});

test('Súgó asztalon: a gombsor elválasztóval, a Betűteszt balra, a Bemutató újra és a Kezdjük jobbra; tabulátor sorrend', async () => {
  const { page, ctx } = await open(DESKTOP);
  await openHelp(page, false);
  const bar = await page.$eval('#dlgHelp .help-actions', (e) => {
    const cs = getComputedStyle(e);
    return { border: cs.borderTopWidth + ' ' + cs.borderTopStyle, mt: cs.marginTop, pt: cs.paddingTop, ids: [...e.querySelectorAll('button')].map((b) => b.id || b.textContent.trim()) };
  });
  assert.equal(bar.border, '1px solid');
  assert.equal(bar.mt, '20px');
  assert.equal(bar.pt, '16px');
  assert.deepEqual(bar.ids, ['fontBtn', 'tourAgain', 'Kezdjük'], 'DOM- és tabulátor sorrend');
  const [box, font, again, ok] = await Promise.all(['#dlgHelp .help-actions', '#fontBtn', '#tourAgain', '#dlgHelp [data-close]'].map((q) => rect(page, q)));
  assert.ok(Math.abs(font.left - box.left) < 1, 'a Betűteszt a bal szélen');
  assert.ok(Math.abs(ok.right - box.right) < 1 && again.right <= ok.left, 'a Bemutató újra és a Kezdjük jobbra');
  assert.ok(font.right < again.left - 40, 'köztük szabad hely');
  const mid = (r) => r.top + r.height / 2;
  assert.ok(Math.abs(mid(font) - mid(ok)) < 2, 'egy sorban');
  assert.equal(await page.$eval('#fontBtn', (b) => b.classList.contains('btn-text')), true, 'szöveges gomb');
  // megnyitáskor a Kezdjük kapja a fókuszt; visszafelé tabulálva a Bemutató újra, majd a Betűteszt
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Kezdjük');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'tourAgain');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'fontBtn');
  await ctx.close();
});

for (const close of ['Bezárás', 'Esc']) {
  test(`Súgó → Betűteszt: a Súgó bezárul, csak a Betűteszt van nyitva; bezárás (${close}) után a fókusz a Súgó gombon`, async () => {
    const { page, ctx, errors } = await open(DESKTOP);
    await openHelp(page, false);
    await page.click('#fontBtn');
    assert.deepEqual(await openDialogs(page), ['dlgFont'], 'egyszerre csak a Betűteszt van nyitva');
    assert.ok((await page.textContent('#fontResult')).trim().length > 0, 'a Betűteszt ugyanúgy kiírja az eredményt');
    if (close === 'Esc') await page.keyboard.press('Escape'); else await page.click('#dlgFont [data-close]');
    assert.deepEqual(await openDialogs(page), [], 'egyik ablak sincs nyitva');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'helpBtn');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

test('Súgó → Betűteszt billentyűzettel: Enter a Betűteszten, Esc után a fókusz a Súgó gombon', async () => {
  const { page, ctx } = await open(DESKTOP);
  await page.focus('#helpBtn');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  assert.deepEqual(await openDialogs(page), ['dlgFont']);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'helpBtn');
  await ctx.close();
});

test('Súgó érintőképernyőn 600 px felett (fekvő iPad): a Betűteszt legalább 44 px magas, balra', async () => {
  const { page, ctx } = await open(IPAD_LAND);
  await openHelp(page, true);
  const [box, font, ok] = await Promise.all(['#dlgHelp .help-actions', '#fontBtn', '#dlgHelp [data-close]'].map((q) => rect(page, q)));
  assert.ok(font.height >= 44, `magasság: ${font.height}`);
  assert.ok(Math.abs(font.left - box.left) < 1 && font.right < ok.left, 'a bal szélen, egy sorban a többivel');
  await ctx.close();
});

test('Súgó 320×568 érintő, széles betűvel: a gombsor egymás alatt (Kezdjük, Bemutató újra, Betűteszt), teljes szélességben', async () => {
  const { page, ctx } = await open({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true }, {}, { font: WIDE_FONT });
  await openHelp(page, true);
  await page.$eval('#dlgHelp .help-actions', (e) => e.scrollIntoView({ block: 'end' }));
  const [box, ok, again, font] = await Promise.all(['#dlgHelp .help-actions', '#dlgHelp [data-close]', '#tourAgain', '#fontBtn'].map((q) => rect(page, q)));
  assert.ok(ok.bottom <= again.top && again.bottom <= font.top, 'fentről lefelé: Kezdjük, Bemutató újra, Betűteszt (nem fedik egymást)');
  for (const [name, r] of [['Kezdjük', ok], ['Bemutató újra', again], ['Betűteszt', font]]) {
    assert.ok(Math.abs(r.left - box.left) < 1 && Math.abs(r.right - box.right) < 1, `${name} teljes szélességben`);
    assert.ok(r.height >= 44, `${name} legalább 44 px magas (${r.height})`);
  }
  assert.equal(await page.$eval('#fontBtn', (b) => getComputedStyle(b).textAlign), 'center', 'a Betűteszt felirata középen');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'az oldalon nincs vízszintes görgetés');
  assert.ok(await page.$eval('#dlgHelp', (d) => d.scrollWidth <= d.clientWidth), 'a Súgóban nincs vízszintes görgetés');
  await page.tap('#fontBtn');
  assert.deepEqual(await openDialogs(page), ['dlgFont'], 'koppintásra a Betűteszt nyílik');
  await ctx.close();
});

for (const touch of [true, false]) {
  test(`Súgó 320×256 (WCAG 1.4.10 határ${touch ? ', érintő' : ', desktop 400% nagyítás'}): görgethető, az Adatvédelem és a gombsor elérhető`, async () => {
    const { page, ctx } = await open({ viewport: { width: 320, height: 256 }, hasTouch: touch, isMobile: touch });
    await openHelp(page, touch);
    assert.ok(await page.$eval('#dlgHelp', (d) => d.scrollHeight > d.clientHeight && getComputedStyle(d).overflowY === 'auto'), 'a Súgó görgethető');
    assert.ok(await page.$eval('#dlgHelp', (d) => d.scrollWidth <= d.clientWidth), 'nincs vízszintes görgetés');
    for (const q of ['#helpPrivacyH', '#dlgHelp .help-privacy', '#fontBtn', '#tourAgain', '#dlgHelp [data-close]']) {
      await page.$eval(q, (e) => e.scrollIntoView({ block: 'nearest' }));
      const ok = await page.$eval(q, (e) => {
        const r = e.getBoundingClientRect(), d = document.getElementById('dlgHelp').getBoundingClientRect();
        return r.height > 0 && r.top >= Math.max(0, d.top) - 0.5 && r.bottom <= Math.min(innerHeight, d.bottom) + 0.5 && r.left >= 0 && r.right <= innerWidth + 0.5;
      });
      assert.ok(ok, `${q} görgetéssel elérhető`);
    }
    await (touch ? page.tap('#fontBtn') : page.click('#fontBtn'));
    assert.deepEqual(await openDialogs(page), ['dlgFont'], 'a Betűteszt innen is nyílik');
    await ctx.close();
  });
}

test('568×256: marad a két oszlopos fekvő elrendezés (valódi telefon fekve)', async () => {
  const { page, ctx } = await open({ ...PHONE_LAND, viewport: { width: 568, height: 256 } });
  await startOnRight(page);
  assert.ok(await page.$eval('.work', (e) => getComputedStyle(e).display === 'contents'));
  await ctx.close();
});

// ---------- csomagválasztó lap: a fejléc (cím, kapcsoló) és a Kész mindig látszik, a csomagok görgetnek ----------
const sheetState = (page) => page.evaluate(() => {
  const sc = document.getElementById('listsScroll').getBoundingClientRect();
  const rows = [...document.querySelectorAll('#listsRows label')].map((r) => r.getBoundingClientRect());
  const done = document.getElementById('listsDone').getBoundingClientRect();
  const sw = document.querySelector('#dlgLists .src-switch').getBoundingClientRect(), h = document.getElementById('listsH').getBoundingClientRect();
  const dlg = document.getElementById('dlgLists').getBoundingClientRect();
  return {
    rows: rows.length,
    visibleRows: rows.filter((r) => r.top >= sc.top - 0.5 && r.bottom <= sc.bottom + 0.5).length,
    firstRowFirst: rows.length > 0 && rows[0].top >= sc.top - 0.5 && rows[0].bottom <= sc.bottom + 0.5,
    columns: new Set(rows.map((r) => Math.round(r.left))).size,
    switchIn: sw.height > 0 && sw.top >= dlg.top - 0.5 && sw.bottom <= sc.top + 0.5,
    titleAndSwitchInRow: Math.abs((h.top + h.bottom) / 2 - (sw.top + sw.bottom) / 2) < 8,
    doneIn: done.top >= 0 && done.bottom <= innerHeight + 0.5,
    dlgIn: dlg.top >= 0 && dlg.bottom <= innerHeight + 0.5,
    centered: Math.abs((dlg.left + dlg.right) / 2 - innerWidth / 2) < 2,
  };
});

for (const [w, h, touch, minRows, font] of [[823, 287, false, 2], [568, 256, true, 2], [320, 256, true, 2], [320, 256, true, 2, WIDE_FONT], [844, 390, true, 4], [390, 844, true, 5]]) {
  test(`csomaglap ${w}×${h}${font ? ' széles betűvel' : ''}: legalább ${minRows} csomag látszik, a cím, a kapcsoló és a Kész is`, async () => {
    const { page, ctx } = await open({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }, {}, { font });
    await page.click('#listsBtn');
    await page.waitForFunction(() => document.getElementById('dlgLists').open);
    const st = await sheetState(page);
    assert.ok(st.dlgIn, 'a lap a képernyőn belül');
    assert.ok(st.doneIn, 'a Kész görgetés nélkül látszik');
    assert.ok(st.switchIn, 'a kapcsoló a fejlécben, a csomagok fölött');
    assert.ok(st.firstRowFirst, 'elöl az első csomag');
    assert.ok(st.visibleRows >= Math.min(minRows, st.rows), `legalább ${minRows} csomag látszik (${st.visibleRows})`);
    // fekvő telefon (4.3): középre igazítva, a cím és a kapcsoló egy sorban, a csomagok két oszlopban
    if (h <= 500 && w > h && w >= 568) {
      assert.ok(st.centered, 'középre igazítva');
      assert.ok(st.titleAndSwitchInRow, 'a cím és a kapcsoló egy sorban');
      assert.equal(st.columns, 2, 'két oszlop');
    }
    await ctx.close();
  });
}

// ---------- módfülek: ha a felirat nem fér el, csak az ikon marad, a kerethez méretezve ----------
const tabState = (page) => page.evaluate(() => {
  const inside = (b, r) => r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5;
  return {
    iconOnly: document.getElementById('modeTabs').classList.contains('icon-only'),
    tabs: ['tabRead', 'tabFind'].map((id) => {
      const t = document.getElementById(id), b = t.getBoundingClientRect(), icon = t.querySelector('.mode-icon').getBoundingClientRect();
      const name = t.querySelector('.mode-name');
      return {
        nameShown: name.getBoundingClientRect().width > 1,
        text: t.textContent.replace(/\s+/g, ' ').trim(),
        iconInside: inside(b, icon),
        iconRatio: icon.height / (b.height - 2 * t.clientTop),
        visibleInside: [...t.children].filter((c) => c.getBoundingClientRect().width > 1).every((c) => inside(b, c.getBoundingClientRect())),
      };
    }),
  };
});

// 320 px-en betűfüggő, hogy kifér-e a felirat (null: bármelyik lehet, de semmi sem lóghat ki)
for (const [w, iconOnly] of [[320, null], [568, true], [740, false]]) {
  test(`módfülek ${w}×256: ${iconOnly === null ? 'ikon vagy felirat' : iconOnly ? 'csak ikon, a kerethez méretezve' : 'ikon + felirat'}, semmi sem lóg ki`, async () => {
    const { page, ctx } = await open({ ...PHONE_LAND, viewport: { width: w, height: 256 } });
    const st = await tabState(page);
    if (iconOnly !== null) assert.equal(st.iconOnly, iconOnly);
    for (const t of st.tabs) {
      assert.equal(t.nameShown, !st.iconOnly);
      assert.ok(t.visibleInside, 'a látható tartalom a fül keretén belül');
      assert.ok(t.iconInside, 'az ikon a fül keretén belül');
      if (st.iconOnly) assert.ok(t.iconRatio >= 0.5, `az ikon kitölti a fület (${t.iconRatio.toFixed(2)})`);
    }
    assert.match(st.tabs[0].text, /Felolvasás/, 'a név a felolvasónak megmarad');
    assert.match(st.tabs[1].text, /Keresd meg!/);
    assert.equal(await page.getAttribute('#tabRead', 'title'), 'Felolvasás');
    await ctx.close();
  });
}

test('módfülek: szélesítéskor a felirat visszajön, keskenyítéskor eltűnik', async () => {
  const { page, ctx } = await open({ ...PHONE_LAND, viewport: { width: 568, height: 256 } });
  assert.equal((await tabState(page)).iconOnly, true);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => !document.getElementById('modeTabs').classList.contains('icon-only'));
  await page.setViewportSize({ width: 568, height: 256 });
  await page.waitForFunction(() => document.getElementById('modeTabs').classList.contains('icon-only'));
  await ctx.close();
});

for (const [name, opts] of [['desktop 1280×800', DESKTOP], ['mobil 390×844', PHONE], ['álló tablet', TABLET]]) {
  test(`módfülek ${name}: a felirat látszik`, async () => {
    const { page, ctx } = await open(opts);
    const st = await tabState(page);
    assert.equal(st.iconOnly, false);
    assert.ok(st.tabs.every((t) => t.nameShown && t.visibleInside));
    await ctx.close();
  });
}

// ---------- túl kicsi képernyő (WCAG 1.4.10 alatt: < 320 px széles vagy < 256 px magas) ----------
const shown = (page, sel) => page.isVisible(sel);
/** Az overlay a teljes ablakot takarja-e (a szülői felület nem kattintható alatta). */
const covers = (page) => page.evaluate(() => {
  const r = document.getElementById('tooSmall').getBoundingClientRect();
  const hit = document.elementFromPoint(innerWidth / 2, innerHeight - 5);
  return r.left <= 0 && r.top <= 0 && r.right >= innerWidth && r.bottom >= innerHeight && !!hit?.closest('#tooSmall');
});

for (const [name, opts, rotate] of [
  ['álló, 319 px széles', { viewport: { width: 319, height: 640 }, hasTouch: true, isMobile: true }, false],
  ['hajlítható telefon külső kijelzője, 280 px széles', { viewport: { width: 280, height: 653 }, hasTouch: true, isMobile: true }, false],
  ['fekvő telefon, 255 px magas', { viewport: { width: 568, height: 255 }, hasTouch: true, isMobile: true }, true],
  ['desktop ablak, 255 px magas', { viewport: { width: 1270, height: 255 } }, false],
]) {
  test(`túl kicsi képernyő (${name}): teljes képernyős tájékoztató`, async () => {
    const { page, ctx } = await open(opts);
    assert.ok(await shown(page, '#tooSmall'));
    assert.ok(await covers(page), 'a teljes ablakot takarja');
    assert.equal(await page.textContent('.ts-title'), 'Túl kicsi a képernyő');
    assert.equal(await shown(page, '.ts-rotate'), rotate, 'elforgatást csak fekvő érintőképernyőn kér');
    assert.equal(await shown(page, '.ts-other'), !rotate);
    const fit = await page.evaluate(() => {
      const vw = visualViewport.width, vh = visualViewport.height;
      return {
        layout: document.documentElement.scrollWidth <= innerWidth && innerWidth <= vw + 1,
        text: [...document.querySelectorAll('#tooSmall > *')].filter((e) => e.offsetParent)
          .every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= vw + 0.5 && r.top >= 0 && r.bottom <= vh + 0.5; }),
      };
    });
    assert.ok(fit.layout, 'az oldal nem szélesebb a látható ablaknál');
    assert.ok(fit.text, 'a tájékoztató minden sora a látható ablakban van');
    await ctx.close();
  });
}

for (const [w, h] of [[320, 256], [320, 568], [568, 256], [1270, 256]]) {
  test(`${w}×${h} (WCAG-határ): nincs tájékoztató`, async () => {
    const touch = w < 900;
    const { page, ctx } = await open({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
    assert.equal(await shown(page, '#tooSmall'), false);
    await ctx.close();
  });
}

test('túl kicsi képernyő: a nyitott súgót elrejti, nagyobb ablakban visszajön; játék közben nem jelenik meg', async () => {
  const { page, ctx } = await open(DESKTOP, { settings: { flashMs: 0, gapMs: 0, count: 5 } });
  await page.click('#helpBtn');
  assert.ok(await shown(page, '#dlgHelp'));
  await page.setViewportSize({ width: 1270, height: 240 });
  assert.ok(await shown(page, '#tooSmall'));
  assert.equal(await shown(page, '#dlgHelp'), false, 'a súgó nem takarja ki a tájékoztatót');
  await page.setViewportSize({ width: 1280, height: 800 });
  assert.equal(await shown(page, '#tooSmall'), false);
  assert.ok(await shown(page, '#dlgHelp'), 'a súgó változatlanul nyitva');
  await page.keyboard.press('Escape');
  await page.click('#startBtn');
  await page.waitForSelector('#stage:not([hidden])');
  await page.setViewportSize({ width: 300, height: 240 });
  assert.equal(await shown(page, '#tooSmall'), false, 'kör közben nincs tájékoztató');
  assert.ok(await shown(page, '#stage'));
  await ctx.close();
});

test('túl kicsi képernyő: számbevitel közben (felugró billentyűzet) nem jelenik meg', async () => {
  const { page, ctx } = await open({ ...PHONE_LAND, viewport: { width: 740, height: 320 } });
  await page.focus('#countIn');
  await page.setViewportSize({ width: 740, height: 200 });
  assert.equal(await shown(page, '#tooSmall'), false);
  await page.$eval('#countIn', (e) => e.blur());
  assert.ok(await shown(page, '#tooSmall'));
  await ctx.close();
});

test('érintős oldalsáv (fekvő iPad): koppintás vált, a végighúzás görget és nem jelöl (3.1)', async () => {
  const { page, ctx } = await open(IPAD_LAND, { lastLists: [] });
  const items = page.locator('.nav-item');
  const sel = () => page.locator('.nav-item.sel').count();
  await page.waitForFunction(() => document.querySelectorAll('.nav-item.sel').length === 1);
  await items.nth(1).tap();
  await items.nth(2).tap();
  assert.equal(await sel(), 3);
  await items.nth(1).tap();
  assert.equal(await sel(), 2);
  assert.equal(await page.isVisible('#navHint'), false, 'érintésnél nincs egeres tipp');
  // végighúzás ujjal: nem jelöl (érintésnél a görgetés marad)
  const [a, c] = [await items.nth(3).boundingBox(), await items.nth(6).boundingBox()];
  const cdp = await ctx.newCDPSession(page);
  const pt = (b) => [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(a) });
  for (let k = 1; k <= 5; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + a.width / 2, y: a.y + a.height / 2 + (c.y - a.y) * k / 5 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(200);
  assert.equal(await sel(), 2, 'a végighúzás nem jelölt ki');
  await ctx.close();
});

test('egérrel az oldalsáv (3.1): kattintás vált, Shift tartomány, végighúzás; a tipp látszik', async () => {
  const { page, ctx } = await open(DESKTOP, { lastLists: [] });
  const items = page.locator('.nav-item');
  const sel = () => page.locator('.nav-item.sel').count();
  await page.waitForFunction(() => document.querySelectorAll('.nav-item.sel').length === 1);
  assert.equal(await page.textContent('#navHint'), 'Tipp: egérrel végighúzva több csomagot is kijelölhetsz egyszerre.');
  assert.ok(await page.isVisible('#navHint'));
  await items.nth(1).click();
  assert.equal(await sel(), 2, 'a kattintás hozzáad, nem cserél');
  await items.nth(4).click({ modifiers: ['Shift'] });
  assert.equal(await sel(), 5, '2–5. sor be');
  await items.nth(0).click();                 // az 1. ki
  assert.equal(await sel(), 4);
  // végighúzás a 7. sortól a 9.-ig: mindhárom be; a gomb felengedése után vége
  const box = async (i) => { const b = await items.nth(i).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await page.mouse.move(...await box(6)); await page.mouse.down();
  await page.mouse.move(...await box(8), { steps: 6 }); await page.mouse.up();
  assert.equal(await sel(), 7);
  // az oszlopból kilépve vége: a visszatérés már nem jelöl
  await page.mouse.move(...await box(6)); await page.mouse.down();       // a 7. sor ki
  assert.equal(await sel(), 6);
  await page.mouse.move(640, 400, { steps: 4 });
  await page.mouse.move(...await box(7), { steps: 4 }); await page.mouse.up();   // a 8. sor marad
  assert.equal(await sel(), 6);
  await ctx.close();
});

test('asztali elrendezés (3., kartyak-oszlop FK-1–FK-3, T-1): Kártyacsomagok → Kártyák → Játékok, azonos stílus, egy vonalban; a Kártyák alatt a Megjelenés', async () => {
  for (const opts of [{ viewport: { width: 1440, height: 900 } }, DESKTOP, SMALL]) {
    const { page, ctx } = await open(opts);
    const t = await page.$$eval('main h2.col-title', (hs) => hs.filter((h) => h.getBoundingClientRect().height > 0).map((h) => {
      const c = getComputedStyle(h), r = h.getBoundingClientRect();
      return { text: h.textContent.trim(), font: [c.fontSize, c.fontWeight, c.lineHeight, c.color].join(' '), top: r.top, bottom: r.bottom, h: r.height };
    }));
    assert.deepEqual(t.map((x) => x.text), ['Kártyacsomagok', 'Kártyák', 'Játékok']);
    assert.equal(t[0].font, '18px 600 26px rgb(30, 42, 50)');
    assert.ok(t.every((x) => x.font === t[0].font && x.h <= 27), 'azonos stílus, egy sorban');
    assert.ok(Math.max(...t.map((x) => x.top)) - Math.min(...t.map((x) => x.top)) <= 1, `a három cím egy vonalban: ${t.map((x) => x.top)}`);
    // a „Kártyák” a középső oszlop legelső eleme, a számláló a sorában; alatta a Megjelenés
    const g = await page.evaluate(() => {
      const inner = document.getElementById('edInner'), head = document.getElementById('cardsHead'), look = document.getElementById('look');
      const base = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().bottom; };
      return {
        first: inner.firstElementChild === head && head.nextElementSibling === look,
        countRight: document.getElementById('listCount').getBoundingClientRect().left > document.getElementById('previewH').getBoundingClientRect().left,
        countBase: Math.abs(base(document.getElementById('listCount')) - base(document.getElementById('previewH'))),
        below: head.getBoundingClientRect().bottom <= look.getBoundingClientRect().top,
      };
    });
    assert.deepEqual({ ...g, countBase: g.countBase < 4 }, { first: true, countRight: true, countBase: true, below: true });
    assert.equal(await page.locator('#lookH, h2:has-text("Megjelenés")').count(), 0, 'a Megjelenés nem oszlopcím');
    assert.equal(await page.locator('text=Ezekkel játszotok').count(), 0);
    assert.equal(await page.locator('#srcList, #srcAll, #srcListF, #srcAllF, .seg-src, #editLink, #listsEdit, #navHint[hidden] + .label').count(), 0);
    assert.equal(await page.locator('.sidebar .label').count(), 0, 'nincs régi LISTÁK felirat');
    assert.match(await page.textContent('#listCount'), /^\d+ kártya · \d+ csomag$/);
    assert.equal((await page.textContent('.only-note')).trim(), 'A játékban csak ezek a kártyák jöhetnek elő, semmi más.');
    assert.match(await page.textContent('#sourceInfo'), /^Frissítve: \d\d:\d\d$/);
    await ctx.close();
  }
});

test('telefon (4.1): „csak ezek” mondat, két sor előnézet; a „Mind a … tétel” helyben nyit és csuk, a lapot nem nyitja', async () => {
  for (const opts of [PHONE, PHONE_LAND]) {
    const { page, ctx } = await open(opts, { lastLists: ['45. oldal', 'Á-A-E'] });
    await page.waitForFunction(() => document.querySelectorAll('#pvBody .chip').length > 0);
    assert.ok(await page.isVisible('.pv-note'));
    assert.match(await page.textContent('#listsBtnNames'), /^45\. oldal, Á-A-E$/);
    const rows = () => page.$$eval('#pvBody .chip', (cs) => new Set(cs.filter((c) => {
      const b = document.getElementById('pvBody').getBoundingClientRect(), r = c.getBoundingClientRect();
      return r.bottom <= b.bottom + 0.5;
    }).map((c) => Math.round(c.getBoundingClientRect().top))).size);
    assert.equal(await rows(), opts === PHONE ? 2 : 3, 'összecsukva két (fekve három) sor látszik');
    const n = (await page.textContent('#pvMore')).match(/^Mind a (\d+) kártya megtekintése$/);
    assert.ok(n, await page.textContent('#pvMore'));
    await page.tap('#pvMore');
    assert.equal(await page.textContent('#pvMore'), 'Kevesebb');
    assert.equal(await page.getAttribute('#pvMore', 'aria-expanded'), 'true');
    assert.equal(await page.$eval('#dlgLists', (d) => d.open), false, 'nem nyitja meg a lapot');
    assert.deepEqual(await page.$$eval('#pvBody h3', (h) => h.map((x) => x.textContent)), ['45. oldal', 'Á-A-E'], 'csomagonként');
    await page.tap('#pvMore');
    assert.equal(await page.textContent('#pvMore'), n[0]);
    assert.ok(await inViewport(page, '#startBtn'));
    await ctx.close();
  }
});

// ---------- Keresd meg! (spec 4a.3, 12.4a; ellenőrzés 27–29.) ----------
const FIND = (cards) => ({ v: 4, mode: 'find', find: { cards, tasks: 3, level: 1 }, settings: { source: 'all' } });
/** Kör indítása, és a rács adatai: kártyák száma, oszlopok/sorok, a nyilak helye. */
async function findGrid(page) {
  await page.click('#startBtn');
  await page.waitForSelector('#findGrid .card');
  return page.evaluate(() => {
    const cs = [...document.querySelectorAll('#findGrid .card')].map((c) => c.getBoundingClientRect());
    const near = (a, b) => Math.abs(a - b) < 2;
    const cols = cs.filter((r) => near(r.top, cs[0].top)).length;
    const rows = new Set(cs.map((r) => Math.round(r.top))).size;
    const g = document.getElementById('findGrid').getBoundingClientRect();
    const [p, n] = ['cPrev', 'cNext'].map((id) => document.getElementById(id).getBoundingClientRect());
    const fs = [...document.querySelectorAll('#findGrid .card')].map((c) => getComputedStyle(c).fontSize);
    const inView = cs.every((r) => r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth);
    return { n: cs.length, cols, rows, w: cs[0].width, h: cs[0].height, grid: g.toJSON(), prev: p.toJSON(), next: n.toJSON(), fs: new Set(fs).size, inView };
  });
}

for (const [name, opts, cards, want] of [
  ['desktop 1280×800, 6 kártya', DESKTOP, 6, { n: 6, cols: 3, rows: 2 }],
  ['desktop 1280×800, 8 kártya', DESKTOP, 8, { n: 8, cols: 4, rows: 2 }],
  ['desktop 1280×800, 4 kártya', DESKTOP, 4, { n: 4, cols: 2, rows: 2 }],
  ['álló tablet, 8 kártya', TABLET, 8, { n: 8, cols: 2, rows: 4 }],
  ['mobil álló, 8 → 6 kártya', PHONE, 8, { n: 6, cols: 2, rows: 3 }],
  ['mobil fekvő, 8 → 6 kártya', PHONE_LAND, 8, { n: 6, cols: 3, rows: 2 }],
]) {
  test(`Keresd meg! ${name}: elrendezés (F-K10, F-K12)`, async () => {
    const { page, ctx, errors } = await open(opts, FIND(cards));
    const g = await findGrid(page);
    assert.deepEqual({ n: g.n, cols: g.cols, rows: g.rows }, want);
    assert.ok(g.inView, 'minden kártya a képernyőn');
    assert.equal(g.fs, 1, 'egy betűméret a feladaton belül');
    if (opts === PHONE_LAND) {
      assert.ok(g.prev.right <= g.grid.left && g.next.left >= g.grid.right, 'a nyilak a rács két oldalán');
      assert.ok(Math.abs((g.prev.top + g.prev.bottom) / 2 - 195) < 12, 'függőlegesen középen');
    } else {
      assert.ok(g.prev.top >= g.grid.bottom - 1, 'a nyilak a rács alatt');
    }
    if (opts === DESKTOP) assert.ok(g.grid.width <= 1040, 'desktopon legfeljebb 1040 px széles');
    if (opts === PHONE || opts === PHONE_LAND) {
      assert.ok(g.w >= 150 && g.h >= 130, `a kártya elég nagy egy 7 évesnek (${g.w}×${g.h})`);
      assert.equal((await stored(page)).find.cards, 8, 'a tárolt beállítás 8 marad');
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

test('Keresd meg! mobil: forgatás kör közben – a kártyaszám marad, az elrendezés vált', async () => {
  const { page, ctx } = await open(PHONE, FIND(6));
  const a = await findGrid(page);
  assert.deepEqual([a.cols, a.rows], [2, 3]);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => {
    const cs = [...document.querySelectorAll('#findGrid .card')];
    return cs.length === 6 && cs[1].getBoundingClientRect().top === cs[0].getBoundingClientRect().top
      && cs[2].getBoundingClientRect().top === cs[0].getBoundingClientRect().top;
  });
  await ctx.close();
});

test('Keresd meg! mobil szülői felület: 8 szürke, a címke figyelmeztet; fekvőben nincs minta', async () => {
  const { page, ctx } = await open(PHONE, FIND(8));
  assert.equal(await page.textContent('#cardsLegend'), 'Kártyák a képernyőn · telefonon max. 6');
  assert.equal(await page.getAttribute('#cards8', 'aria-disabled'), 'true');
  assert.equal(await page.isChecked('#cards6'), true);
  assert.equal(await page.textContent('#estimate'), '3 feladat · 6 kártya');
  await ctx.close();
  const l = await open(PHONE_LAND, FIND(4));
  assert.equal(await l.page.isVisible('#sampleBox'), false, 'mobil fekvőben a minta rejtve');
  assert.ok(await inViewport(l.page, '#startBtn'));
  await l.ctx.close();
});

test('Keresd meg! tablet: nincs telefonos korlát', async () => {
  const { page, ctx } = await open(TABLET, FIND(8));
  assert.equal(await page.textContent('#cardsLegend'), 'Kártyák a képernyőn');
  assert.equal(await page.getAttribute('#cards8', 'aria-disabled'), null);
  assert.equal(await page.isChecked('#cards8'), true);
  await ctx.close();
});

/* ---------- Haladás nézet (docs/haladas-specifikacio.md, 8.) ---------- */
// A listák a repó lists.txt-jéből jönnek; a napló a haladas-seed.mjs kitalált napi összesítőiből.
const PKEY = 'olvasoka-dev.haladas';
const SEED = { fluent: ['ma', 'mi', 'fa', 'fe', 'ló', 'ke-fe', 'pa', 'pi'], unsure: ['fó-ka', 'lu-fi', 'ká'], practice: ['fa-lu', 'fo-ci', 'ki', 'kó', 'pú'], low: ['te', 'me'], seenOnce: ['ce'] };
/** Sok tétel: a repó lists.txt-jének összes tétele (124) csoportokra osztva, 14 még nem olvasott. */
const MANY = (() => { const { items } = repoLists(); return { fluent: items.slice(0, 40), unsure: items.slice(40, 70), practice: items.slice(70, 100), low: items.slice(100, 110) }; })();

async function openProgress(opts, hash = '#haladas', seed = seedRoot(SEED)) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', ...opts });
  await ctx.addInitScript(([k, s, pk, p]) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem(k, JSON.stringify(s)); localStorage.setItem(pk, JSON.stringify(p)); sessionStorage.setItem('seeded', '1');
    }
  }, [KEY, { v: 4, hideHelp: true }, PKEY, seed]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + hash);
  // a nézet kész, és a listák (lists.txt) is betöltődtek
  await page.waitForFunction(() => document.querySelector('#haladas .hl-wrap h1') && document.querySelector('#listNav .nav-item'), null, { timeout: 15000 });
  await page.waitForFunction(() => !/olvasott a 0-ból/.test(document.getElementById('haladas').textContent));
  return { page, ctx, errors };
}

/** A nézet vízszintesen nem görget. */
const noHScroll = (page) => page.$eval('#haladas', (e) => e.scrollWidth <= e.clientWidth);
/** Minden látható link és gomb legalább 44 px magas. */
const smallTargets = (page) => page.$$eval('#haladas a, #haladas button', (es) => es
  .filter((e) => e.offsetParent).map((e) => [e.textContent.trim(), Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h < 44));
/** A látható szövegek kontrasztja a tényleges háttérrel (WCAG 1.4.3, 4,5:1). */
const lowContrast = (page) => page.$$eval('#haladas *', (es) => {
  const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bg = (e) => { for (let x = e; x; x = x.parentElement) { const c = rgb(getComputedStyle(x).backgroundColor); if (c.length === 3 || c[3] > 0) return c.slice(0, 3); } return [255, 255, 255]; };
  return es.filter((e) => e.offsetParent && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
    .map((e) => { const a = lum(rgb(getComputedStyle(e).color)), b = lum(bg(e)); return [e.textContent.trim().slice(0, 30), (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)]; })
    .filter(([, r]) => r < 4.5);
});
const cardTitles = (page) => page.$$eval('.hl-card h2', (h) => h.map((x) => x.textContent));
const tileCounts = (page) => page.$$eval('.hl-card', (cs) => cs.map((c) => c.querySelectorAll('.hl-tile').length));
const rects = (page, sel) => page.$$eval(sel, (es) => es.map((e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) }; }));
const view = (page) => page.getAttribute('#haladas', 'data-view');
const noRed = (page) => page.$$eval('#haladas *', (es) => !es.flatMap((e) => { const s = getComputedStyle(e); return [s.color, s.backgroundColor, s.borderTopColor]; })
  .some((c) => { const [r, g, b] = (c.match(/\d+/g) || []).map(Number); return r > 150 && g < 90 && b < 90; }));

test('Haladás asztali 1280×800: sorrend, négy kártya, Kevés adat teljes szélességben, „Mutasd mindet” egy vonalban', async () => {
  const { page, ctx, errors } = await openProgress(DESKTOP);
  assert.equal(await page.isVisible('#admin'), false, 'a szülői felület helyére lép');
  const order = await page.$$eval('.hl-wrap > *', (es) => es.map((e) => e.className || e.tagName));
  assert.deepEqual(order, ['hl-top', 'hl-cards', 'hl-lists', 'hl-how', 'hl-foot'], 'van csoportba sorolt kártya: nincs információs doboz');
  assert.equal(await page.textContent('#haladas h1'), 'Hogy halad az olvasás?');
  assert.equal(await page.textContent('.hl-sum'),
    'Eddig 19 kártyát olvasott a 124-ből. 16 már csoportba került: 8 megy, 3 még bizonytalan, 5-öt még gyakorolni kell. A többi 108 kártyáról még kevés az adat.');
  assert.deepEqual(await page.$$eval('.hl-sum strong', (s) => s.map((x) => x.textContent)), ['19 kártyát', '124', '16', '8', '3', '5', '108']);
  assert.equal(await page.isVisible('.hl-stat-btn'), false, 'asztalon a statisztika doboz nem csukható');
  assert.ok(await page.isVisible('.hl-stat >> text=Egy kártya csoportja idővel változhat, ez természetes.'));
  assert.deepEqual(await cardTitles(page), ['Megy', 'Még bizonytalan', 'Még gyakorolni kell', 'Kevés adat']);
  assert.deepEqual(await page.$$eval('.hl-count', (c) => c.map((x) => x.textContent)), ['8', '3', '5', '108']);
  assert.deepEqual(await page.$$eval('.hl-means', (c) => c.map((x) => x.textContent)), [
    'Az utóbbi 3 alkalommal takarás, megállítás és visszalépés nélkül olvasta, és nem akadt el rajta.',
    'Már olvasta segítség nélkül is, de néha még nehezen megy.',
    'Az utóbbi 5 alkalomból legalább 3-szor kellett segítség, vagy sokkal lassabban olvasta, mint a többi kártyát.',
    'Egy kártyáról csak akkor tudjuk a haladást megállapítani, ha legalább 3 különböző napon olvasta.',
  ]);
  assert.deepEqual(await tileCounts(page), [6, 3, 5, 0], 'asztalon legfeljebb 6 csempe; a Kevés adat kártyán nincs');
  const cards = await rects(page, '.hl-card');
  assert.equal(new Set(cards.slice(0, 3).map((r) => r.top)).size, 1, 'az 1–3. kártya egy sorban');
  assert.equal(new Set(cards.slice(0, 3).map((r) => r.height)).size, 1, 'egyforma magasan');
  const [grid] = await rects(page, '.hl-cards');
  assert.ok(cards[3].top > cards[0].bottom, 'a Kevés adat alattuk');
  assert.equal(cards[3].width, grid.width, 'teljes szélességben');
  const all = await rects(page, '.hl-all');
  assert.equal(all.length, 4, 'minden nem üres kártyán „Mutasd mindet”');
  assert.equal(new Set(all.slice(0, 3).map((r) => r.top)).size, 1, 'a linkek egy vonalban');
  const [lowText] = await rects(page, '.hl-low-text');
  assert.ok(all[3].left > lowText.right && Math.abs((all[3].top + all[3].bottom) / 2 - (lowText.top + lowText.bottom) / 2) < 4, 'a Kevés adat linkje jobbra, középen');
  assert.deepEqual(await page.$$eval('.hl-all', (a) => a.map((x) => [x.textContent, x.getAttribute('aria-label'), x.getAttribute('href')])), [
    ['Mutasd mindet', 'Megy: mind a 8 kártya', '#haladas/csoport/fluent'],
    ['Mutasd mindet', 'Még bizonytalan: mind a 3 kártya', '#haladas/csoport/unsure'],
    ['Mutasd mindet', 'Még gyakorolni kell: mind az 5 kártya', '#haladas/csoport/practice'],
    ['Mutasd mindet', 'Kevés adat: mind a 108 kártya', '#haladas/csoport/lowdata'],
  ]);
  assert.deepEqual(await page.$$eval('.hl-card', (cs) => cs.map((c) => getComputedStyle(c).borderTopColor)),
    ['rgb(46, 107, 102)', 'rgb(141, 189, 182)', 'rgb(231, 185, 106)', 'rgb(189, 180, 164)']);
  // listánként: négy rész, 2 px rés, kiadják a sáv szélességét; a címke mind a négy számot tartalmazza
  const bars = await page.$$eval('.hl-bar', (bs) => bs.map((b) => {
    const r = b.getBoundingClientRect(), spans = [...b.children].map((s) => s.getBoundingClientRect());
    return { label: b.getAttribute('aria-label'), parts: [...b.children].map((s) => s.dataset.group), fill: spans.reduce((s, x) => s + x.width, 0) + 2 * (spans.length - 1), width: r.width };
  }));
  for (const b of bars) {
    assert.ok(Math.abs(b.fill - b.width) < 1.5, `${b.label}: ${b.fill} / ${b.width}`);
    assert.match(b.label, /^.+: (\d+ megy, \d+ még bizonytalan, \d+ még gyakorolni kell, \d+ kevés adat, \d+ kártyából|\d+ kártyából mindegyikről kevés az adat)$/);
  }
  const p45 = bars.find((b) => b.label.startsWith('45. oldal'));
  assert.deepEqual(p45.parts, ['fluent', 'unsure', 'practice', 'lowdata']);
  assert.equal(bars.find((b) => b.label.startsWith('Két szótagú')).label, 'Két szótagú szavak: 19 kártyából mindegyikről kevés az adat');
  assert.deepEqual(bars.find((b) => b.label.startsWith('Két szótagú')).parts, ['lowdata'], 'a 0 darabos részek nincsenek');
  assert.equal(await page.textContent('.hl-lists .hl-muted'), 'A szürke rész: erről a kártyáról még kevés az adat.');
  assert.equal(await page.$$eval('.hl-how p', (p) => p.length), 2);
  assert.match(await page.textContent('.hl-how'), /A tempót mindig a gyereked saját tempójához méri/);
  assert.doesNotMatch(await page.textContent('.hl-how'), /akkor „megy”/);
  assert.equal(await page.textContent('.hl-foot'), 'Az adatok csak ezen az eszközön vannak.');
  const text = await page.textContent('#haladas');
  assert.doesNotMatch(text, /[–—]/, 'gondolatjel');
  assert.doesNotMatch(text, /Egyre jobban|Gyakoroljuk még|Már megy|további tétel|Mi segíthet|Szerepel|Még kevés adat a trendekhez/);
  assert.doesNotMatch(text, /Átvitel|Export|Import|sorozat|pont/i, 'nincs export, sorozat, pontszám');
  assert.ok(await noRed(page), 'nincs piros');
  assert.deepEqual(await smallTargets(page), []);
  assert.deepEqual(await lowContrast(page), []);
  assert.ok(await noHScroll(page));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Haladás első nap: információs doboz; üres kártyák szaggatott kerettel, link nélkül; Kevés adat linkkel', async () => {
  const { page, ctx, errors } = await openProgress(DESKTOP, '#haladas', seedRoot({ seenOnce: ['ma', 'mi', 'fa'], low: ['fe'] }));
  const order = await page.$$eval('.hl-wrap > *', (es) => es.map((e) => e.className || e.tagName));
  assert.deepEqual(order, ['hl-top', 'hl-info', 'hl-cards', 'hl-lists', 'hl-how', 'hl-foot']);
  assert.equal(await page.textContent('.hl-sum'), 'Eddig 4 kártyát olvasott a 124-ből. Még mind a 124 kártyáról kevés az adat.');
  assert.equal(await page.textContent('.hl-info'), 'Az első kártyák legkorábban a 3. napon kerülnek csoportba.');
  assert.equal(await page.getAttribute('.hl-info', 'role'), 'status');
  assert.ok(await page.$eval('.hl-info svg', (s) => s.getAttribute('aria-hidden') === 'true'));
  assert.equal(await page.$eval('.hl-info', (e) => getComputedStyle(e).color), await page.$eval('.hl-sum', (e) => getComputedStyle(e).color), 'nem figyelmeztetés-színű');
  const empty = await page.$$eval('.hl-card[data-empty]', (cs) => cs.map((c) => {
    const s = getComputedStyle(c), n = getComputedStyle(c.querySelector('.hl-count'));
    return { g: c.dataset.group, border: s.borderLeftStyle, top: s.borderTopStyle, bg: s.backgroundColor, opacity: s.opacity, weight: n.fontWeight, none: c.querySelector('.hl-none')?.textContent, link: !!c.querySelector('.hl-all') };
  }));
  assert.deepEqual(empty.map((e) => e.g), ['fluent', 'unsure', 'practice']);
  for (const e of empty) {
    assert.deepEqual([e.border, e.top, e.bg, e.opacity, e.weight, e.none, e.link], ['dashed', 'solid', 'rgba(0, 0, 0, 0)', '1', '400', 'Még nincs ilyen kártya.', false], e.g);
  }
  assert.equal(await page.textContent('.hl-low .hl-count'), '124');
  assert.equal(await page.getAttribute('.hl-low .hl-all', 'aria-label'), 'Kevés adat: mind a 124 kártya');
  assert.deepEqual(await smallTargets(page), []);
  assert.deepEqual(await lowContrast(page), []);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Haladás még semmi nincs: a felhívó mondat; az információs doboz is látszik', async () => {
  const { page, ctx } = await openProgress(PHONE, '#haladas', seedRoot({}));
  assert.equal(await page.textContent('.hl-sum'), 'Kezdd el használni a programot, hogy láthasd a haladást!');
  assert.ok(await page.isVisible('.hl-info'));
  assert.ok(await noHScroll(page));
  await ctx.close();
});

test('Haladás álló telefon 390×844: a statisztika doboz csukva, billentyűvel nyitható; 4 csempe; négy kártya egymás alatt', async () => {
  const { page, ctx } = await openProgress(PHONE);
  const btn = page.locator('.hl-stat-btn');
  assert.equal(await btn.getAttribute('aria-expanded'), 'false');
  assert.equal(await btn.getAttribute('aria-controls'), 'hlStatMore');
  assert.equal(await page.isVisible('#hlStatMore'), false);
  assert.match(await btn.textContent(), /Ez csak statisztika.*Bővebben ▾/);
  assert.ok(await page.isVisible('.hl-stat >> text=Többet számít, amit te látsz'), 'az első mondat látszik');
  await btn.focus();
  await page.keyboard.press('Enter');
  assert.equal(await btn.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.isVisible('#hlStatMore'), true);
  assert.match(await page.textContent('#hlStatMore'), /Egy kártya csoportja idővel változhat, ez természetes\.$/);
  assert.deepEqual(await tileCounts(page), [4, 3, 4, 0]);
  const cards = await rects(page, '.hl-card');
  assert.deepEqual(await cardTitles(page), ['Megy', 'Még bizonytalan', 'Még gyakorolni kell', 'Kevés adat']);
  for (let k = 1; k < 4; k++) assert.ok(cards[k].top > cards[k - 1].bottom, 'egymás alatt');
  const all = await page.$$eval('.hl-card', (cs) => cs.map((c) => {
    const a = c.querySelector('.hl-all').getBoundingClientRect(), r = c.getBoundingClientRect(), s = getComputedStyle(c);
    return Math.round(r.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - 2 - a.width);
  }));
  assert.deepEqual(all, [0, 0, 0, 0], 'a „Mutasd mindet” teljes szélességű');
  assert.deepEqual(await smallTargets(page), []);
  assert.deepEqual(await lowContrast(page), []);
  assert.ok(await noHScroll(page));
  await ctx.close();
});

test('Haladás fekvő telefon 844×390: összefoglaló és statisztika egymás mellett, három kártya egy sorban, alatta a Kevés adat', async () => {
  const { page, ctx } = await openProgress(PHONE_LAND);
  const [head, stat] = await page.$$eval('.hl-top > *', (es) => es.map((e) => e.getBoundingClientRect()).map((r) => ({ top: Math.round(r.top), left: r.left, right: r.right })));
  assert.ok(stat.left >= head.right, 'egymás mellett');
  assert.equal(await page.isVisible('.hl-stat-btn'), false, 'fekvőben mindig nyitva');
  const cards = await rects(page, '.hl-card');
  assert.equal(new Set(cards.slice(0, 3).map((r) => r.top)).size, 1);
  assert.ok(cards[3].top > cards[0].bottom);
  assert.equal(cards[3].width, (await rects(page, '.hl-cards'))[0].width);
  assert.deepEqual(await tileCounts(page), [3, 3, 3, 0]);
  const left = await page.$eval('.hl-cards', (e) => e.getBoundingClientRect().left);
  assert.ok(left >= 48, `oldalsó margó: ${left}`);
  assert.deepEqual(await smallTargets(page), []);
  assert.deepEqual(await lowContrast(page), []);
  assert.ok(await noHScroll(page));
  await ctx.close();
});

test('Haladás csoport oldala (Megy, 40 tétel): cím, a kártya szövege, minden tétel a sorrendben, lábléc', async () => {
  for (const opts of [DESKTOP, PHONE]) {
    const { page, ctx, errors } = await openProgress(opts, '#haladas/csoport/fluent', seedRoot(MANY));
    assert.equal(await view(page), 'group');
    assert.equal(await page.textContent('.hl-back'), '← Vissza az áttekintéshez');
    assert.equal(await page.textContent('#haladas h1'), 'Megy: 40 kártya');
    assert.equal(await page.$eval('.hl-group', (e) => getComputedStyle(e).borderTopColor), 'rgb(46, 107, 102)');
    assert.equal(await page.textContent('.hl-group .hl-means'), 'Az utóbbi 3 alkalommal takarás, megállítás és visszalépés nélkül olvasta, és nem akadt el rajta.');
    assert.deepEqual(await page.$$eval('.hl-group .hl-tile', (t) => t.map((x) => x.textContent)), MANY.fluent, 'mind, a listák sorrendjében (azonos utolsó nap)');
    assert.equal(await page.$('.hl-sub'), null, 'listánkénti csoportosítás nincs');
    assert.equal(await page.textContent('.hl-foot'), 'Ez csak statisztika. Többet számít, amit te látsz, és amit a gyereked érez.');
    assert.deepEqual(await smallTargets(page), []);
    assert.deepEqual(await lowContrast(page), []);
    assert.ok(await noHScroll(page));
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('Haladás csoport oldala (Kevés adat): két alcím a számokkal; üres résznek nincs alcíme', async () => {
  const { page, ctx } = await openProgress(DESKTOP, '#haladas/csoport/lowdata', seedRoot(MANY));
  assert.equal(await page.textContent('#haladas h1'), 'Kevés adat: 24 kártya');
  assert.deepEqual(await page.$$eval('.hl-sub h2', (h) => h.map((x) => x.textContent)), ['Olvasta, még kevés napon (10)', 'Még nem olvasta (14)']);
  assert.deepEqual(await page.$$eval('.hl-sub', (s) => s.map((x) => x.querySelectorAll('.hl-tile').length)), [10, 14]);
  await ctx.close();
  const { page: p2, ctx: c2 } = await openProgress(DESKTOP, '#haladas/csoport/lowdata', seedRoot({ low: ['ma'], fluent: repoLists().items.filter((x) => x !== 'ma') }));
  assert.deepEqual(await p2.$$eval('.hl-sub h2', (h) => h.map((x) => x.textContent)), ['Olvasta, még kevés napon (1)']);
  await c2.close();
});

test('Haladás: a tétel részleteiből visszalépve az előző görgetési pozíció áll vissza; előre lépve a tetejére', async () => {
  const { page, ctx } = await openProgress({ ...PHONE, viewport: { width: 390, height: 520 } }, '#haladas', seedRoot(MANY));
  const scroll = () => page.$eval('#haladas', (e) => Math.round(e.scrollTop));
  await page.locator('.hl-card[data-group=fluent] .hl-all').scrollIntoViewIfNeeded();
  const ov = await scroll();
  assert.ok(ov > 0, 'az áttekintés is le van görgetve');
  await page.click('.hl-card[data-group=fluent] .hl-all');
  await page.waitForFunction(() => document.getElementById('haladas').dataset.view === 'group');
  assert.equal(await scroll(), 0, 'előre lépve a tetején');
  const last = page.locator('.hl-group .hl-tile').last();
  await last.scrollIntoViewIfNeeded();
  const before = await scroll();
  assert.ok(before > 100, `legörgetve: ${before}`);
  const name = await last.textContent();
  await last.click();
  await page.locator('.hl-big').waitFor();
  assert.equal(await page.textContent('.hl-big'), name);
  assert.equal(await scroll(), 0, 'a részletek a tetején');
  await page.click('.hl-back');                            // ← Vissza: a csoporthoz, ugyanoda
  await page.waitForFunction(() => document.getElementById('haladas').dataset.view === 'group');
  assert.equal(await scroll(), before);
  await last.click();
  await page.locator('.hl-big').waitFor();
  await page.keyboard.press('Escape');                     // Esc: ugyanígy
  await page.waitForFunction(() => document.getElementById('haladas').dataset.view === 'group');
  assert.equal(await scroll(), before);
  await page.goForward();                                 // böngésző előre, majd vissza
  await page.locator('.hl-big').waitFor();
  await page.goBack();
  await page.waitForFunction(() => document.getElementById('haladas').dataset.view === 'group');
  assert.equal(await scroll(), before);
  await page.click('.hl-back');                            // az áttekintéshez: ott is visszaáll
  await page.waitForFunction(() => document.getElementById('haladas').dataset.view === 'overview');
  assert.equal(await scroll(), ov);
  await page.click('.hl-card[data-group=fluent] .hl-all');   // újra megnyitva (előre): a tetején
  await page.waitForFunction(() => document.getElementById('haladas').dataset.view === 'group');
  assert.equal(await scroll(), 0);
  await ctx.close();
});

test('Haladás tétel részletei: fő mondat, tények, pöttyök alkalomszámmal; asztalon egymás alatt, fekvőben két oszlop', async () => {
  const { page, ctx, errors } = await openProgress(DESKTOP, '#haladas/tetel/fa-lu');
  assert.equal(await view(page), 'item');
  assert.equal(await page.textContent('.hl-back'), '← Vissza az áttekintéshez');
  assert.equal(await page.textContent('.hl-big'), 'fa-lu');
  assert.match(await page.$eval('.hl-big', (e) => getComputedStyle(e).fontFamily), /^Arial/);
  assert.equal(await page.textContent('.hl-main h1'), 'Még gyakorolni kell');
  assert.equal(await page.textContent('.hl-reason'), 'Az utóbbi 5 alkalomból 4-szer kellett segítség.');
  assert.match(await page.textContent('.hl-facts'), /^Eddig 7 alkalommal olvasta, 7 különböző napon\. Először: [a-zá-ú]+\. \d+\.$/);
  assert.deepEqual(await page.$$eval('.hl-facts strong', (s) => s.map((x) => x.textContent)), ['7', '7']);
  assert.equal(await page.$eval('.hl-facts', (e) => getComputedStyle(e).borderTopStyle), 'solid', 'vékony vonal választja el');
  assert.equal(await page.$$eval('.hl-dots li', (l) => l.length), 7);
  assert.equal(await page.$$eval('.hl-dots .hl-dot.helped', (l) => l.length), 6);
  assert.match(await page.getAttribute('.hl-dots li', 'aria-label'), /^[a-zá-ú]+\. \d+\., 1 alkalom, segítséggel$/);
  assert.equal(await page.textContent('.hl-foot'), 'Ez csak statisztika. Többet számít, amit te látsz, és amit a gyereked érez ennél a kártyánál.');
  assert.doesNotMatch(await page.textContent('#haladas'), /Szerepel|Mi segíthet|Még \d+ napon/);
  const [main, side] = await page.$$eval('.hl-main, .hl-side', (es) => es.map((e) => e.getBoundingClientRect().top));
  assert.ok(side > main, 'asztalon egymás alatt');
  assert.deepEqual(await smallTargets(page), []);
  assert.deepEqual(await lowContrast(page), []);
  await page.setViewportSize(PHONE_LAND.viewport);
  await page.waitForFunction(() => document.getElementById('haladas').dataset.layout === 'land');
  const [m2, s2] = await page.$$eval('.hl-main, .hl-side', (es) => es.map((e) => e.getBoundingClientRect()));
  assert.ok(s2.left >= m2.right && Math.abs(s2.top - m2.top) < 2, 'fekvőben két oszlop');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Haladás tétel részletei: segítséggel és anélkül is olvasott nap félig sárga, félig fehér pötty; jelmagyarázat', async () => {
  const { page, ctx, errors } = await openProgress(DESKTOP, '#haladas/tetel/ma');   // napok: '01', '00', '0', '0'
  assert.deepEqual(await page.$$eval('.hl-dots .hl-dot', (d) => d.map((x) => x.className)), ['hl-dot mixed', 'hl-dot', 'hl-dot', 'hl-dot']);
  assert.match(await page.getAttribute('.hl-dots li', 'aria-label'), /^[a-zá-ú]+\. \d+\., 2 alkalom, segítséggel és anélkül is$/);
  const half = await page.$eval('.hl-dots .hl-dot.mixed', (e) => {
    const b = getComputedStyle(e, '::before'), s = getComputedStyle(e);
    return { inner: e.clientWidth, before: parseFloat(b.width), left: parseFloat(b.left), top: parseFloat(b.top), color: b.backgroundColor, bg: s.backgroundColor,
      border: [s.borderTopColor, s.borderRightColor, s.borderBottomColor, s.borderLeftColor], bw: s.borderLeftWidth };
  });
  assert.equal(half.before, half.inner / 2, 'a kereten belül középen elfelezve');
  assert.deepEqual([half.left, half.top], [0, 0], 'a sárga fél a kereten belül van');
  assert.deepEqual([half.color, half.bg], ['rgb(231, 185, 106)', 'rgb(255, 255, 255)'], 'bal fele sárga, jobb fele fehér');
  assert.deepEqual(half.border, Array(4).fill('rgb(46, 107, 102)'), 'körben zöld keret, a bal felén is');
  assert.equal(half.bw, '2px');
  assert.deepEqual(await page.$$eval('.hl-legend > span', (s) => s.map((x) => `${x.querySelector('.hl-dot').className}: ${x.innerText.trim()}`)),
    ['hl-dot helped: segítséggel olvasta', 'hl-dot: segítség nélkül', 'hl-dot mixed: segítséggel és anélkül is']);
  await page.setViewportSize(PHONE_LAND.viewport);
  await page.waitForFunction(() => document.getElementById('haladas').dataset.layout === 'land');
  assert.deepEqual(await page.$$eval('.hl-legend > span', (s) => s.map((x) => x.innerText.trim())), ['segítséggel', 'segítség nélkül', 'vegyesen']);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Haladás tétel részletei: Még bizonytalan és Kevés adat; még nem olvasott tétel', async () => {
  const cases = [
    ['fó-ka', 'Még bizonytalan', 'Már olvasta segítség nélkül is, de néha még kell hozzá segítség.', /^Eddig 4 alkalommal olvasta, 3 különböző napon\./],
    ['te', 'Kevés adat', 'Egy kártyáról csak akkor tudjuk a haladást megállapítani, ha legalább 3 különböző napon olvasta.', /^Eddig 3 alkalommal olvasta, 2 különböző napon\./],
    ['ma', 'Megy', 'Az utóbbi 3 alkalommal takarás, megállítás és visszalépés nélkül olvasta, és nem akadt el rajta.', /^Eddig 6 alkalommal olvasta, 4 különböző napon\./],
  ];
  for (const [item, title, reason, fact] of cases) {
    const { page, ctx } = await openProgress(PHONE, `#haladas/tetel/${encodeURIComponent(item)}`);
    assert.equal(await page.textContent('.hl-main h1'), title, item);
    assert.equal(await page.textContent('.hl-reason'), reason, item);
    assert.match(await page.textContent('.hl-facts'), fact, item);
    assert.deepEqual(await lowContrast(page), [], item);
    await ctx.close();
  }
  const { page, ctx } = await openProgress(DESKTOP, '#haladas/tetel/t%C3%B3');
  assert.equal(await page.textContent('.hl-main h1'), 'Kevés adat');
  assert.equal(await page.textContent('.hl-unread'), 'Még nem olvasta.');
  assert.equal(await page.$('.hl-facts'), null);
  assert.equal(await page.$('.hl-days'), null);
  assert.equal(await page.$eval('.hl-main', (e) => getComputedStyle(e).borderTopColor), 'rgb(189, 180, 164)');
  await ctx.close();
});

for (const [w, h] of [[320, 256], [320, 568], [568, 256]]) {
  test(`Haladás ${w}×${h} (a legkisebb támogatott méret körül): nem lóg ki, minden elérhető`, async () => {
    for (const hash of ['#haladas', '#haladas/csoport/practice', '#haladas/csoport/lowdata', '#haladas/tetel/fa-lu']) {
      const { page, ctx } = await openProgress({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true }, hash);
      assert.ok(await noHScroll(page), `${hash}: vízszintes görgetés`);
      assert.deepEqual(await smallTargets(page), [], hash);
      await ctx.close();
    }
  });
}

test('fejléc: a Haladás gomb minden méretben látszik, legalább 44 px; telefonon csak ikon', async () => {
  for (const opts of [DESKTOP, PHONE, PHONE_LAND]) {
    const { page, ctx } = await open(opts);
    const r = await page.$eval('#progressBtn', (b) => { const x = b.getBoundingClientRect(); return { w: x.width, h: x.height, right: x.right, vw: innerWidth }; });
    assert.ok(r.w > 0 && r.right <= r.vw, JSON.stringify(r));
    if (opts !== DESKTOP) assert.ok(r.h >= 44, `${r.h}`);
    assert.equal(await page.getAttribute('#progressBtn', 'title'), 'Haladás');
    await ctx.close();
  }
});

/* ================= Első lépések (bemutató; docs/bemutato-specifikacio.md, 3., 7.) ================= */
// Minden lépésben: a buborék teljesen látszik, nem takarja a célelemet, és a célelem a lyukon át kattintható.

const TOUR_TARGET = { 2: '#modeTabs', 3: '#progressBtn', 4: '#startBtn' };
/** A bemutató aktuális lépésének mérése: buborék, célelem, a célelem közepén lévő elem. */
const tourGeometry = (page, sel) => page.evaluate((s) => {
  const b = document.querySelector('.tour-bubble').getBoundingClientRect();
  const t = document.querySelector(s);
  const r = t.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return {
    bubble: b.toJSON(), target: r.toJSON(), view: { w: document.documentElement.clientWidth, h: innerHeight },
    hitInside: Boolean(hit && t.contains(hit)), side: document.querySelector('.tour-bubble').dataset.side,
  };
}, sel);
const tourStep = (page) => page.$eval('.tour-eyebrow', (e) => e.textContent);
const firstListTarget = (page) => page.evaluate(() => ['sidebar', 'listChecks', 'listsBtn']
  .find((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.width > 0 && r.height > 0; }));

for (const [name, opts, list] of [
  ['1280×800', DESKTOP, 'sidebar'],
  ['820×1180 (álló tablet)', TABLET, 'listChecks'],
  ['390×844 (telefon)', PHONE, 'listsBtn'],
  ['844×390 (fekvő telefon)', PHONE_LAND, 'listsBtn'],
]) {
  test(`bemutató ${name}: minden lépésben a buborék teljesen látszik, nem takarja a célelemet, a célelem kattintható`, async () => {
    const { page, ctx, errors } = await open(opts, { hideHelp: false }, { tour: true });
    // a nyitóoldal gombjával érkezve a bemutató üdvözlő ablak nélkül indul (docs/nyitooldal-specifikacio.md, 4.)
    assert.equal(await page.$('#dlgWelcome'), null, 'nincs üdvözlő ablak');
    await page.waitForSelector('.tour-bubble:not([hidden])');
    assert.equal(await firstListTarget(page), list, 'az 1. lépés célelme az elrendezés szerint');
    for (let n = 1; n <= 4; n++) {
      assert.equal(await tourStep(page), `Első lépések · ${n}/4`);
      await page.waitForTimeout(260);            // az áttűnés és a görgetés után
      const g = await tourGeometry(page, n === 1 ? `#${list}` : TOUR_TARGET[n]);
      const b = g.bubble, t = g.target;
      assert.ok(b.left >= 0 && b.top >= 0 && b.right <= g.view.w + 0.5 && b.bottom <= g.view.h + 0.5,
        `${n}. lépés: a buborék az ablakon belül (${JSON.stringify(b)})`);
      const overlap = !(b.right <= t.left || b.left >= t.right || b.bottom <= t.top || b.top >= t.bottom);
      assert.equal(overlap, false, `${n}. lépés: a buborék nem takarja a célelemet (${g.side})`);
      assert.ok(g.hitInside, `${n}. lépés: a célelem közepe kattintható`);
      if (opts.viewport.width < 600) {
        assert.equal(Math.round(b.left), 16, 'telefonon 16 px margó');
        assert.equal(Math.round(b.width), opts.viewport.width - 32, 'telefonon teljes szélesség');
      }
      if (n < 4) await page.click('#tourNext');
    }
    for (const id of ['#tourSkip', '#tourNext']) {
      const h = await page.$eval(id, (e) => e.getBoundingClientRect().height);
      assert.ok(h >= 44, `${id} legalább 44 px magas`);
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

test('bemutató: átméretezéskor a célelem és a szöveg az új elrendezéshez igazodik', async () => {
  const { page, ctx } = await open(DESKTOP, { hideHelp: false }, { tour: true });
  await page.waitForSelector('.tour-bubble:not([hidden])');
  assert.match(await page.textContent('#tourText'), /^Válaszd ki a kártyacsomagokat/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => /^Koppints ide/.test(document.getElementById('tourText').textContent));
  const g = await tourGeometry(page, '#listsBtn');
  assert.ok(g.hitInside, 'a lyuk az új célelemen');
  assert.equal(g.side, 'below');
  await ctx.close();
});

test('bemutató: a túl kicsi képernyő (320 × 256 alatt) alatt nem látszik', async () => {
  const { page, ctx } = await open(DESKTOP, { hideHelp: false }, { tour: true });
  await page.waitForSelector('.tour-bubble:not([hidden])');
  await page.setViewportSize({ width: 1270, height: 240 });
  assert.ok(await shown(page, '#tooSmall'));
  for (const sel of ['.tour-bubble', '.tour-scrim', '.tour-ring']) assert.equal(await shown(page, sel), false, sel);
  await page.setViewportSize({ width: 1280, height: 800 });
  assert.ok(await shown(page, '.tour-bubble'), 'nagyobb ablakban visszajön');
  await ctx.close();
});

test('bemutató: 320 × 400 alatti, de a minimumnál nagyobb ablakban is magától indul (döntés 2026-11-13)', async () => {
  const { page, ctx } = await open({ ...PHONE_LAND, viewport: { width: 568, height: 320 } }, { hideHelp: false }, { tour: true });
  await page.waitForSelector('.tour-bubble:not([hidden])');
  await ctx.close();
});

test('bemutató 1024×600: az 1. lépés a teljes Kártyacsomagok oszlopot emeli ki, és nem görgeti le', async () => {
  const { page, ctx } = await open(SMALL, { hideHelp: false }, { tour: true });
  await page.waitForSelector('.tour-bubble:not([hidden])');
  await page.waitForTimeout(260);
  const st = await page.evaluate(() => {
    const s = document.getElementById('sidebar'), r = s.getBoundingClientRect(), ring = document.querySelector('.tour-ring').getBoundingClientRect();
    return { scroll: s.scrollTop, overflows: s.scrollHeight > s.clientHeight, ring: ring.toJSON(), side: r.toJSON(), vw: innerWidth, vh: innerHeight };
  });
  assert.ok(st.overflows, 'ezen a méreten a csomagoszlop görgethető (különben a teszt nem mond semmit)');
  assert.equal(st.scroll, 0, 'nem görgetett le');
  assert.ok(st.ring.left <= st.side.left + 2 && st.ring.right >= st.side.right - 1 && st.ring.top <= st.side.top, 'a gyűrű az egész oszlopon');
  assert.ok(st.ring.left >= 0 && st.ring.bottom <= st.vh, 'a gyűrű az ablakon belül');
  await ctx.close();
});

test('Keresd meg!: „Feladatok a körben” ugyanolyan stílusú, mint a „Tételek a körben”; a címke „Kártyák a képernyőn”', async () => {
  for (const opts of [DESKTOP, TABLET, PHONE]) {
    const { page, ctx } = await open(opts);
    const look = () => page.$eval('.settings:not([hidden]) .ctl-count label', (l) => { const c = getComputedStyle(l); return [c.fontSize, c.fontWeight, c.color]; });
    const read = await look();
    await (opts.hasTouch ? page.tap('#tabFind') : page.click('#tabFind'));
    assert.deepEqual(await look(), read, 'azonos betűméret, vastagság és szín');
    assert.match(await page.textContent('#cardsLegend'), /^Kártyák a képernyőn/);
    const lg = await page.$eval('#cardsLegend', (e) => e.getBoundingClientRect().height);
    assert.ok(lg < 26, `a címke egy sorban (${lg} px)`);
    await ctx.close();
  }
});

/* ---------- Megjelenés (docs/megjelenes-specifikacio.md, L-1, L-3, L-4, L-6, L-7) ---------- */
/** Az oldalon nincs vízszintes görgetés, és a Megjelenés egyik eleme sem lóg ki az ablakból. */
const noOverflow = (page) => page.evaluate(() => {
  const out = [...document.querySelectorAll('#look, #look *')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && (r.left < -0.5 || r.right > innerWidth + 0.5);
  }).map((e) => e.id || e.className);
  return { scroll: document.documentElement.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth, out };
});

test('Megjelenés asztali (L-1, ÖM-5): kinyitva kártya, 140 px-es felirat-oszlop, 260 px-es vezérlők, alapvonalra igazítva; 1024 px-en egymás alatt', async () => {
  for (const opts of [DESKTOP, SMALL]) {
    const { page, ctx, errors } = await open(opts, { look: { color: 'sound', mark: 'outline' } });
    assert.equal(await page.getAttribute('#lookRow', 'aria-expanded'), 'false', 'csukva indul (ÖM-3)');
    await page.click('#lookRow');
    const g = await page.evaluate(() => {
      const look = document.getElementById('look'), c = getComputedStyle(look);
      // alapvonal: azonos betűnél és méretnél a szöveg sordobozának alja (a feliratok és a gombok 14 px-es UI-betűk)
      const base = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().bottom; };
      const labels = ['lookColorL', 'lookMarkL', 'lookSampleL'].map((id) => document.getElementById(id));
      const ctl = [...document.querySelectorAll('#look .look-seg')];
      return {
        bg: c.backgroundColor, border: c.borderTopWidth + ' ' + c.borderTopColor, radius: c.borderTopLeftRadius,
        label: labels.map((l) => [getComputedStyle(l).fontSize, getComputedStyle(l).color, Math.round(l.getBoundingClientRect().width)]),
        seg: ctl.map((x) => Math.round(x.getBoundingClientRect().width)),
        gap: labels.slice(0, 2).map((l, k) => Math.abs(base(l) - base(ctl[k].querySelector('span')))),
        // a Minta (26 px-es tételbetű) a rács alapvonal-igazításával áll a felirat mellett
        sample: getComputedStyle(document.querySelector('#look .look-grid')).alignItems === 'baseline'
          && labels[2].getBoundingClientRect().top >= document.getElementById('lookSample').getBoundingClientRect().top
          && labels[2].getBoundingClientRect().bottom <= document.getElementById('lookSample').getBoundingClientRect().bottom,
        row: getComputedStyle(document.getElementById('lookRow')).display,
        head: (({ fontSize, fontWeight, color }) => [fontSize, fontWeight, color])(getComputedStyle(document.getElementById('lookRowL'))),
        grid: Math.round(document.querySelector('#look .look-grid').getBoundingClientRect().width),
        stacked: labels.slice(0, 2).every((l, k) => l.getBoundingClientRect().bottom <= ctl[k].getBoundingClientRect().top),
      };
    });
    assert.equal(g.bg, 'rgb(251, 248, 242)', '--field háttér');
    assert.equal(g.border, '1px rgb(217, 207, 190)', '--line keret');
    assert.equal(g.radius, '10px');
    assert.deepEqual(g.label.map((x) => x.slice(0, 2)), Array(3).fill(['14px', 'rgb(30, 42, 50)']));
    if (opts === DESKTOP) {
      assert.ok(g.label.every((x) => x[2] <= 140), `felirat-oszlop: ${g.label.map((x) => x[2])}`);
      assert.deepEqual(g.seg, [260, 260]);
      assert.ok(g.gap.every((d) => d < 2), `alapvonal: ${g.gap}`);
      assert.ok(g.sample, 'a Minta felirata a minta mellett, alapvonalra igazítva');
    } else {
      // 1024 px: a középső oszlopba nem fér a 140 + 260 px-es sor; a felirat a vezérlő fölött, a vezérlő teljes szélességű
      assert.ok(g.stacked, 'a felirat a vezérlő fölött');
      assert.ok(g.seg.every((w) => w === g.grid), `a vezérlő kitölti a kártyát: ${g.seg} / ${g.grid}`);
    }
    assert.equal(g.row, 'flex', 'asztalon is sor (ÖM-1)');
    assert.deepEqual(g.head, ['15px', '600', 'rgb(30, 42, 50)'], 'kinyitva a sor a kártya fejléce (ÖM-5)');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('Megjelenés álló tablet (L-3, FK-4, ÖM-5): a csomagok és a Kártyák cím alatt összecsukott sor; kinyitva a két vezérlő egymás mellett, alattuk a Minta, 44 px-es gombok', async () => {
  const { page, ctx } = await open(TABLET, { lastLists: ['45. oldal'] });
  assert.equal(await page.isVisible('#lookBody'), false, 'csukva indul');
  await page.tap('#lookRow');
  const g = await page.evaluate(() => {
    const r = (id) => document.getElementById(id).getBoundingClientRect();
    const segs = [...document.querySelectorAll('#look .look-seg')].map((x) => x.getBoundingClientRect());
    return {
      parent: document.getElementById('look').parentElement.id,
      order: [r('listPick').bottom <= r('cardsHead').top, r('cardsHead').bottom <= r('look').top, r('look').bottom <= r('playHead').top, r('playHead').bottom <= r('panel').top],
      label: getComputedStyle(document.getElementById('lookRowL')).fontSize,
      side: Math.abs(segs[0].top - segs[1].top) < 1 && segs[0].right <= segs[1].left,
      sample: r('lookSample').top >= Math.max(segs[0].bottom, segs[1].bottom),
      h: [...document.querySelectorAll('#look .look-seg span')].map((s) => s.getBoundingClientRect().height),
      row: getComputedStyle(document.getElementById('lookRow')).display,
    };
  });
  assert.equal(g.parent, 'picker');
  assert.deepEqual(g.order, [true, true, true, true], 'Kártyacsomagok → Kártyák → Megjelenés → szűrő → Játékok');
  assert.equal(g.label, '15px');
  assert.ok(g.side, 'a két vezérlő egymás mellett');
  assert.ok(g.sample, 'a Minta alattuk');
  assert.ok(g.h.every((h) => h >= 44), `érintési cél: ${g.h}`);
  assert.equal(g.row, 'flex');
  assert.deepEqual(await noOverflow(page), { scroll: false, out: [] });
  await ctx.close();
});

for (const [name, opts] of [['álló 390×844', PHONE], ['álló 320×568', { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true }]]) {
  test(`Megjelenés telefon ${name} (L-4, L-7): összecsukott sor a csomag gomb alatt; koppintásra helyben nyílik, ▴ csukja`, async () => {
    const { page, ctx } = await open(opts, { lastLists: ['45. oldal'], look: { color: 'sound', mark: 'none' } });
    const box = (id) => page.$eval(`#${id}`, (e) => e.getBoundingClientRect().toJSON());
    const [btn, head, row, pv] = [await box('listsBtn'), await box('cardsHead'), await box('lookRow'), await box('phonePreview')];
    assert.ok(btn.bottom <= head.top && head.bottom <= row.top && row.bottom <= pv.top, 'csomag gomb → Kártyák → Megjelenés → előnézet (FK-4)');
    assert.ok(row.height >= 52, `sor magassága ${row.height}`);
    assert.equal(await page.textContent('#lookRowSum'), 'Színezés: hangok szerint, nagybetű-jelölés: nincs');
    assert.ok((await page.textContent('#lookMini')).length > 0, 'mini minta');
    assert.equal(await page.isVisible('#lookBody'), false);
    assert.equal(await page.getAttribute('#lookRow', 'aria-expanded'), 'false');
    await page.tap('#lookRow');
    assert.equal(await page.getAttribute('#lookRow', 'aria-expanded'), 'true');
    assert.equal(await page.isVisible('#lookBody'), true);
    assert.equal(await page.$eval('#lookRowL', (e) => getComputedStyle(e).fontSize), '16px', 'telefonon 16 px (ÖM-5)');
    const segs = await page.$$eval('#look .look-seg', (xs) => xs.map((x) => x.getBoundingClientRect().toJSON()));
    assert.ok(segs[0].bottom <= segs[1].top, 'a vezérlők egymás alatt');
    assert.ok((await page.$$eval('#look .look-seg span', (xs) => xs.map((x) => x.getBoundingClientRect().height))).every((h) => h >= 44));
    assert.ok(await page.isVisible('#lookSample'), 'a Minta alattuk');
    assert.deepEqual(await noOverflow(page), { scroll: false, out: [] });
    // a választás az összegzésben is látszik; ▴ csukja
    await page.locator('#look input[name=lookMark][value=outline]').check();
    await page.tap('#lookRow');
    assert.equal(await page.isVisible('#lookBody'), false);
    assert.equal(await page.textContent('#lookRowSum'), 'Színezés: hangok szerint, nagybetű-jelölés: körvonalas');
    assert.ok(await inViewport(page, '#startBtn'));
    await ctx.close();
  });
}

for (const [w, h] of [[844, 390], [568, 320]]) {
  test(`Megjelenés fekvő telefon ${w}×${h} (L-6): a bal oszlopban; kinyitva a bal oszlop görget, az Indítás látszik`, async () => {
    const { page, ctx } = await open({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true }, { lastLists: ['45. oldal'] });
    const g = await page.evaluate(() => {
      const r = (id) => document.getElementById(id).getBoundingClientRect();
      return { parent: document.getElementById('look').parentElement.id, left: r('look').right <= r('panelStart').left + 1, below: r('listsBtn').bottom <= r('cardsHead').top && r('cardsHead').bottom <= r('look').top };
    });
    assert.deepEqual(g, { parent: 'picker', left: true, below: true });
    await page.tap('#lookRow');
    await page.locator('#lookSample').scrollIntoViewIfNeeded();
    assert.ok(await page.isVisible('#lookSample'));
    assert.ok(await inViewport(page, '#startBtn'), 'az Indítás görgetés nélkül látszik');
    assert.deepEqual(await noOverflow(page), { scroll: false, out: [] });
    await ctx.close();
  });
}

for (const [name, opts] of [['320×256 érintő', { viewport: { width: 320, height: 256 }, hasTouch: true, isMobile: true }], ['320×256 desktop (400%)', { viewport: { width: 320, height: 256 } }]]) {
  test(`Megjelenés ${name} (elfogadás 13): a sor és a kinyitott blokk sem lóg ki`, async () => {
    const { page, ctx } = await open(opts, { lastLists: ['45. oldal'] });
    assert.deepEqual(await noOverflow(page), { scroll: false, out: [] });
    await page.locator('#lookRow').click();
    assert.deepEqual(await noOverflow(page), { scroll: false, out: [] });
    await ctx.close();
  });
}

/* ---------- Kártyák oszlop: összecsukható Megjelenés (docs/kartyak-oszlop-specifikacio.md, T-2–T-7) ---------- */
const VIEWS = [
  ['1440×900', { viewport: { width: 1440, height: 900 } }],
  ['1024×768', { viewport: { width: 1024, height: 768 } }],
  ['768×1024', { viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true }],
  ['390×844', PHONE],
  ['844×390', PHONE_LAND],
];
for (const [name, opts] of VIEWS) {
  test(`Megjelenés ${name} (T-2, ÖM-1, ÖM-2): betöltés után összecsukott sor összegzéssel és mini mintával, legalább 52 px`, async () => {
    const { page, ctx, errors } = await open(opts, { lastLists: ['45. oldal'], look: { color: 'sound', mark: 'outline' } });
    const g = await page.evaluate(() => {
      const row = document.getElementById('lookRow'), look = document.getElementById('look'), c = getComputedStyle(look);
      return {
        expanded: row.getAttribute('aria-expanded'), controls: row.getAttribute('aria-controls'), tag: row.tagName,
        label: document.getElementById(look.getAttribute('aria-labelledby'))?.textContent,
        h: row.getBoundingClientRect().height,
        card: [c.backgroundColor, c.borderTopWidth, c.borderTopColor, c.borderTopLeftRadius].join(' '),
      };
    });
    assert.deepEqual({ ...g, h: g.h >= 52 }, {
      expanded: 'false', controls: 'lookBody', tag: 'BUTTON', label: 'Megjelenés', h: true,
      card: 'rgb(251, 248, 242) 1px rgb(217, 207, 190) 10px',
    });
    assert.equal(await page.isVisible('#lookBody'), false);
    assert.equal(await page.textContent('#lookRowSum'), 'Színezés: hangok szerint, nagybetű-jelölés: körvonalas');
    assert.ok(await page.isVisible('#lookRowSum'));
    assert.ok(await page.isVisible('#lookMini'));
    assert.equal(await page.textContent('#lookMini'), 'ke-fe', 'jelölt kártya nincs, az első szó');
    assert.deepEqual(await noOverflow(page), { scroll: false, out: [] });
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

for (const [name, opts] of [['asztal 1440×900', { viewport: { width: 1440, height: 900 } }], ['telefon 390×844', PHONE]]) {
  test(`Megjelenés ${name} (T-3, ÖM-4, ÖM-5): kattintás, Enter és Space nyitja-csukja; a fókusz a soron marad, a ▾ megfordul`, async () => {
    const { page, ctx } = await open(opts, { lastLists: ['45. oldal'] });
    const state = () => page.evaluate(() => {
      const row = document.getElementById('lookRow');
      return {
        exp: row.getAttribute('aria-expanded'), body: getComputedStyle(document.getElementById('lookBody')).display !== 'none',
        sum: getComputedStyle(document.getElementById('lookRowSum')).display !== 'none',
        mini: getComputedStyle(document.getElementById('lookMini')).display !== 'none',
        flip: getComputedStyle(row.querySelector('.icon')).transform !== 'none', focus: document.activeElement === row,
      };
    });
    const closed = { exp: 'false', body: false, sum: true, mini: true, flip: false };
    const opened = { exp: 'true', body: true, sum: false, mini: false, flip: true };
    await page.click('#lookRow');
    assert.deepEqual(await state(), { ...opened, focus: true }, 'kattintásra nyílik');
    await page.click('#lookRow');
    assert.deepEqual(await state(), { ...closed, focus: true }, 'újabb kattintásra csukódik');
    await page.focus('#lookRow');
    for (const key of ['Enter', 'Space']) {
      await page.keyboard.press(key);
      assert.deepEqual(await state(), { ...opened, focus: true }, `${key} nyitja`);
      await page.keyboard.press(key);
      assert.deepEqual(await state(), { ...closed, focus: true }, `${key} csukja`);
    }
    await ctx.close();
  });
}

test('Megjelenés 320×568 (D-18): az összegzés tördelődik, de a „nagybetű-jelölés:” nem törik a kötőjelnél, és nem lóg ki', async () => {
  const { page, ctx } = await open({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true }, { lastLists: ['45. oldal'], look: { color: 'sound', mark: 'outline' } });
  assert.equal(await page.textContent('#lookRowSum'), 'Színezés: hangok szerint, nagybetű-jelölés: körvonalas');
  const g = await page.evaluate(() => {
    const sum = document.getElementById('lookRowSum'), nw = sum.querySelector('.nw'), row = document.getElementById('lookRow').getBoundingClientRect();
    return { nw: nw.textContent, lines: nw.getClientRects().length, wrapped: sum.getClientRects()[0].height > 30, inside: sum.getBoundingClientRect().right <= row.right };
  });
  assert.deepEqual(g, { nw: 'nagybetű-jelölés:', lines: 1, wrapped: true, inside: true });
  assert.deepEqual(await noOverflow(page), { scroll: false, out: [] });
  await ctx.close();
});

test('Megjelenés (T-4, ÖM-3): kinyitva újratöltés után csukva indul, a beállítás megmarad', async () => {
  const { page, ctx } = await open({ viewport: { width: 1440, height: 900 } }, { lastLists: ['45. oldal'], look: { color: 'none', mark: 'none' } });
  await page.click('#lookRow');
  await page.locator('#look label:has(input[name=lookColor][value=sound])').click();
  assert.equal(await page.isChecked('#look input[name=lookColor][value=sound]'), true);
  await page.reload();
  await page.waitForFunction(() => !document.getElementById('startBtn').disabled, null, { timeout: 15000 });
  assert.equal(await page.getAttribute('#lookRow', 'aria-expanded'), 'false');
  assert.equal(await page.isVisible('#lookBody'), false);
  assert.equal(await page.textContent('#lookRowSum'), 'Színezés: hangok szerint, nagybetű-jelölés: nincs');
  assert.equal((await stored(page)).look.color, 'sound');
  await ctx.close();
});

test('Megjelenés (ÖM-3): a nézetváltás (álló tablet ↔ asztal) nem csukja be a kinyitott sort', async () => {
  const { page, ctx } = await open({ viewport: { width: 1280, height: 800 } }, { lastLists: ['45. oldal'] });
  await page.click('#lookRow');
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.waitForFunction(() => document.getElementById('look').parentElement.id === 'picker');
  assert.equal(await page.getAttribute('#lookRow', 'aria-expanded'), 'true');
  assert.ok(await page.isVisible('#lookBody'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction(() => [...document.getElementById('edInner').children].slice(0, 2).map((c) => c.id).join() === 'cardsHead,look');
  assert.ok(await page.isVisible('#lookBody'));
  await ctx.close();
});

for (const [name, opts, pv] of [['390×844', PHONE, true], ['844×390', PHONE_LAND, true], ['768×1024', { viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true }, false]]) {
  test(`keskeny nézet ${name} (T-5, FK-4): csomagválasztó < Kártyák cím < Megjelenés sor < szűrő chipek${pv ? ' < előnézet' : ''}`, async () => {
    const { page, ctx } = await open(opts, { lastLists: ['36. oldal', '45. oldal'] });
    const g = await page.evaluate(() => {
      const top = (el) => el.getBoundingClientRect().top, bottom = (el) => el.getBoundingClientRect().bottom;
      const picker = [document.getElementById('listsBtn'), document.getElementById('listPick')].find((e) => e.getBoundingClientRect().height > 0);
      const $ = (id) => document.getElementById(id);
      return {
        seq: [bottom(picker) <= top($('cardsHead')), bottom($('cardsHead')) <= top($('lookRow')), bottom($('look')) <= top($('tfRow'))],
        pv: bottom($('tfRow')) <= top($('phonePreview')), pvShown: $('phonePreview').getBoundingClientRect().height > 0,
        count: /^\d+ kártya · \d+ csomag$/.test($('listCount').textContent),
        font: ['pickerH', 'previewH'].map((id) => getComputedStyle($(id))).map((c) => c.fontSize + ' ' + c.lineHeight),
      };
    });
    assert.deepEqual(g.seq, [true, true, true]);
    assert.equal(g.pvShown, pv);
    if (pv) {
      assert.ok(g.pv, 'a chipek az előnézet fölött');
      assert.deepEqual(g.font, ['16px 22px', '16px 22px'], 'telefonon a Kártyák cím olyan, mint a Kártyacsomagok (D-17)');
    }
    assert.ok(g.count, 'a számláló a cím sorában');
    await ctx.close();
  });
}

test('asztal alacsony fekvő ablak 1440×480 (TA-3): nincs tapadás', async () => {
  const { page, ctx } = await open({ viewport: { width: 1440, height: 480 } }, { lastLists: ['36. oldal', '37. oldal', '39. oldal', '40. oldal', '45. oldal'] });
  assert.equal(await page.$eval('#playHead', (e) => getComputedStyle(e).position), 'static');
  await ctx.close();
});

test('Megjelenés (T-7, ÖM-6, ÖM-7): csukva is frissül a mini minta a csomagválasztásra; kijelölés nélkül a sor látszik, a minta üres', async () => {
  const { page, ctx } = await open({ viewport: { width: 1440, height: 900 } }, { lastLists: ['45. oldal'] });
  const nav = (name) => page.locator('#listNav .nav-item', { hasText: name });
  assert.equal(await page.textContent('#lookMini'), 'ke-fe');
  await page.locator('#navNone').click();
  assert.ok(await page.isVisible('#lookRow'), 'kijelölés nélkül is látszik');
  assert.equal(await page.textContent('#lookMini'), '', 'a mini minta helye üres');
  assert.ok(await page.isVisible('#lookRowSum'));
  await nav('Á-A-E').click();
  assert.equal(await page.textContent('#lookMini'), 'á', 'szó nélkül az első kártya');
  await nav('Á-A-E').click();
  await nav('44. oldal').click();
  assert.equal(await page.textContent('#lookMini'), 'pá-va', 'az új csomag első szava');
  assert.equal(await page.getAttribute('#lookRow', 'aria-expanded'), 'false', 'végig csukva');
  await ctx.close();
});

/* ---------- Tételszűrő (docs/megjelenes-specifikacio.md, L-2–L-5, L-7, elfogadás 13) ---------- */
const TWO = { lastLists: ['36. oldal', '45. oldal'] };

test('szűrő asztali (L-2, TA-1, T-6): a chipsor az „A játékban csak ezek…” mondat alatt, a lista fölött; görgetéskor csak a mondat és a chipek tapadnak', async () => {
  const { page, ctx } = await open(DESKTOP, { lastLists: ['36. oldal', '37. oldal', '39. oldal', '40. oldal', '45. oldal'] });
  const r = (id) => page.$eval(id, (e) => e.getBoundingClientRect().toJSON());
  const [note, row, list] = [await r('.play-head .only-note'), await r('#tfRow'), await r('#listView')];
  assert.ok(note.bottom <= row.top && row.bottom <= list.top, 'mondat → chipek → lista');
  assert.equal(await page.isVisible('#tfNote'), false, 'asztalon a tablet mondata nem látszik');
  await page.$eval('.editor', (e) => { e.scrollTop = e.scrollHeight; });
  const [ed, head, note2, row2, title, look] = [await r('.editor'), await r('#playHead'), await r('.play-head .only-note'), await r('#tfRow'), await r('#cardsHead'), await r('#look')];
  assert.ok(Math.abs(head.top - ed.top) < 1, `a mondat és a chipek tapadnak: ${head.top} / ${ed.top}`);
  assert.ok(note2.top >= ed.top && row2.bottom <= head.bottom, 'a mondat és a chipek látszanak');
  assert.ok(title.bottom <= ed.top && look.bottom <= ed.top, 'a Kártyák cím és a Megjelenés nem tapad');
  const chipH = await page.$$eval('#tfRow .tf-main', (bs) => bs.map((b) => b.getBoundingClientRect().height));
  assert.ok(chipH.every((h) => h >= 36), `${chipH}`);
  await ctx.close();
});

test('szűrő álló tablet (L-3): számláló, tördelt chipek és a mondat a Megjelenés alatt; 44 px-es chipek', async () => {
  const { page, ctx } = await open(TABLET, TWO);
  const g = await page.evaluate(() => {
    const r = (id) => document.getElementById(id).getBoundingClientRect();
    return {
      parent: document.getElementById('playHead').parentElement.id,
      order: r('look').bottom <= r('playHead').top && r('playHead').bottom <= r('panel').top,
      note: getComputedStyle(document.getElementById('tfNote')).display !== 'none' && document.getElementById('tfNote').textContent,
      only: getComputedStyle(document.querySelector('.play-head .only-note')).display,
      wrap: getComputedStyle(document.getElementById('tfRow')).flexWrap,
      h: [...document.querySelectorAll('#tfRow .tf-main, #tfRow .tf-caret')].map((b) => b.getBoundingClientRect().height),
    };
  });
  assert.equal(g.parent, 'picker');
  assert.ok(g.order, 'Megjelenés → Kártyák → Játékok');
  assert.equal(g.note, 'A játékban csak a bekapcsolt típusok kártyái jöhetnek elő.');
  assert.equal(g.only, 'none');
  assert.equal(g.wrap, 'wrap');
  assert.ok(g.h.every((h) => h >= 44), `${g.h}`);
  assert.deepEqual(await noOverflow(page), { scroll: false, out: [] });
  await ctx.close();
});

for (const [name, opts] of [['390×844', PHONE], ['320×568', { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true }]]) {
  test(`szűrő telefon ${name} (L-4, L-5, L-7): egy görgethető chipsor; a ▾ lebegő listát nyit sötétített háttérrel, kívülre koppintás zár`, async () => {
    const { page, ctx } = await open(opts, TWO);
    const g = await page.evaluate(() => {
      const row = document.getElementById('tfRow'), rs = [...row.querySelectorAll('.tf-chip')].map((c) => c.getBoundingClientRect());
      const r = (id) => document.getElementById(id).getBoundingClientRect();
      return {
        oneLine: new Set(rs.map((x) => Math.round(x.top))).size === 1,
        overflowX: getComputedStyle(row).overflowX,
        h: [...row.querySelectorAll('.tf-main, .tf-caret')].map((b) => b.getBoundingClientRect().height),
        order: r('look').bottom <= r('playHead').top && r('playHead').bottom <= r('phonePreview').top,
        page: document.documentElement.scrollWidth > innerWidth,
      };
    });
    assert.ok(g.oneLine, 'egy sor');
    assert.equal(g.overflowX, 'auto', 'a chipsor saját görgetése');
    assert.ok(g.h.every((h) => h >= 44), `${g.h}`);
    assert.ok(g.order, 'Megjelenés → Kártyák + chipek → előnézet');
    assert.equal(g.page, false, 'az oldal nem görget vízszintesen');
    await page.tap('#tfRow .tf-caret');
    assert.ok(await page.isVisible('#tfBackdrop'), 'sötétített háttér');
    const pop = await page.$eval('#tfPop', (p) => ({ r: p.getBoundingClientRect().toJSON(), rows: [...p.querySelectorAll('.tf-sub')].map((x) => x.getBoundingClientRect().height), head: p.querySelector('.tf-pop-head').textContent }));
    assert.equal(pop.head, 'Betűk részletei');
    assert.ok(pop.rows.every((h) => h >= 48), `${pop.rows}`);
    assert.ok(pop.r.left >= 0 && pop.r.right <= opts.viewport.width && pop.r.bottom <= opts.viewport.height, 'a lista a képernyőn');
    await page.tap('#tfPop .tf-sub:nth-of-type(2)');
    assert.equal(await page.textContent('#tfRow .tf-chip:first-child .tf-label'), 'Betűk · 1/2');
    await page.touchscreen.tap(opts.viewport.width / 2, 40);
    assert.equal(await page.isVisible('#tfPop'), false);
    assert.equal(await page.isVisible('#tfBackdrop'), false);
    await ctx.close();
  });
}

for (const [w, h] of [[844, 390], [568, 320]]) {
  test(`szűrő fekvő telefon ${w}×${h} (L-6): a bal oszlopban; a lebegő lista a képernyőn, az Indítás látszik`, async () => {
    const { page, ctx } = await open({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true }, TWO);
    assert.equal(await page.$eval('#playHead', (e) => e.parentElement.id), 'picker');
    await page.locator('#tfRow').scrollIntoViewIfNeeded();
    await page.tap('#tfRow .tf-caret');
    const r = await page.$eval('#tfPop', (p) => p.getBoundingClientRect().toJSON());
    assert.ok(r.top >= 0 && r.bottom <= h && r.right <= page.viewportSize().width, `a lista a képernyőn: ${JSON.stringify(r)}`);
    assert.ok(await inViewport(page, '#startBtn'));
    assert.deepEqual(await noOverflow(page), { scroll: false, out: [] });
    await ctx.close();
  });
}

for (const [name, opts] of [['320×256 érintő', { viewport: { width: 320, height: 256 }, hasTouch: true, isMobile: true }], ['320×256 desktop (400%)', { viewport: { width: 320, height: 256 } }]]) {
  test(`szűrő ${name} (elfogadás 13): a fejléc és a chipsor nem lóg ki`, async () => {
    const { page, ctx } = await open(opts, TWO);
    const out = await page.evaluate(() => [...document.querySelectorAll('#playHead, #playHead .ed-head, #playHead .ed-head *')]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < -0.5 || r.right > innerWidth + 0.5); }).map((e) => e.id || e.className));
    assert.deepEqual(out, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await ctx.close();
  });
}

/* ---------- „tétel” → „kártya” (docs/kartya-szo-specifikacio.md, KE-12) ---------- */

/** A DOM összes szövege és akadálymentes attribútuma (rejtett párbeszédablakokkal együtt), amelyben „tétel” áll. */
const tetelLeft = (page) => page.evaluate(() => {
  const bad = [];
  const walk = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = walk.currentNode; n; n = walk.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) {
      if (!['SCRIPT', 'STYLE'].includes(n.parentElement?.tagName) && /tétel/i.test(n.data)) bad.push(n.data.trim());
      continue;
    }
    for (const a of ['aria-label', 'aria-description', 'aria-valuetext', 'title', 'alt', 'placeholder', 'content']) {
      const v = n.getAttribute(a);
      if (v && /tétel/i.test(v)) bad.push(`${a}="${v}"`);
    }
  }
  return bad;
});

test('kártya: a szülői felületen, a Súgóban, a bemutatóban, játék közben és a Haladásban nincs „tétel” (KE-12)', async () => {
  const where = [];
  const check = async (page, label) => { const b = await tetelLeft(page); if (b.length) where.push([label, b]); };

  for (const opts of [DESKTOP, PHONE]) {
    const name = opts === DESKTOP ? 'asztal' : 'telefon';
    const { page, ctx, errors } = await open(opts, { hideHelp: false }, { tour: true });
    await check(page, `${name}: Súgó és Így játsszátok (rejtve is)`);
    await page.waitForSelector('.tour-bubble:not([hidden])');
    for (let n = 1; n <= 4; n++) {
      await page.waitForTimeout(260);
      await check(page, `${name}: bemutató ${n}. lépés`);
      if (n < 4) await page.click('#tourNext');
    }
    await page.click('#tourSkip').catch(() => page.keyboard.press('Escape'));
    await page.waitForSelector('.tour-bubble', { state: 'hidden' }).catch(() => {});
    if (opts === PHONE) { await page.tap('#listsBtn'); await check(page, `${name}: csomagválasztó lap`); await page.keyboard.press('Escape'); }
    const caret = await page.$('#tfRow [aria-controls="tfPop"]');
    if (caret && await caret.isVisible()) { await caret.click(); await check(page, `${name}: szűrő ▾ lista`); await page.keyboard.press('Escape'); }
    await page.click('#tabFind');
    await check(page, `${name}: Keresd meg! beállításai`);
    await page.click('#tabRead');
    await check(page, `${name}: Felolvasás beállításai`);
    if (opts === DESKTOP) {
      await page.keyboard.press('Control+Enter');
      await page.waitForSelector('#stage:not([hidden])');
      await page.keyboard.press('Space');
      await check(page, `${name}: Felolvasás játék közben`);
      await page.keyboard.press('Escape');
      await page.waitForSelector('#admin:not([hidden])');
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  for (const hash of ['#haladas', '#haladas/csoport/fluent', '#haladas/csoport/lowdata', '#haladas/tetel/fa-lu', '#haladas/tetel/te']) {
    const { page, ctx } = await openProgress(DESKTOP, hash);
    if (hash === '#haladas') await page.click('#hlStatMore').catch(() => {});
    await check(page, `Haladás ${hash}`);
    await ctx.close();
  }
  const { page, ctx } = await openProgress(DESKTOP, '#haladas', seedRoot({ fluent: [], unsure: [], practice: [], low: ['ma'] }));
  await check(page, 'Haladás: első nap (információs doboz, üres kártyák)');
  await ctx.close();

  assert.deepEqual(where, []);
});

// ================= Jogi oldalak (docs/jogi-szovegek-specifikacio.md) =================

/** Jogi oldal megnyitása (a szöveg a jogi/*.md-ből töltődik). */
async function openLegal(opts, path, { route, appState = null } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', ...opts });
  if (route) await ctx.route(route, (r) => r.fulfill({ status: 404, body: '' }));
  if (appState) await ctx.addInitScript(([k, s]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify(s)); }, [KEY, appState]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + path);
  await page.waitForFunction(() => !document.getElementById('jogi').hasAttribute('aria-busy'), null, { timeout: 15000 });
  return { page, ctx, errors };
}

for (const [dir, h1] of [['impresszum', 'Impresszum'], ['adatkezeles', 'Adatkezelési tájékoztató']]) {
  for (const [name, opts] of [['desktop', DESKTOP], ['telefon', PHONE], ['320×256', { viewport: { width: 320, height: 256 } }]]) {
    test(`jogi oldal /${dir}/ (${name}): a Markdown megjelenik, nincs vízszintes túlcsordulás`, async () => {
      const { page, ctx, errors } = await openLegal(opts, `${dir}/`);
      assert.equal((await page.textContent('#jogi h1')).trim(), h1);
      assert.equal(await page.title(), `${h1} · Olvasóka`);
      assert.ok(await page.locator('#jogi h2').count() > 0, 'nincsenek szakaszcímek');
      assert.equal(await page.isVisible('.jogi-error'), false);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'vízszintes görgetés');
      assert.equal(await page.getAttribute('.jogi-back', 'href'), '../');
      const back = await page.$eval('.jogi-back', (e) => e.getBoundingClientRect().height);
      assert.ok(back >= 44, `a vissza link érintési célja ${back}px`);
      for (const h of await page.$$eval('.jogi-foot a, .jogi-foot [aria-current]', (a) => a.map((x) => x.getBoundingClientRect().height))) assert.ok(h >= 44);
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }
}

test('jogi oldal: telefonon a táblázat soronként kártya, a fejléc a cellák fölött', async () => {
  const { page, ctx } = await openLegal(PHONE, 'adatkezeles/');
  assert.equal(await page.$eval('#jogi thead', (e) => e.getBoundingClientRect().height <= 1), true, 'a fejléc rejtve');
  assert.equal(await page.$eval('#jogi tr', (e) => getComputedStyle(e).display), 'block');
  assert.equal(await page.$eval('#jogi td:nth-child(2)', (e) => getComputedStyle(e, '::before').content), '"Miért kell"');
  await ctx.close();
});

test('jogi oldal: ha a szöveg nem tölthető be, hibaüzenet és újrapróbálás; a cím látszik', async () => {
  const { page, ctx } = await openLegal(PHONE, 'impresszum/', { route: /jogi\/impresszum\.md/ });
  assert.ok(await page.isVisible('.jogi-error'));
  assert.ok(await page.isVisible('#jogiRetry'));
  assert.equal(await page.isVisible('.jogi-loading'), false);
  assert.equal((await page.textContent('#jogi h1')).trim(), 'Impresszum');
  await ctx.close();
});

test('jogi oldal: friss böngészőben a vissza link a nyitóoldalra visz, ahogy a / is (docs/nyitooldal-specifikacio.md, 3.1)', async () => {
  const { page, ctx } = await openLegal(DESKTOP, 'impresszum/');
  await page.click('.jogi-back');
  await page.waitForURL(`${base}bemutatkozas/`);
  await page.locator('h1').waitFor();
  await ctx.close();
});

test('jogi oldal: a vissza link az appba visz, a lábléc a másik oldalra', async () => {
  const { page, ctx } = await openLegal(DESKTOP, 'impresszum/', { appState: { v: 4, hideHelp: true } });
  await page.click('.jogi-foot a');
  await page.waitForURL(/\/adatkezeles\/$/);
  await page.waitForFunction(() => !document.getElementById('jogi').hasAttribute('aria-busy'));
  assert.equal((await page.textContent('#jogi h1')).trim(), 'Adatkezelési tájékoztató');
  await page.click('.jogi-back');
  await page.waitForURL(base);
  await page.waitForSelector('#startBtn');
  await ctx.close();
});

// ---------- Jogi linkek az appban (docs/jogi-szovegek-specifikacio.md, 3.) ----------
const legalLinks = (page) => page.$$eval('.legal-links', (ns) => ns.filter((n) => n.getBoundingClientRect().width > 0).map((n) => ({
  id: n.id, links: [...n.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href'), Math.round(a.getBoundingClientRect().height)]),
})));
const LEGAL = [['Impresszum', 'impresszum/'], ['Adatkezelés', 'adatkezeles/']];
/** A görgető tartalom végére görget (keskeny nézet: .work; fekvő: a bal oszlop). */
const scrollEnd = (page) => page.evaluate(() => { for (const q of ['.work', '.picker', '#sidebar']) { const e = document.querySelector(q); if (e) e.scrollTop = 1e6; } });
/** Az elem nincs takarva: a közepén ő (vagy a gyereke) a legfelső elem. */
const uncovered = (page, q) => page.$eval(q, (e) => [...e.querySelectorAll('a')].every((a) => {
  const r = a.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return r.bottom <= innerHeight && r.top >= 0 && (top === a || a.contains(top));
}));

test('jogi linkek, asztali: a bal oszlop alján, egy sor; hosszú listánál is látszik (alul tapad)', async () => {
  for (const opts of [DESKTOP, SMALL]) {
    const { page, ctx } = await open(opts);
    const v = await legalLinks(page);
    assert.equal(v.length, 1, 'egy látható linksor');
    assert.equal(v[0].id, 'legalSide');
    assert.deepEqual(v[0].links.map(([t, h]) => [t, h]), LEGAL);
    const side = await rect(page, '#sidebar'), row = await rect(page, '#legalSide');
    assert.ok(row.bottom <= side.bottom + 1 && side.bottom - row.bottom <= 24, 'a bal oszlop alján');
    assert.ok(await uncovered(page, '#legalSide'), 'görgetés nélkül látszik, semmi nem takarja');
    await ctx.close();
  }
});

test('jogi linkek, keskeny nézet: a görgetés végén, az Indítás-sáv nem takarja; 44 px érintési cél', async () => {
  for (const [name, opts] of [['tablet', TABLET], ['telefon', PHONE], ['320×568', { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true }]]) {
    const { page, ctx } = await open(opts);
    const v = await legalLinks(page);
    assert.equal(v.length, 1, `${name}: egy látható linksor`);
    assert.equal(v[0].id, 'legalEnd', name);
    assert.deepEqual(v[0].links.map(([t, h]) => [t, h]), LEGAL);
    for (const [t, , h] of v[0].links) assert.ok(h >= 44, `${name}: ${t} ${h}px`);
    const last = await page.$eval('.work', (w) => [...w.children].filter((c) => c.getBoundingClientRect().height > 0)
      .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0].id);
    assert.equal(last, 'legalEnd', `${name}: a görgetés legvégén`);
    await scrollEnd(page);
    assert.ok(await uncovered(page, '#legalEnd'), `${name}: a végére görgetve látszik, az Indítás-sáv nem takarja`);
    await ctx.close();
  }
});

test('jogi linkek, fekvő telefon: a bal oszlop alján, az Indítás nem csúszik le', async () => {
  const { page, ctx } = await open(PHONE_LAND);
  const v = await legalLinks(page);
  assert.equal(v.length, 1);
  assert.equal(v[0].id, 'legalEnd');
  for (const [t, , h] of v[0].links) assert.ok(h >= 44, `${t} ${h}px`);
  const row = await rect(page, '#legalEnd'), picker = await rect(page, '#picker'), start = await rect(page, '#startBtn');
  assert.ok(row.right <= start.left, 'a bal oszlopban');
  assert.ok(row.top >= picker.bottom - 1, 'a csomagválasztó alatt, nem fedi');
  assert.ok(await uncovered(page, '#legalEnd'));
  assert.ok(await inViewport(page, '#startBtn'), 'az Indítás látszik');
  await ctx.close();
});

test('jogi linkek: a linkre kattintva a jogi oldal nyílik', async () => {
  const { page, ctx } = await open(DESKTOP);
  await page.click('#legalSide a[href="adatkezeles/"]');
  await page.waitForURL(/\/adatkezeles\/$/);
  await page.waitForFunction(() => !document.getElementById('jogi').hasAttribute('aria-busy'));
  assert.equal((await page.textContent('#jogi h1')).trim(), 'Adatkezelési tájékoztató');
  await ctx.close();
});

/* ---------- Nyitóoldal (docs/nyitooldal-specifikacio.md): asztali, telefon álló és fekvő ---------- */
const LANDING_SIZES = [
  ['asztali 1440×900', { viewport: { width: 1440, height: 900 } }, true],
  ['telefon álló 390×844', PHONE, false],
  ['telefon fekvő 844×390', PHONE_LAND, true],
  ['legkisebb 320×256', { viewport: { width: 320, height: 256 }, hasTouch: true, isMobile: true }, false],
];
async function openLanding(opts, { umami = false, session = null } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', ...opts });
  // statisztika: a dev config kap egy webhely-azonosítót, az Umami szkriptet egy hamis változat váltja ki,
  // ami az eseményeket a munkamenetbe írja (a navigáció után is olvasható)
  if (umami) {
    await ctx.route('**/js/core/config.js', async (r) => {
      const body = (await readFile(join(ROOT, 'js/core/config.js'), 'utf8'))
        .replace(/dev: Object\.freeze\(\{ websiteId: '' \}\)/, "dev: Object.freeze({ websiteId: '00000000-0000-4000-8000-000000000000' })");
      await r.fulfill({ body, contentType: 'text/javascript' });
    });
    await ctx.route('https://cloud.umami.is/**', (r) => r.fulfill({ contentType: 'text/javascript', body:
      "window.umami={track:(n,d)=>{const a=JSON.parse(sessionStorage.getItem('ev')||'[]');a.push([n,d]);sessionStorage.setItem('ev',JSON.stringify(a));}};" }));
  } else {
    await ctx.route('https://cloud.umami.is/**', (r) => r.abort());
  }
  if (session) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('olvasoka-dev_nyito', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(session));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}bemutatkozas/`);
  await page.locator('h1').waitFor();
  return { page, ctx, errors };
}
const events = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('ev') || '[]'));

for (const [name, opts, headerCta] of LANDING_SIZES) {
  test(`nyitóoldal, ${name}: nincs vízszintes görgetés, a gombok elérhetők, a fejléc gombja ${headerCta ? 'látszik' : 'rejtve'}`, async () => {
    const { page, ctx, errors } = await openLanding(opts);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'vízszintes görgetés');
    assert.equal((await page.textContent('h1')).trim(), 'Gyakoroljátok együtt az olvasást!');
    assert.equal(await page.isVisible('.lp-cta-hdr'), headerCta);
    for (const place of ['hero', 'footer', ...(headerCta ? ['header'] : [])]) {
      const r = await page.$eval(`a[data-place="${place}"]`, (a) => ({ h: a.getBoundingClientRect().height, href: a.getAttribute('href') }));
      assert.ok(r.h >= 44, `${place}: ${r.h}px`);
      assert.equal(r.href, '../?indulas=bemutato');
    }
    const small = await page.$$eval('.lp a', (as) => as.filter((a) => a.offsetParent && a.getBoundingClientRect().height < 20).map((a) => a.textContent.trim()));
    assert.deepEqual(small.filter((t) => !['Adatkezelési tájékoztató', 'Impresszum'].includes(t)), [], 'apró link');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

test('nyitóoldal: csökkentett mozgásnál az animáció áll, a ma-mi állókép látszik a vonalzóval (9.)', async () => {
  const { page, ctx } = await openLanding({ ...PHONE, reducedMotion: 'reduce' });
  const st = await page.evaluate(() => {
    const op = (s) => getComputedStyle(document.querySelector(s)).opacity;
    return { anim: getComputedStyle(document.querySelector('.oa-i4')).animationName, i4: op('.oa-i4'), i0: op('.oa-i0'), start: op('.oa-start'), c2: op('.oa-c2'), c1: op('.oa-c1') };
  });
  assert.deepEqual(st, { anim: 'none', i4: '1', i0: '0', start: '0', c2: '1', c1: '0' });
  await ctx.close();
});

test('nyitóoldal: mozgással a Felolvasás-animáció fut (15 mp-es ciklus)', async () => {
  const { page, ctx } = await openLanding({ viewport: { width: 1440, height: 900 } });
  assert.equal(await page.$eval('.oa-i4', (e) => getComputedStyle(e).animationName), 'oa-i4');
  assert.equal(await page.$eval('.oa-i4', (e) => getComputedStyle(e).animationDuration), '15s');
  await ctx.close();
});

test('nyitóoldal: devben DEV jelzés, mint az appban (9.)', async () => {
  const { page, ctx } = await openLanding({ viewport: { width: 1440, height: 900 } });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.env), 'dev');
  assert.ok(await page.isVisible('#lpEnv'));
  assert.match(await page.title(), /^Olvasóka DEV · /);
  await ctx.close();
});

test('nyitóoldal: landing-view a betöltéskor, az átirányítás jelzője egyszer számít; a betöltés ideje a munkamenetbe kerül (7.)', async () => {
  const { page, ctx } = await openLanding({ viewport: { width: 1440, height: 900 } }, { umami: true, session: { redirected: true } });
  await page.waitForFunction(() => sessionStorage.getItem('ev'));
  assert.deepEqual(await events(page), [['landing-view', { redirected: true }]]);
  const s = await page.evaluate(() => JSON.parse(sessionStorage.getItem('olvasoka-dev_nyito')));
  assert.equal(s.redirected, false);
  assert.ok(Number.isFinite(s.at) && Math.abs(Date.now() - s.at) < 60000);
  await page.reload();
  await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('ev')).length === 2);
  assert.deepEqual((await events(page))[1], ['landing-view', { redirected: false }], 'az újratöltés nem átirányítás');
  await ctx.close();
});

for (const [place, opts] of [['hero', PHONE], ['header', { viewport: { width: 1440, height: 900 } }], ['footer', PHONE_LAND]]) {
  test(`nyitóoldal: Kipróbálom (${place}) → landing-cta, és az app nyílik`, async () => {
    const { page, ctx } = await openLanding(opts, { umami: true });
    await page.waitForFunction(() => sessionStorage.getItem('ev'));
    await page.click(`a[data-place="${place}"]`);
    await page.waitForURL((u) => u.pathname === '/');
    await page.locator('#admin').waitFor();
    assert.deepEqual((await events(page)).filter(([n]) => n.startsWith('landing-')),
      [['landing-view', { redirected: false }], ['landing-cta', { place }]]);
    await ctx.close();
  });
}

test('nyitóoldal: a jogi linkek a jogi oldalakra visznek', async () => {
  const { page, ctx } = await openLanding({ viewport: { width: 1440, height: 900 } });
  await page.click('.lp-foot a[href="../impresszum/"]');
  await page.waitForURL(/\/impresszum\/$/);
  await page.waitForFunction(() => !document.getElementById('jogi').hasAttribute('aria-busy'));
  assert.equal((await page.textContent('#jogi h1')).trim(), 'Impresszum');
  await ctx.close();
});
