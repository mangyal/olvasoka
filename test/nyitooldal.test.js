// Nyitóoldal (docs/nyitooldal-specifikacio.md): a munkamenet-jelző, a landing-view adata, a nyitóoldal szövegei.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { sessionKey, normalizeSession, landingVisit, CTA_PLACES } from '../js/core/nyitooldal.js';

const root = new URL('..', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const html = () => read('bemutatkozas/index.html');

test('nyitóoldal: a munkamenet-jelző kulcsa környezetenként', () => {
  assert.equal(sessionKey('olvasoka'), 'olvasoka_nyito');
  assert.equal(sessionKey('olvasoka-dev'), 'olvasoka-dev_nyito');
});

test('nyitóoldal: hibás vagy hiányzó jelző = üres jelző', () => {
  const empty = { redirected: false, at: null, cta: false };
  for (const v of [null, undefined, 'x', 3, [], { redirected: 'true', at: 'tegnap', cta: 1 }]) assert.deepEqual(normalizeSession(v), empty);
  assert.deepEqual(normalizeSession({ redirected: true, at: 5, cta: true }), { redirected: true, at: 5, cta: true });
});

test('nyitóoldal: az átirányítás jelzője egyszer számít, a betöltés ideje mindig frissül, a cta megmarad', () => {
  const first = landingVisit({ redirected: true }, 1000);
  assert.deepEqual(first.view, { redirected: true });
  assert.deepEqual(first.save, { redirected: false, at: 1000, cta: false });
  const reload = landingVisit(first.save, 2000);
  assert.deepEqual(reload.view, { redirected: false }, 'az újratöltés már nem átirányítás');
  assert.equal(reload.save.at, 2000);
  assert.equal(landingVisit({ cta: true, at: 1 }, 3000).save.cta, true);
  assert.deepEqual(landingVisit(null, 4).view, { redirected: false }, 'közvetlen link vagy megosztás');
});

test('nyitóoldal: a három Kipróbálom gomb a nyitóoldal gombjával indítja az appot (4., 9.)', () => {
  const ctas = [...html().matchAll(/<a class="lp-cta[^"]*" href="([^"]+)" data-place="([^"]+)">Kipróbálom<\/a>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(ctas, CTA_PLACES.map((p) => ['../?indulas=bemutato', p]));
  assert.doesNotMatch(html(), /href="\/app/, 'nincs /app link');
});

test('nyitóoldal: minden saját link relatív, így devben a dev appra mutat (2.)', () => {
  const links = [...html().matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
  for (const l of links) {
    if (/^https:\/\/olvasoka\.hu\//.test(l)) continue;   // canonical, og:
    assert.doesNotMatch(l, /^\/|^https?:/, `nem relatív: ${l}`);
  }
  for (const l of ['../impresszum/', '../adatkezeles/']) assert.ok(links.includes(l), l);
  for (const l of links.filter((x) => x.startsWith('../'))) {
    const path = l.replace(/^\.\.\//, '').replace(/[?#].*$/, '');
    assert.ok(path === '' || existsSync(new URL(path, root)), `a cél létezik: ${l}`);
  }
});

test('nyitóoldal: előnézet és kereső (8.)', () => {
  const h = html();
  assert.match(h, /<meta property="og:url" content="https:\/\/olvasoka\.hu\/bemutatkozas\/">/);
  assert.match(h, /<link rel="canonical" href="https:\/\/olvasoka\.hu\/bemutatkozas\/">/);
  assert.match(h, /<meta property="og:title" content="Gyakoroljátok együtt az olvasást!">/);
  assert.match(h, /<link rel="manifest" href="\.\.\/manifest\.webmanifest">/, 'a Főképernyőhöz adás az appot telepíti');
});

test('nyitóoldal: az app JavaScriptjét nem tölti be, csak a statisztikát (2., 7.)', () => {
  const scripts = [...html().matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ['../js/bemutatkozas.js']);
  const js = read('js/bemutatkozas.js');
  const imports = [...js.matchAll(/from '([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(imports, ['./core/env.js', './core/nyitooldal.js', './data/analytics.js']);
});

test('nyitóoldal: a képernyőterv javításai (9.)', () => {
  const h = html();
  assert.match(h, /jeleníti meg a kártyákat\./);
  assert.doesNotMatch(h, /kárytákat/);
  assert.match(h, /<strong>Betűk színezése<\/strong>/);
  assert.match(h, /<figcaption>Betűk színezése bekapcsolva<\/figcaption>/);
  assert.doesNotMatch(h, /Hangszínezés|Betűszínezés bekapcsolva/);
});

test('nyitóoldal: a szövegekben nincs gondolatjel', () => {
  const text = html().replace(/<style[\s\S]*?<\/style>|<!--[\s\S]*?-->|<[^>]+>/g, ' ');
  assert.doesNotMatch(text, /[–—]/);
});

test('nyitóoldal: csökkentett mozgásnál az animáció áll, és van állókép (9.)', () => {
  const css = read('css/bemutatkozas.css');
  const m = /@media \(prefers-reduced-motion: reduce\)\{([^}]*)\{animation:none\}/.exec(css);
  assert.ok(m, 'reduced-motion szabály');
  const stopped = new Set(m[1].split(',').map((s) => s.trim().replace(/^\./, '')));
  const animated = [...css.matchAll(/^\.(oa-[\w-]+)\{animation:/gm), ...css.matchAll(/\}\.(oa-[\w-]+)\{animation:/g)].map((x) => x[1]);
  assert.ok(animated.length >= 20);
  for (const c of animated) assert.ok(stopped.has(c), `csökkentett mozgásnál is mozog: ${c}`);
  assert.match(html(), /class="lp-item oa-i4 still"/, 'az állókép a ma-mi kártya');
});

/* ---------- belépés az appba (4.) ---------- */
import { landingMarkerKey, landingMarker, parseIndulas, firstRoundEntry } from '../js/core/nyitooldal.js';

test('nyitóoldal: a jelző kulcsa és alakja (3.3, 4.)', () => {
  assert.equal(landingMarkerKey('olvasoka'), 'olvasoka_nyitooldal');
  assert.equal(landingMarkerKey('olvasoka-dev'), 'olvasoka-dev_nyitooldal');
  assert.deepEqual(landingMarker(123), { v: 1, at: 123 });
});

test('nyitóoldal: ?indulas= értékei; a paraméter eltűnik, a többi megmarad (4.)', () => {
  assert.deepEqual(parseIndulas('?indulas=bemutato'), { indulas: 'bemutato', present: true, clean: '' });
  assert.deepEqual(parseIndulas('?indulas=app'), { indulas: 'app', present: true, clean: '' });
  assert.deepEqual(parseIndulas('?indulas=valami'), { indulas: null, present: true, clean: '' });
  assert.deepEqual(parseIndulas('?a=1&indulas=app&b=2'), { indulas: 'app', present: true, clean: '?a=1&b=2' });
  assert.deepEqual(parseIndulas(''), { indulas: null, present: false, clean: '' });
  assert.deepEqual(parseIndulas('?x=1'), { indulas: null, present: false, clean: '?x=1' });
});

test('nyitóoldal: first-round entry és a mérés kezdőpontja (7.)', () => {
  assert.deepEqual(firstRoundEntry({ session: null, now: 10_000, sinceLoad: 800 }), { entry: 'direct', ms: 800 });
  assert.deepEqual(firstRoundEntry({ session: { at: 2_000 }, now: 10_000, sinceLoad: 800 }), { entry: 'direct', ms: 800 }, 'csak olvasta, a gombbal nem jött');
  assert.deepEqual(firstRoundEntry({ session: { cta: true, at: 2_000 }, now: 10_000, sinceLoad: 800 }), { entry: 'landing', ms: 8_000 });
  assert.deepEqual(firstRoundEntry({ session: { cta: true }, now: 10_000, sinceLoad: 800 }), { entry: 'landing', ms: 800 }, 'ismeretlen betöltési idő');
  assert.deepEqual(firstRoundEntry({ session: { cta: true, at: 20_000 }, now: 10_000, sinceLoad: 800 }), { entry: 'landing', ms: 800 }, 'visszaállt óra');
});
