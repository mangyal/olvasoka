// Anonim használati statisztika (docs/analitika-specifikacio.md): mi töltődik be, és mi mehet ki.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAnalytics, clean, SCRIPT_SRC, MAX_TEXT, MAX_QUEUE } from '../js/data/analytics.js';
import { envConfig, envFrom } from '../js/core/env.js';
import { ANALYTICS } from '../js/core/config.js';

const ID = 'dfd4a0f2-55e0-4d83-9667-91c91302ca27';

function fakeDoc() {
  const head = { children: [], append(n) { this.children.push(n); } };
  return {
    head,
    createElement: () => ({
      attrs: {}, on: {},
      setAttribute(k, v) { this.attrs[k] = v; },
      addEventListener(t, f) { this.on[t] = f; },
    }),
  };
}

test('statisztika: azonosítóval betölti a szkriptet, a #hash és a ?keresés kimarad', () => {
  const doc = fakeDoc();
  const a = createAnalytics({ websiteId: ID, doc, win: {} });
  assert.equal(a.enabled, true);
  const [s] = doc.head.children;
  assert.equal(s.src, SCRIPT_SRC);
  assert.equal(s.attrs['data-website-id'], ID);
  assert.equal(s.attrs['data-exclude-hash'], 'true');     // #haladas/tetel/<tétel> nem mehet ki
  assert.equal(s.attrs['data-exclude-search'], 'true');
});

test('statisztika: azonosító nélkül (vagy hibással) semmi nem töltődik be és nem megy ki', () => {
  for (const websiteId of ['', undefined, 'nem-uuid']) {
    const doc = fakeDoc();
    const sent = [];
    const a = createAnalytics({ websiteId, doc, win: { umami: { track: (...x) => sent.push(x) } } });
    a.track('round-start', { game: 'read' });
    assert.equal(a.enabled, false);
    assert.equal(doc.head.children.length, 0);
    assert.equal(sent.length, 0);
  }
});

test('statisztika: az esemény továbbmegy; ha az Umami hibát dob, csendben elvész', () => {
  const sent = [];
  const win = { umami: { track: (...x) => sent.push(x) } };
  const a = createAnalytics({ websiteId: ID, doc: fakeDoc(), win });
  a.track('round-end', { game: 'find', round: 2, completed: false });
  assert.deepEqual(sent, [['round-end', { game: 'find', round: 2, completed: false }]]);
  win.umami = { track: () => { throw new Error('blokkolva'); } };
  assert.doesNotThrow(() => a.track('reward-pick', { reward: 'panda' }));
});

test('statisztika: a szkript betöltése előtti események sorban várnak, és a betöltéskor mennek ki (nyitóoldal 7.)', () => {
  const sent = [];
  const win = {};
  const doc = fakeDoc();
  const a = createAnalytics({ websiteId: ID, doc, win });
  a.track('landing-view', { redirected: true });            // még nincs window.umami
  a.track('landing-cta', { place: 'hero', x: null });
  assert.deepEqual(sent, []);
  win.umami = { track: (...x) => sent.push(x) };
  doc.head.children[0].on.load();                           // a szkript betöltődött
  assert.deepEqual(sent, [['landing-view', { redirected: true }], ['landing-cta', { place: 'hero' }]]);
  a.track('round-start', { game: 'read' });
  assert.equal(sent.length, 3, 'utána azonnal megy');
  doc.head.children[0].on.load();
  assert.equal(sent.length, 3, 'semmi nem megy ki kétszer');
});

test('statisztika: a sor korlátos, és egy hibás küldés a többit nem akasztja meg', () => {
  const sent = [];
  const win = {};
  const doc = fakeDoc();
  const a = createAnalytics({ websiteId: ID, doc, win });
  for (let i = 0; i < MAX_QUEUE + 5; i++) a.track('e', { i });
  win.umami = { track: (n, d) => { if (d.i === 6) throw new Error('x'); sent.push(d.i); } };
  doc.head.children[0].on.load();
  assert.equal(sent.length, MAX_QUEUE - 1);
  assert.equal(sent[0], 5, 'a legrégebbiek kiesnek');
});

test('statisztika: blokkolt szkriptnél (nincs window.umami) a sor csendben elvész', () => {
  const doc = fakeDoc();
  const a = createAnalytics({ websiteId: ID, doc, win: {} });
  a.track('landing-view', { redirected: false });
  assert.doesNotThrow(() => doc.head.children[0].on.load());
});

test('statisztika: csak szám, logikai érték és vágott szöveg marad', () => {
  const long = 'x'.repeat(MAX_TEXT + 50);
  const c = clean({ n: 3, b: false, s: 'a', empty: '', nul: null, und: undefined, nan: NaN, obj: { a: 1 }, arr: [1], long });
  assert.deepEqual(Object.keys(c), ['n', 'b', 's', 'long']);
  assert.equal(c.long.length, MAX_TEXT);
});

test('statisztika: a dev és a helyi futtatás nem kapja az éles azonosítót', () => {
  assert.equal(ANALYTICS.prod.websiteId, ID);
  assert.equal(ANALYTICS.dev.websiteId, '');
  assert.equal(envConfig('prod').analyticsId, ID);
  assert.equal(envConfig('dev').analyticsId, '');
  assert.equal(envFrom(new URL('http://localhost:8000/')), 'dev');
});

test('statisztika: a főprogram tételt nem küld (csak a megengedett eseményadatok)', () => {
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  const calls = [...main.matchAll(/stats\.track\('([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(calls, ['first-round', 'practice-day', 'progress-open', 'reward-pick', 'round-end', 'round-start', 'tour-end', 'welcome-choice']);
  assert.doesNotMatch(main, /stats\.track\([^)]*(roundItems|items|seq|progress\.root)/);
});

test('statisztika: a nyitóoldal csak a landing-view és a landing-cta eseményt küldi (nyitóoldal 7.)', () => {
  const js = readFileSync(new URL('../js/bemutatkozas.js', import.meta.url), 'utf8');
  const calls = [...js.matchAll(/stats\.track\('([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(calls, ['landing-cta', 'landing-view']);
});
