// Kártyacsomagok JSON, PR3 / D1 (docs/lists-json-specifikacio.md 5. pont): az import, az élesítés, a
// visszaállítás és a deploy-beillesztés logikája (.github/scripts/lists-lib.mjs), valamint a parancssori
// belépő (.github/scripts/lists.mjs) fájlkezelése. A workflow-k (lists-*.yml) csak ezt hívják.
// A hibákat a `code` alapján ellenőrizzük, nem a szöveg alapján.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync, cpSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  checkSheetUrls, diffSnapshots, diffMarkdown,
  runImport, runPromote, runRollback, checkTreeSnapshot, treeInfo,
} from '../.github/scripts/lists-lib.mjs';
import { buildSnapshots, serializeSnapshot } from '../js/core/lists-json.js';
import { SUPPORTED_SCHEMAS } from '../js/core/snapshot.js';

const ROOT = new URL('..', import.meta.url).pathname;
const CLI = join(ROOT, '.github/scripts/lists.mjs');
const FIX = join(ROOT, 'test', 'fixtures', 'lists-json');
const CARDS = readFileSync(join(FIX, 'cards.csv'), 'utf8');
const PACKS = readFileSync(join(FIX, 'packs.csv'), 'utf8');
const AT = '2026-12-07T20:00:00Z';
const LATER = '2026-12-08T09:00:00Z';
const LATEST = '2026-12-09T09:00:00Z';

const codes = (r) => r.errors.map((e) => e.code);
const tmp = () => mkdtempSync(join(tmpdir(), 'olvasoka-lists-'));

/** CSV a sorokból, minden mező idézőjelben. */
const csv = (rows) => rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
const cardsTab = (cols) => {
  const ids = Object.keys(cols);
  const h = Math.max(0, ...ids.map((k) => cols[k].length));
  return csv([ids, ...Array.from({ length: h }, (_, r) => ids.map((k) => cols[k][r] ?? ''))]);
};
const HEAD = ['id', 'name', 'stage', 'default', 'newLetters', 'description'];
const packsTab = (rows) => csv([HEAD, ...rows.map((r) => HEAD.map((_, i) => r[i] ?? ''))]);
/** Egy snapshot szövege oszlopokból és packs sorokból (a PR1 generátorával). */
const devText = (cols, packs, generatedAt = AT) => {
  const r = buildSnapshots({ cardsCsv: cardsTab(cols), packsCsv: packsTab(packs), generatedAt });
  assert.deepEqual(r.errors, []);
  return serializeSnapshot(r.dev);
};
const BASE_COLS = { a: ['a', 'e'], b: ['ma', 'me', 'ma'], c: ['x'] };
const BASE_PACKS = [['a', 'Magánhangzók', 'prod', 'TRUE'], ['b', 'Szótagok', 'prod'], ['c', 'Próba', 'dev']];

// ---------------------------------------------------------------- 5.6 a táblázat címei

const PUB = (file, gid) => `https://docs.google.com/spreadsheets/d/e/${file}/pub?gid=${gid}&single=true&output=csv`;
const FILE = '2PACX-1vT_abc-DEF123';

test('címek (5.6): egy fájl két füle CSV-ként: rendben', () => {
  assert.deepEqual(checkSheetUrls(PUB(FILE, 0), PUB(FILE, 123456)), []);
});

test('címek (5.6): eltérő fájlazonosító → hiba, letöltés előtt', () => {
  const p = checkSheetUrls(PUB(FILE, 0), PUB('2PACX-masik', 1));
  assert.equal(p.length, 1);
});

test('címek (5.6): hiányzó változó, nem Google cím, nem CSV kimenet → hiba', () => {
  assert.ok(checkSheetUrls('', PUB(FILE, 1)).length >= 1, 'hiányzó kártyák cím');
  assert.ok(checkSheetUrls(PUB(FILE, 0), undefined).length >= 1, 'hiányzó packs cím');
  assert.ok(checkSheetUrls('https://example.com/d/e/x/pub?output=csv', PUB(FILE, 1)).length >= 1, 'nem Google');
  assert.ok(checkSheetUrls('http://docs.google.com/spreadsheets/d/e/x/pub?gid=0&output=csv', PUB('x', 1)).length >= 1, 'nem https');
  assert.ok(checkSheetUrls(PUB(FILE, 0).replace('output=csv', 'output=html'), PUB(FILE, 1)).length >= 1, 'nem CSV');
  assert.ok(checkSheetUrls(`https://docs.google.com/spreadsheets/d/${FILE}/edit#gid=0`, PUB(FILE, 1)).length >= 1, 'szerkesztő cím');
});

test('címek (5.6): ugyanaz a fül kétszer → hiba (a két cím csak a gid-ben tér el)', () => {
  assert.ok(checkSheetUrls(PUB(FILE, 7), PUB(FILE, 7)).length >= 1);
});

// ---------------------------------------------------------------- 5.2 / 5.3 különbség

test('különbség (5.2/5.): új, törölt, átnevezett csomag, stage- és kártyaszám-változás', () => {
  const prev = JSON.parse(devText(BASE_COLS, BASE_PACKS));
  const next = JSON.parse(devText(
    { a: ['a', 'e', 'i'], b: ['ma', 'me', 'ma'], d: ['ló'] },
    [['a', 'Magánhangzók', 'prod', 'TRUE'], ['b', 'Szótagok (m)', 'dev'], ['d', 'Új', 'prod']],
    LATER,
  ));
  const d = diffSnapshots(prev, next);
  assert.deepEqual(d.added.map((p) => p.id), ['d']);
  assert.deepEqual(d.removed.map((p) => p.id), ['c']);
  assert.deepEqual(d.renamed, [{ id: 'b', from: 'Szótagok', to: 'Szótagok (m)' }]);
  assert.deepEqual(d.stageChanged, [{ id: 'b', name: 'Szótagok (m)', from: 'prod', to: 'dev' }]);
  assert.deepEqual(d.cardsChanged, [{ id: 'a', name: 'Magánhangzók', from: 2, to: 3 }]);
  assert.equal(d.empty, false);
});

test('különbség: a kártyaszám az ismétlésekkel együtt számít (súlyozás)', () => {
  const prev = JSON.parse(devText(BASE_COLS, BASE_PACKS));
  const next = JSON.parse(devText({ ...BASE_COLS, b: ['ma', 'me'] }, BASE_PACKS, LATER));
  assert.deepEqual(diffSnapshots(prev, next).cardsChanged, [{ id: 'b', name: 'Szótagok', from: 3, to: 2 }]);
});

test('különbség: első futás (nincs előző snapshot) → minden csomag új', () => {
  const next = JSON.parse(devText(BASE_COLS, BASE_PACKS));
  const d = diffSnapshots(null, next);
  assert.deepEqual(d.added.map((p) => p.id), ['a', 'b', 'c']);
  assert.equal(d.first, true);
});

test('különbség: azonos tartalom → üres; a Markdown kimondja, hogy nincs változás', () => {
  const a = JSON.parse(devText(BASE_COLS, BASE_PACKS));
  const b = JSON.parse(devText(BASE_COLS, BASE_PACKS, LATER));
  const d = diffSnapshots(a, b);
  assert.equal(d.empty, true);
  assert.match(diffMarkdown(d, { title: 'Dev' }), /nincs változás/i);
});

test('különbség Markdown: minden változás látszik az azonosítóval', () => {
  const prev = JSON.parse(devText(BASE_COLS, BASE_PACKS));
  const next = JSON.parse(devText(
    { a: ['a', 'e', 'i'], b: ['ma'], d: ['ló'] },
    [['a', 'Magánhangzók', 'prod', 'TRUE'], ['b', 'Szótagok (m)', 'dev'], ['d', 'Új', 'prod']],
    LATER,
  ));
  const md = diffMarkdown(diffSnapshots(prev, next), { title: 'Dev' });
  for (const s of ['`d`', '`c`', '`b`', '`a`', 'Szótagok (m)', 'prod → dev', '2 → 3']) assert.ok(md.includes(s), `hiányzik: ${s}\n${md}`);
});

// ---------------------------------------------------------------- 5.2 import

test('import (5.2): rögzített CSV-ből a golden dev.json bájtra azonosan (8.)', () => {
  const r = runImport({ cardsCsv: CARDS, packsCsv: PACKS, generatedAt: AT, prevDevText: null });
  assert.deepEqual(r.errors, []);
  assert.equal(r.devText, readFileSync(join(FIX, 'dev.golden.json'), 'utf8'));
  assert.equal(r.diff.first, true);
});

test('import (5.2): hibás sheet → nincs snapshot, és minden hiba listázva (8.)', () => {
  const r = runImport({
    cardsCsv: cardsTab({ a: ['a', '', 'e'], b: ['mi-{k}i'], x: ['ma'] }),
    packsCsv: packsTab([['a', 'A', 'prod'], ['b', '', 'prod', 'igen']]),
    generatedAt: AT, prevDevText: null,
  });
  assert.equal(r.devText, null);
  for (const c of ['GAP', 'INVALID_MARK', 'CARDS_COLUMN_WITHOUT_PACK', 'MISSING_NAME', 'INVALID_DEFAULT', 'NO_DEFAULT_DEV']) {
    assert.ok(codes(r).includes(c), `hiányzik: ${c}; kapott: ${codes(r)}`);
  }
});

test('import (5.2, 10.): a prod részhalmaz hibája (nincs prod default) már importkor kiderül', () => {
  const r = runImport({
    cardsCsv: cardsTab({ a: ['a'], b: ['ma'] }),
    packsCsv: packsTab([['a', 'A', 'dev', 'TRUE'], ['b', 'B', 'prod']]),
    generatedAt: AT, prevDevText: null,
  });
  assert.equal(r.devText, null);
  assert.deepEqual(codes(r), ['NO_DEFAULT_PROD']);
});

test('import: draft sehol, dev és prod a dev snapshotban (8.)', () => {
  const r = runImport({
    cardsCsv: cardsTab({ p: ['a'], d: ['e'], v: ['i'] }),
    packsCsv: packsTab([['p', 'P', 'prod', 'TRUE'], ['d', 'D', 'dev'], ['v', 'V', 'draft']]),
    generatedAt: AT, prevDevText: null,
  });
  assert.deepEqual(JSON.parse(r.devText).packs.map((p) => p.id), ['p', 'd']);
});

test('import: a különbség az előző dev snapshothoz képest készül', () => {
  const prevDevText = devText(BASE_COLS, BASE_PACKS);
  const r = runImport({ cardsCsv: cardsTab({ ...BASE_COLS, e: ['o'] }), packsCsv: packsTab([...BASE_PACKS, ['e', 'E', 'dev']]), generatedAt: LATER, prevDevText });
  assert.deepEqual(r.diff.added.map((p) => p.id), ['e']);
});

test('import: olvashatatlan előző dev.json nem állítja meg az importot (csak a különbség marad el)', () => {
  const r = runImport({ cardsCsv: CARDS, packsCsv: PACKS, generatedAt: AT, prevDevText: '{ nem json' });
  assert.deepEqual(r.errors, []);
  assert.ok(r.devText);
  assert.equal(r.diff, null);
});

test('import: HTML válasz CSV helyett (pl. a Google bejelentkező oldala) → hiba, nincs snapshot', () => {
  const r = runImport({ cardsCsv: '<!DOCTYPE html><html>…', packsCsv: PACKS, generatedAt: AT, prevDevText: null });
  assert.equal(r.devText, null);
  assert.deepEqual(codes(r), ['NOT_CSV']);
});

// ---------------------------------------------------------------- 5.3 élesítés

test('élesítés (5.3): a dev snapshotból készül, nem a sheetből; a prod csak prod csomag', () => {
  const dev = devText(BASE_COLS, BASE_PACKS);
  const r = runPromote({ devText: dev, prodText: null, generatedAt: LATER });
  assert.deepEqual(r.errors, []);
  const prod = JSON.parse(r.files['prod.json']);
  assert.equal(prod.environment, 'prod');
  assert.equal(prod.sourceGeneratedAt, AT);
  assert.equal(prod.generatedAt, LATER);
  assert.deepEqual(prod.packs.map((p) => p.id), ['a', 'b']);
});

test('élesítés (8.): a sheet dev import utáni módosítása nem jut prodra', () => {
  const dev = devText(BASE_COLS, BASE_PACKS);
  // a sheet közben megváltozott (a: ['ö']), de az élesítésnek nincs sheet-bemenete: a dev.json-ból dolgozik
  const prod = JSON.parse(runPromote({ devText: dev, prodText: null, generatedAt: LATER }).files['prod.json']);
  assert.deepEqual(prod.packs[0].cards, ['a', 'e']);
});

test('élesítés (5.3/6.): első élesítés: nincs prod.prev.json, ez nem hiba', () => {
  const r = runPromote({ devText: devText(BASE_COLS, BASE_PACKS), prodText: null, generatedAt: LATER });
  assert.deepEqual(Object.keys(r.files), ['prod.json']);
});

test('élesítés (5.3/6., 8.): a jelenlegi prod.json lesz a prod.prev.json', () => {
  const dev1 = devText(BASE_COLS, BASE_PACKS);
  const prod1 = runPromote({ devText: dev1, prodText: null, generatedAt: LATER }).files['prod.json'];
  const dev2 = devText({ ...BASE_COLS, a: ['a', 'e', 'u'] }, BASE_PACKS, LATER);
  const r = runPromote({ devText: dev2, prodText: prod1, generatedAt: LATEST });
  assert.deepEqual(r.errors, []);
  assert.equal(r.files['prod.prev.json'], prod1);
  assert.deepEqual(JSON.parse(r.files['prod.json']).packs[0].cards, ['a', 'e', 'u']);
  assert.deepEqual(r.diff.cardsChanged.map((c) => c.id), ['a']);
});

test('élesítés (5.3/4.): nincs prod csomag → hiba, nincs fájl', () => {
  const dev = devText({ a: ['a'] }, [['a', 'A', 'dev', 'TRUE']]);
  const r = runPromote({ devText: dev, prodText: null, generatedAt: LATER });
  assert.deepEqual(codes(r), ['NO_PROD_PACKS']);
  assert.deepEqual(r.files, {});
});

test('élesítés (5.3/2.): a dev snapshot újravalidálása; hibás dev.json → hiba, nincs fájl', () => {
  const bad = JSON.parse(devText(BASE_COLS, BASE_PACKS));
  bad.packs[0].cards.push('mi-{k}i');
  const r = runPromote({ devText: JSON.stringify(bad), prodText: null, generatedAt: LATER });
  assert.ok(codes(r).includes('INVALID_MARK'));
  assert.deepEqual(r.files, {});
});

test('élesítés: hiányzó vagy nem JSON dev.json → hiba', () => {
  assert.deepEqual(codes(runPromote({ devText: null, prodText: null, generatedAt: LATER })), ['NO_DEV_SNAPSHOT']);
  assert.deepEqual(codes(runPromote({ devText: 'nem json', prodText: null, generatedAt: LATER })), ['SNAPSHOT_INVALID']);
});

// ---------------------------------------------------------------- 5.4 visszaállítás

test('visszaállítás (5.4): felcseréli a prod.json és a prod.prev.json tartalmát; újrafuttatva újra előre', () => {
  const dev1 = devText(BASE_COLS, BASE_PACKS);
  const p1 = runPromote({ devText: dev1, prodText: null, generatedAt: LATER }).files['prod.json'];
  const dev2 = devText({ ...BASE_COLS, a: ['a', 'e', 'u'] }, BASE_PACKS, LATER);
  const step = runPromote({ devText: dev2, prodText: p1, generatedAt: LATEST }).files;
  const back = runRollback({ prodText: step['prod.json'], prevText: step['prod.prev.json'] });
  assert.deepEqual(back.errors, []);
  assert.equal(back.files['prod.json'], p1);
  assert.equal(back.files['prod.prev.json'], step['prod.json']);
  const again = runRollback({ prodText: back.files['prod.json'], prevText: back.files['prod.prev.json'] });
  assert.equal(again.files['prod.json'], step['prod.json']);
});

test('visszaállítás (5.4): nincs prod.prev.json → hiba, nincs fájl', () => {
  const r = runRollback({ prodText: '{}', prevText: null });
  assert.deepEqual(codes(r), ['NO_PREV_SNAPSHOT']);
  assert.deepEqual(r.files, {});
});

// ---------------------------------------------------------------- 5.5 deploy-beillesztés

const prodText = () => runPromote({ devText: devText(BASE_COLS, BASE_PACKS), prodText: null, generatedAt: LATER }).files['prod.json'];

test('deploy (5.5/2.): a régi (lists.txt-s) kódfa nem kap snapshotot, akkor sem, ha nincs snapshot', () => {
  assert.deepEqual(checkTreeSnapshot({ tree: { capable: false, supported: [] }, env: 'prod', snapshotText: null }), { action: 'skip', errors: [] });
  assert.deepEqual(checkTreeSnapshot({ tree: { capable: false, supported: [1] }, env: 'dev', snapshotText: devText(BASE_COLS, BASE_PACKS) }).action, 'skip');
});

test('deploy (5.5/3.): JSON-betöltős kódfa, hiányzó snapshot → a deploy megáll', () => {
  const r = checkTreeSnapshot({ tree: { capable: true, supported: [1] }, env: 'prod', snapshotText: null });
  assert.equal(r.action, 'fail');
  assert.deepEqual(codes(r), ['NO_SNAPSHOT']);
});

test('deploy (5.5/3.): a kódfa nem ismeri a schemaVersion-t → a deploy megáll', () => {
  const s = JSON.parse(prodText());
  s.schemaVersion = 2;
  const r = checkTreeSnapshot({ tree: { capable: true, supported: [1] }, env: 'prod', snapshotText: JSON.stringify(s) });
  assert.equal(r.action, 'fail');
  assert.deepEqual(codes(r), ['UNSUPPORTED_SCHEMA']);
});

test('deploy (5.5/3.): a kódfa saját SUPPORTED_SCHEMAS listája dönt (nem a deployé)', () => {
  const s = JSON.parse(prodText());
  s.schemaVersion = 2;
  const r = checkTreeSnapshot({ tree: { capable: true, supported: [1, 2] }, env: 'prod', snapshotText: JSON.stringify(s) });
  assert.equal(r.action, 'insert');
});

test('deploy: nem JSON snapshot → a deploy megáll', () => {
  const r = checkTreeSnapshot({ tree: { capable: true, supported: [1] }, env: 'dev', snapshotText: '{' });
  assert.equal(r.action, 'fail');
  assert.deepEqual(codes(r), ['SNAPSHOT_INVALID']);
});

test('deploy: rossz környezet snapshotja (dev.json a prod fába) → a deploy megáll', () => {
  const r = checkTreeSnapshot({ tree: { capable: true, supported: [1] }, env: 'prod', snapshotText: devText(BASE_COLS, BASE_PACKS) });
  assert.equal(r.action, 'fail');
  assert.deepEqual(codes(r), ['WRONG_ENVIRONMENT']);
});

test('deploy: rendben → beillesztés', () => {
  assert.equal(checkTreeSnapshot({ tree: { capable: true, supported: SUPPORTED_SCHEMAS }, env: 'prod', snapshotText: prodText() }).action, 'insert');
});

/** Egy kódfa minimális másolata; capable: a snapshot.js exportálja-e a LISTS_JSON-t (a PR4 betöltője). */
function fakeTree({ capable }) {
  const d = tmp();
  mkdirSync(join(d, 'js'), { recursive: true });
  cpSync(join(ROOT, 'js', 'core'), join(d, 'js', 'core'), { recursive: true });
  if (capable && !/export const LISTS_JSON\b/.test(readFileSync(join(d, 'js/core/snapshot.js'), 'utf8'))) {
    writeFileSync(join(d, 'js/core/snapshot.js'), `${readFileSync(join(d, 'js/core/snapshot.js'), 'utf8')}\nexport const LISTS_JSON = 'lists.json';\n`);
  }
  return d;
}

test('deploy: a kódfa képessége a saját snapshot.js-éből (LISTS_JSON export); snapshot.js nélkül régi', async () => {
  const old = tmp();
  const plain = fakeTree({ capable: false });
  const json = fakeTree({ capable: true });
  try {
    assert.deepEqual(await treeInfo(old), { capable: false, supported: [] });
    // PR1 után a snapshot.js már ott van, de a betöltő még nem a lists.json-t olvassa (PR4 előtt)
    assert.equal((await treeInfo(plain)).capable, false);
    assert.deepEqual(await treeInfo(json), { capable: true, supported: [1] });
  } finally { for (const d of [old, plain, json]) rmSync(d, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- parancssori belépő (fájlok)

const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });

test('CLI import: hibás sheet → kilépési kód 1, nincs dev.json, minden hiba a naplóban (::error::)', () => {
  const d = tmp();
  try {
    writeFileSync(join(d, 'cards.csv'), cardsTab({ a: ['a', '', 'e'], b: ['mi-{k}i'] }));
    writeFileSync(join(d, 'packs.csv'), packsTab([['a', 'A', 'prod', 'TRUE'], ['b', 'B', 'prod']]));
    const out = join(d, 'data');
    mkdirSync(out);
    const r = run('import', '--data', out, '--cards-file', join(d, 'cards.csv'), '--packs-file', join(d, 'packs.csv'));
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.equal(existsSync(join(out, 'dev.json')), false);
    const log = r.stdout + r.stderr;
    assert.equal((log.match(/::error/g) || []).length >= 2, true, log);
    assert.match(log, /Kártyák fül, A3/);
    assert.match(log, /Kártyák fül, B2/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('CLI import: rendben → dev.json a data mappában (a deploy és a commit a workflow dolga)', () => {
  const d = tmp();
  try {
    const out = join(d, 'data'); mkdirSync(out);
    const r = run('import', '--data', out, '--cards-file', join(FIX, 'cards.csv'), '--packs-file', join(FIX, 'packs.csv'), '--generated-at', AT);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(readFileSync(join(out, 'dev.json'), 'utf8'), readFileSync(join(FIX, 'dev.golden.json'), 'utf8'));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('CLI élesítés és visszaállítás: fájlok a data mappában; visszaállítás prev nélkül → kód 1, semmi nem változik', () => {
  const d = tmp();
  try {
    writeFileSync(join(d, 'dev.json'), devText(BASE_COLS, BASE_PACKS));
    assert.equal(run('rollback', '--data', d).status, 1);
    assert.equal(run('promote', '--data', d, '--generated-at', LATER).status, 0);
    const p1 = readFileSync(join(d, 'prod.json'), 'utf8');
    assert.equal(existsSync(join(d, 'prod.prev.json')), false);
    assert.equal(run('rollback', '--data', d).status, 1, 'első élesítés után még nincs mire visszaállni');
    assert.equal(readFileSync(join(d, 'prod.json'), 'utf8'), p1);

    writeFileSync(join(d, 'dev.json'), devText({ ...BASE_COLS, a: ['a', 'e', 'u'] }, BASE_PACKS, LATER));
    assert.equal(run('promote', '--data', d, '--generated-at', LATEST).status, 0);
    const p2 = readFileSync(join(d, 'prod.json'), 'utf8');
    assert.equal(readFileSync(join(d, 'prod.prev.json'), 'utf8'), p1);

    assert.equal(run('rollback', '--data', d).status, 0);
    assert.equal(readFileSync(join(d, 'prod.json'), 'utf8'), p1);
    assert.equal(readFileSync(join(d, 'prod.prev.json'), 'utf8'), p2);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('CLI insert: régi kódfa → kód 0, nincs lists.json; JSON-betöltős fa snapshot nélkül → kód 1', () => {
  const old = fakeTree({ capable: false });
  const json = fakeTree({ capable: true });
  const data = tmp();
  try {
    assert.equal(run('insert', '--tree', old, '--env', 'prod', '--data', data).status, 0);
    assert.equal(existsSync(join(old, 'lists.json')), false);
    assert.equal(run('insert', '--tree', json, '--env', 'prod', '--data', data).status, 1);
    assert.equal(existsSync(join(json, 'lists.json')), false);

    writeFileSync(join(data, 'prod.json'), prodText());
    assert.equal(run('insert', '--tree', json, '--env', 'prod', '--data', data).status, 0);
    assert.equal(readFileSync(join(json, 'lists.json'), 'utf8'), prodText());
  } finally { for (const d of [old, json, data]) rmSync(d, { recursive: true, force: true }); }
});

test('CLI insert: hiányzó lists-data ág (nincs data mappa) régi fánál nem hiba', () => {
  const old = fakeTree({ capable: false });
  try {
    assert.equal(run('insert', '--tree', old, '--env', 'dev', '--data', join(old, 'nincs-ilyen')).status, 0);
  } finally { rmSync(old, { recursive: true, force: true }); }
});
