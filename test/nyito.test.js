// Átirányítás a nyitóoldalra (docs/nyitooldal-specifikacio.md, 3., 11.). A js/nyito.js nem modul, ezért egy
// vm-homokozóban fut, hamis location/localStorage/sessionStorage/matchMedia mellett.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { envConfig, envFrom } from '../js/core/env.js';
import { sessionKey, landingMarkerKey } from '../js/core/nyitooldal.js';

const SRC = readFileSync(new URL('../js/nyito.js', import.meta.url), 'utf8');

function fakeStorage(init = {}, { deny = false } = {}) {
  const m = new Map(Object.entries(init));
  const no = () => { throw new DOMException('denied', 'SecurityError'); };
  return {
    m,
    getItem: (k) => (deny === 'all' ? no() : m.has(k) ? m.get(k) : null),
    setItem: (k, v) => (deny ? no() : m.set(k, String(v))),
    removeItem: (k) => m.delete(k),
  };
}

/** A szkript futtatása egy címmel és tárolóval; visszaadja, hova irányított (vagy null) és a globálisokat. */
function load(url, { local = {}, session = {}, denyLocal = false, standalone = false, displayMode = null } = {}) {
  const u = new URL(url);
  const replaced = [];
  const w = {
    location: { pathname: u.pathname, hostname: u.hostname, search: u.search, hash: u.hash, replace: (to) => replaced.push(to) },
    localStorage: fakeStorage(local, { deny: denyLocal }),
    sessionStorage: fakeStorage(session),
    navigator: { standalone },
    matchMedia: (q) => ({ matches: displayMode !== null && q === `(display-mode: ${displayMode})` }),
    JSON, DOMException,
  };
  w.globalThis = w;
  vm.runInNewContext(SRC, w, { filename: 'nyito.js' });
  return { to: replaced[0] ?? null, w, count: replaced.length };
}

const PROD = 'https://olvasoka.hu/';
const DEV = 'https://olvasoka.hu/dev/';

test('nyitó: üres tárolás, gyökércím → átirányít a bemutatkozas/ relatív címre', () => {
  const r = load(PROD);
  assert.equal(r.to, 'bemutatkozas/');
  assert.equal(r.count, 1);
  assert.equal(r.w.__olvasokaNyito, 'redirect', 'a main.js nem fut tovább');
  assert.deepEqual(JSON.parse(r.w.sessionStorage.m.get('olvasoka_nyito')), { redirected: true });
  assert.equal(r.w.localStorage.m.size, 0, 'a próbaírás nem marad meg');
});

test('nyitó: dev gyökércím → bemutatkozas/ (devben /dev/bemutatkozas/), a dev kulcsaival', () => {
  const r = load(DEV);
  assert.equal(r.to, 'bemutatkozas/');
  assert.equal(new URL(r.to, DEV).pathname, '/dev/bemutatkozas/');
  assert.ok(r.w.sessionStorage.m.has('olvasoka-dev_nyito'));
  // a dev tárolója nem számít az élesnek, és fordítva
  assert.equal(load(DEV, { local: { olvasoka: '{}' } }).to, 'bemutatkozas/');
  assert.equal(load(PROD, { local: { 'olvasoka-dev': '{}' } }).to, 'bemutatkozas/');
});

test('nyitó: bármelyik jelző vagy tárolt állapot megvan → nem irányít át', () => {
  const cases = [
    { local: { olvasoka_nyitooldal: '{"v":1,"at":1}' } },
    { local: { olvasoka: '{"v":4}' } },
    { local: { 'olvasoka.haladas': '{}' } },
    { session: { olvasoka_tour: '{"v":1,"how":"skipped","at":1}' } },
  ];
  for (const c of cases) {
    const r = load(PROD, c);
    assert.equal(r.to, null, JSON.stringify(c));
    assert.equal(r.w.__olvasokaNyito, undefined);
  }
});

test('nyitó: az app minden betöltéskor létrehozott kulcsai (első kör, gyakorlónapok) nem számítanak (14.)', () => {
  assert.equal(load(PROD, { local: { olvasoka_elsokor: '{"seen":1,"sent":false}', olvasoka_gyakorlonapok: '{}' } }).to, 'bemutatkozas/');
});

test('nyitó: #haladas, ?indulas=bemutato, ?indulas=app, bármilyen ? vagy # → nem irányít át', () => {
  for (const tail of ['#haladas', '#haladas/tetel/ma', '?indulas=bemutato', '?indulas=app', '?x=1', '?', '#']) {
    // a „?” és „#” üres résszel a location-ben üres szöveg: a böngésző is így adja
    const r = load(PROD + tail);
    if (tail === '?' || tail === '#') assert.equal(r.to, 'bemutatkozas/', tail);
    else assert.equal(r.to, null, tail);
  }
});

test('nyitó: a tárolás nem írható vagy nem olvasható → nem irányít át', () => {
  assert.equal(load(PROD, { denyLocal: true }).to, null);
  assert.equal(load(PROD, { denyLocal: 'all' }).to, null);
});

test('nyitó: telepítve futó appnál nem irányít át (14.)', () => {
  assert.equal(load(PROD, { standalone: true }).to, null, 'iOS főképernyő');
  assert.equal(load(PROD, { displayMode: 'standalone' }).to, null);
  assert.equal(load(PROD, { displayMode: 'fullscreen' }).to, null);
  assert.equal(load(PROD, { displayMode: 'browser' }).to, 'bemutatkozas/');
});

test('nyitó: az útvonal nem számít (régi /olvasoka/ cím, helyi szerver), csak a ? és a # (14.)', () => {
  assert.equal(load('https://mangyal.github.io/olvasoka/').to, 'bemutatkozas/');
  assert.equal(load('http://localhost:8000/').to, 'bemutatkozas/');
  assert.equal(load('http://localhost:8000/', { local: { 'olvasoka-dev': '{}' } }).to, null, 'helyben a dev kulcsai');
});

test('nyitó: a környezet és a kulcsok neve egyezik a js/core/env.js és a js/core/nyitooldal.js szerintivel', () => {
  const { w } = load(PROD, { local: { olvasoka: '{}' } });
  for (const url of [PROD, DEV, 'https://olvasoka.hu/bemutatkozas/', 'https://mangyal.github.io/olvasoka/dev/', 'http://localhost:8000/', 'http://127.0.0.1:9/x/']) {
    const loc = new URL(url);
    const env = envConfig(envFrom(loc));
    const k = w.OlvasokaNyito.keysFor(loc);
    assert.equal(k.state, env.storageKey, url);
    assert.equal(k.progress, env.progressKey, url);
    assert.equal(k.marker, landingMarkerKey(env.storageKey), url);
    assert.equal(k.session, sessionKey(env.storageKey), url);
    assert.equal(k.tour, `${env.storageKey}_tour`, url);
  }
});

test('nyitó: az index.html <head> elején fut, a main.js előtt, nem modulként', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  const scripts = [...head.matchAll(/<script[^>]*>/g)].map((m) => m[0]);
  assert.equal(scripts[0], '<script src="js/nyito.js">', 'az első szkript, type="module" nélkül');
  assert.ok(head.indexOf('js/nyito.js') < head.indexOf('<link'), 'minden stíluslap előtt');
  assert.match(readFileSync(new URL('../js/main.js', import.meta.url), 'utf8'), /__olvasokaNyito === 'redirect'\) await new Promise\(\(\) => \{\}\)/);
});
