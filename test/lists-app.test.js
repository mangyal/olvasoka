// Kártyacsomagok JSON, PR4 (docs/lists-json-specifikacio.md 6. pont): az app betöltője és a csomag-azonosság.
//   6.1 snapshot → csomagok (sorrend, azonos nevek, alapból kijelöltek, jelölés, hosszkorlát), tárolás
//   6.2 kijelölés id szerint (egyszeri átalakítás névről), haladási listarekordok packId-vel, visszalépés
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LISTS_JSON, SUPPORTED_SCHEMAS, snapshotLists, readSnapshot } from '../js/core/snapshot.js';
import { normalizeState } from '../js/core/settings.js';
import { namesToIds, itemsOf } from '../js/core/selection.js';
import { reconcileLists } from '../js/core/list-identity.js';
import { encode, decode } from '../js/data/progress-codec.js';
import { createProgressLog } from '../js/data/progress-log.js';
import { validateSnapshot } from '../js/core/lists-json.js';

const FIX = (f) => JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', f), 'utf8'));
const FAMILY = '👨‍👩‍👧';

/** Egy snapshot a csomagokból: [id, name, cards, default?, extra?]. */
const snap = (packs, o = {}) => ({
  schemaVersion: 1, environment: 'dev', generatedAt: o.generatedAt ?? '2026-12-08T09:00:00Z', sourceGeneratedAt: null,
  packs: packs.map(([id, name, cards, def = false, extra = {}]) => ({
    id, name, stage: 'prod', default: def, newLetters: [], description: null, cards, ...extra,
  })),
});

// ---------------------------------------------------------------- 6.1 betöltés

test('LISTS_JSON: a betöltő címe, és a deploy ebből ismeri fel a JSON-betöltős kódfát (12. pont)', () => {
  assert.equal(LISTS_JSON, 'lists.json');
  assert.deepEqual([...SUPPORTED_SCHEMAS], [1]);
});

test('betöltés (6.1): a csomagok a snapshot sorrendjében, nincs névsor', () => {
  const { lists, problems } = snapshotLists(snap([['z', 'Zebra', ['a']], ['b', '10. oldal', ['e']], ['a', '2. oldal', ['i']]]));
  assert.deepEqual(lists.map((l) => l.id), ['z', 'b', 'a']);
  assert.deepEqual(lists.map((l) => l.name), ['Zebra', '10. oldal', '2. oldal']);
  assert.deepEqual(problems, []);
});

test('betöltés (6.2): az azonos nevű csomagok mind megmaradnak, külön azonosítóval', () => {
  const { lists } = snapshotLists(snap([['s1', 'Szótagok', ['ma']], ['s2', 'Szótagok', ['me']]]));
  assert.deepEqual(lists.map((l) => [l.id, l.name, l.items]), [['s1', 'Szótagok', ['ma']], ['s2', 'Szótagok', ['me']]]);
});

test('betöltés (6.1): alapból kijelölt = a default csomagok azonosítója; newLetters és description betöltődik', () => {
  const { lists, preset } = snapshotLists(snap([
    ['a', 'A', ['a'], true, { newLetters: ['m', 'sz'], description: `Leírás ${FAMILY}` }],
    ['b', 'B', ['e']],
    ['c', 'C', ['i'], true],
  ]));
  assert.deepEqual(preset, ['a', 'c']);
  assert.deepEqual(lists[0].newLetters, ['m', 'sz']);
  assert.equal(lists[0].description, `Leírás ${FAMILY}`);
  assert.equal(lists[1].description, null);
});

test('betöltés: ismétlés megmarad (súlyozás); a nagybetű-jelölés a mai módon leválik', () => {
  const { lists } = snapshotLists(snap([['a', 'A', ['{m}a-ma', 'ma', 'ma', '{k}a-ti, hív a pa-pa.']]]));
  assert.deepEqual(lists[0].items, ['ma-ma', 'ma', 'ma', 'ka-ti, hív a pa-pa.']);
  assert.deepEqual([...lists[0].marks.keys()], ['ma-ma', 'ka-ti, hív a pa-pa.']);
});

test('hosszkorlát (3.2, 8.): 80 grafémás mondat és 20 grafémás szó átmegy, 81 és 21 kimarad, figyelmeztetéssel', () => {
  const s80 = `${'ma '.repeat(26)}ma`;        // 26·3 + 2 = 80 graféma
  const w20 = 'a'.repeat(20);
  const { lists, problems } = snapshotLists(snap([['a', 'A', [s80, `${s80}a`, w20, `${w20}a`]]]));
  assert.equal([...s80].length, 80);
  assert.deepEqual(lists[0].items, [s80, w20]);
  assert.equal(problems.length, 2);
});

test('hosszkorlát: az emoji (ZWJ-szekvencia) egy graféma; az emoji kártya változatlanul megmarad', () => {
  const w = `${'a'.repeat(19)}${FAMILY}`;      // 20 graféma, 24 kódpont
  const { lists, problems } = snapshotLists(snap([['a', 'A', [w, `a ${FAMILY} jön.`]]]));
  assert.deepEqual(lists[0].items, [w, `a ${FAMILY} jön.`]);
  assert.deepEqual(problems, []);
});

test('betöltés: amit az import elfogad, azt az app sem dobja el (a golden snapshot minden kártyája megvan)', () => {
  const golden = FIX('lists-json/dev.golden.json');
  assert.deepEqual(validateSnapshot(golden), []);
  const { lists, problems } = snapshotLists(golden);
  assert.deepEqual(problems, []);
  assert.deepEqual(lists.map((l) => l.items.length), golden.packs.map((p) => p.cards.length));
});

test('betöltés (6.1): hibás JSON vagy ismeretlen schemaVersion → felhasználónak szóló hiba', () => {
  assert.throws(() => readSnapshot('{'), /nem érvényes JSON/);
  assert.throws(() => readSnapshot(JSON.stringify({ ...snap([['a', 'A', ['a']]]), schemaVersion: 2 })), /schemaVersion/);
});

// ---------------------------------------------------------------- 6.1 tárolás

test('tárolás (6.1): a régi cache mezőt az új verzió nem olvassa és nem írja; listsCache az új mező', () => {
  const old = normalizeState({ v: 4, cache: { text: '# A\na', fetchedAt: 5, kind: 'sheet' } });
  assert.equal(old.listsCache, null);
  assert.equal('cache' in old, false);
  const lc = { schemaVersion: 1, generatedAt: '2026-12-08T09:00:00Z', fetchedAt: 7, text: '{}' };
  assert.deepEqual(normalizeState({ v: 4, listsCache: lc }).listsCache, lc);
  for (const bad of [{ ...lc, text: 1 }, { ...lc, schemaVersion: '1' }, { ...lc, generatedAt: null }, 'x']) {
    assert.equal(normalizeState({ v: 4, listsCache: bad }).listsCache, null, JSON.stringify(bad));
  }
});

test('tárolás (6.2): régi állapot (lastLists nevekkel) → lastPacks null, a nevek átalakításra várnak', () => {
  const s = normalizeState({ v: 4, lastLists: ['Szótagok', 'Betűk'] });
  assert.equal(s.lastPacks, null);
  assert.deepEqual(s.legacyLastLists, ['Szótagok', 'Betűk']);
  assert.equal('lastLists' in s, false, 'a nevek nem íródnak vissza');
});

test('tárolás (6.2): új állapot → lastPacks azonosítókkal; a régi lastLists ilyenkor nem számít', () => {
  const s = normalizeState({ v: 4, lastPacks: ['a', 7, 'b'], lastLists: ['X'] });
  assert.deepEqual(s.lastPacks, ['a', 'b']);
  assert.deepEqual(s.legacyLastLists, []);
});

test('tárolás: üres régi állapot → lastPacks [] (nincs mit átalakítani)', () => {
  assert.deepEqual(normalizeState(null).lastPacks, []);
  assert.deepEqual(normalizeState({ v: 4 }).lastPacks, []);
});

// ---------------------------------------------------------------- 6.2 kijelölés

const LISTS = [{ id: 's1', name: 'Szótagok', items: ['ma'] }, { id: 'b', name: 'Betűk', items: ['a'] }, { id: 's2', name: 'Szótagok', items: ['me'] }];

test('kijelölés (6.2): a tárolt nevek egyszer azonosítóra alakulnak (név szerint, kis-/nagybetű nem számít)', () => {
  assert.deepEqual(namesToIds(['betűk ', 'Szótagok'], LISTS), ['s1', 'b']);
});

test('kijelölés: azonos nevű csomagoknál az első kapja; ismeretlen név kimarad', () => {
  assert.deepEqual(namesToIds(['Szótagok', 'Nincs ilyen'], LISTS), ['s1']);
  assert.deepEqual(namesToIds([], LISTS), []);
});

test('kijelölés: a tételek azonosító szerint (azonos név nem keveredik)', () => {
  assert.deepEqual(itemsOf(LISTS, ['s2']), ['me']);
  assert.deepEqual(itemsOf(LISTS, ['s1', 's2']), ['ma', 'me']);
});

// ---------------------------------------------------------------- 6.2 haladási listarekordok

let n = 0;
const newId = () => `L${++n}`;

test('listarekord (6.2): első betöltéskor név szerint párosodik, és megkapja a packId-t', () => {
  const stored = { L0: { names: ['Szótagok'], items: ['ma'], hash: '', firstSeen: 1, lastSeen: 1 } };
  const r = reconcileLists(stored, [{ id: 'p-szotag', name: 'Szótagok', items: ['ma', 'me'] }], { now: 2, newId });
  assert.equal(r.idOf.get('p-szotag'), 'L0');
  assert.equal(r.lists.L0.packId, 'p-szotag');
});

test('listarekord (6.2): utána packId szerint párosodik, akkor is, ha a név és a tartalom is teljesen más', () => {
  const stored = { L0: { names: ['Szótagok'], items: ['ma'], hash: '', firstSeen: 1, lastSeen: 1, packId: 'p' } };
  const r = reconcileLists(stored, [{ id: 'p', name: 'Teljesen új név', items: ['xyz'] }], { now: 2, newId });
  assert.equal(r.idOf.get('p'), 'L0');
  assert.deepEqual(r.lists.L0.names, ['Szótagok', 'Teljesen új név']);
});

test('listarekord (6.2): két azonos nevű csomag → két külön rekord; sorrendcsere után is stabil', () => {
  const first = reconcileLists({}, [{ id: 'a', name: 'Szótagok', items: ['ma'] }, { id: 'b', name: 'Szótagok', items: ['me'] }], { now: 1, newId });
  const ra = first.idOf.get('a'), rb = first.idOf.get('b');
  assert.notEqual(ra, rb);
  const again = reconcileLists(first.lists, [{ id: 'b', name: 'Szótagok', items: ['me'] }, { id: 'a', name: 'Szótagok', items: ['ma'] }], { now: 2, newId });
  assert.equal(again.idOf.get('a'), ra);
  assert.equal(again.idOf.get('b'), rb);
});

test('listarekord (6.2): a már nem látható csomag rekordja megmarad', () => {
  const first = reconcileLists({}, [{ id: 'a', name: 'A', items: ['ma'] }, { id: 'b', name: 'B', items: ['me'] }], { now: 1, newId });
  const r = reconcileLists(first.lists, [{ id: 'a', name: 'A', items: ['ma'] }], { now: 2, newId });
  assert.equal(Object.keys(r.lists).length, 2);
});

test('kódolt formátum (6.2): a packId a listarekord 6. eleme; a meglévő 5 elem nem változik; a verzió marad', () => {
  const root = { v: 4, deviceId: 'd', child: 'c', events: [], daily: [], rounds: [],
    lists: { L1: { names: ['A'], items: ['ma'], hash: 'h', firstSeen: 1, lastSeen: 2, packId: 'p-a' }, L2: { names: ['B'], items: [], hash: '', firstSeen: 1, lastSeen: 1 } } };
  const e = encode(root);
  assert.equal(e.v, 4);
  assert.deepEqual(e.l.L1, [['A'], ['ma'], 'h', 1, 2, 'p-a']);
  assert.deepEqual(e.l.L2, [['B'], [], '', 1, 1], 'packId nélkül 5 elem marad');
  assert.equal(decode(e).lists.L1.packId, 'p-a');
  assert.equal('packId' in decode(e).lists.L2, false);
});

/** Memóriabeli Storage. */
function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
/** A régi (PR4 előtti) kód mentése: a listarekordok 6. eleme elvész. */
function saveWithOldCode(storage) {
  const s = JSON.parse(storage.getItem('k'));
  for (const id of Object.keys(s.l)) s.l[id] = s.l[id].slice(0, 5);
  storage.setItem('k', JSON.stringify(s));
}
const summary = (root) => ({
  rounds: root.rounds.map((r) => [r.id, r.listIds, r.listNames, r.items.length]),
  daily: root.daily.map((d) => [d.item, d.day, d.exposures]),
  lists: Object.keys(root.lists).sort(),
});

// A fixture-t a PR4 előtti kód írta (4. verzió, listarekord 5 elemmel): két csomag, Minta és Saját, 4 kör.
const OLD = 'haladas-minta-listak.json';
const MINTA = { id: 'minta', name: 'Minta', items: ['ma', 'pi', 'só'] };
const SAJAT = { id: 'sajat', name: 'Saját', items: ['ló', 'sí'] };

for (const [label, packs] of [
  ['egyedi nevekkel', [MINTA, SAJAT]],
  ['két azonos nevű csomaggal', [{ id: 'minta-uj', name: 'Minta', items: ['ló'] }, MINTA, SAJAT]],
]) {
  test(`haladási adat (8.), ${label}: régi formátum → frissítés → mentés a régi kóddal → újra frissítés: semmi nem vész el`, () => {
    const storage = memStorage();
    storage.setItem('k', JSON.stringify(FIX(OLD)));
    const open = () => createProgressLog({ key: 'k', storage, now: () => 1795400000000, newId });
    const before = summary(open().root);
    assert.deepEqual(before.rounds.map((r) => r[1]), [['m0002'], ['m0002', 'm0003'], ['m0002'], ['m0002', 'm0003']]);

    const log = open();
    log.syncLists(packs);                                   // frissítés: az új kód betölti a csomagokat
    const after = summary(log.root);
    assert.deepEqual(after.rounds, before.rounds, 'a körök és a csomag-hivatkozásaik változatlanok');
    assert.deepEqual(after.daily, before.daily, 'a kártyaszintű adat változatlan');
    assert.equal(log.root.lists.m0002.packId, 'minta', 'a Minta rekordja (a régi körök hivatkozása) megkapta a packId-t');
    assert.equal(log.root.lists.m0003.packId, 'sajat');

    saveWithOldCode(storage);                                // visszalépés: a régi kód elhagyja a packId-t
    const back = open();
    assert.equal(back.root.lists.m0002.packId, undefined);
    back.syncLists(packs);                                  // újra frissítés: név (és átfedés) szerint újrapárosít
    assert.equal(back.root.lists.m0002.packId, 'minta', 'ugyanaz a rekord kapja vissza a packId-t');
    assert.equal(back.root.lists.m0003.packId, 'sajat');
    assert.deepEqual(summary(back.root).rounds, before.rounds);
    assert.deepEqual(summary(back.root).daily, before.daily);
    assert.deepEqual(summary(back.root).lists, after.lists, 'nem keletkezett új rekord');
  });
}

test('kör (6.2): a kör a csomagok id-je szerint kapja a listarekordot; azonos nevű csomagok nem keverednek', () => {
  const log = createProgressLog({ key: 'k', storage: memStorage(), now: () => 1, newId });
  const idOf = log.syncLists([{ id: 'a', name: 'Szótagok', items: ['ma'] }, { id: 'b', name: 'Szótagok', items: ['me'] }]);
  log.beginRound({ seq: [0], items: ['me'], packs: [{ id: 'b', name: 'Szótagok' }], flashMs: 0, gapMs: 0, count: 1 });
  assert.deepEqual(log.root.rounds[0].listIds, [idOf.get('b')]);
  assert.deepEqual(log.root.rounds[0].listNames, ['Szótagok']);
});
