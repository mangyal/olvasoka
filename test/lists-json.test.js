// Kártyacsomagok JSON adatmodellje (docs/lists-json-specifikacio.md), PR1: validátor, generátor,
// élesítés-logika, snapshot-olvasó, közös hosszfüggvény. A tesztek a hibák `code`-ját nézik, nem a szöveget.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildSnapshots, promoteSnapshot, validateSnapshot, serializeSnapshot, ERR } from '../js/core/lists-json.js';
import { readSnapshot, SCHEMA_VERSION, SUPPORTED_SCHEMAS } from '../js/core/snapshot.js';
import { cardLength, graphemeCount, CARD_MAXLEN, CARD_MAXLEN_SENTENCE } from '../js/core/items.js';
import { DEFAULT_SOUNDS } from '../js/core/hangok.js';

const FIX = join(import.meta.dirname, 'fixtures', 'lists-json');
const AT = '2026-12-07T20:00:00Z';
const LATER = '2026-12-08T09:00:00Z';
const FAMILY = '👨‍👩‍👧';   // ZWJ-szekvencia: 5 kódpont, 1 graféma

/** CSV a sorokból, minden mező idézőjelben (a Google is így adhatja). */
const csv = (rows) => rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
/** Kártyák fül oszlopokból: { id: [kártyák…] } → CSV (rövidebb oszlop üres cellákkal kiegészítve). */
const cardsTab = (cols) => {
  const ids = Object.keys(cols);
  const h = Math.max(0, ...ids.map((k) => cols[k].length));
  return csv([ids, ...Array.from({ length: h }, (_, r) => ids.map((k) => cols[k][r] ?? ''))]);
};
const HEAD = ['id', 'name', 'stage', 'default', 'newLetters', 'description'];
/** packs fül: [id, name, stage, default?, newLetters?, description?] sorok. */
const packsTab = (rows) => csv([HEAD, ...rows.map((r) => HEAD.map((_, i) => r[i] ?? ''))]);

const build = (cols, packs) => buildSnapshots({ cardsCsv: cardsTab(cols), packsCsv: packsTab(packs), generatedAt: AT });
const codes = (r) => r.errors.map((e) => e.code);
const hasError = (r, code, where = {}) => {
  const hit = r.errors.find((e) => e.code === code && Object.entries(where).every(([k, v]) => e[k] === v));
  assert.ok(hit, `várt hiba: ${code} ${JSON.stringify(where)}; kapott: ${JSON.stringify(r.errors)}`);
  return hit;
};
/** Egy érvényes alap, amelyre egy-egy hibát rá lehet tenni. */
const OK_COLS = { a: ['a', 'e'], b: ['ma'] };
const OK_PACKS = [['a', 'Magánhangzók', 'prod', 'TRUE'], ['b', 'Szótagok', 'prod']];

// ---------------------------------------------------------------- érvényes eset

test('érvényes sheet: dev és prod snapshot, hiba nélkül (3.)', () => {
  const r = build(
    {
      l2: ['a', 'e', 'a'],                                   // ismétlés: súlyozás, megmarad
      l1: ['{m}a-ma', '  a   ló  húz. ', 'ma'],              // tisztítás: trim, szóközök egyre
      mondat: ['{k}a-ti, hív a pa-pa.', `a ${FAMILY} jön.`],   // vesszős mondat egy kártya; emoji
      vazlat: ['x'],
    },
    [
      ['l1', 'Szótagok', 'dev', '', 'm sz', `Leírás ${FAMILY}`],
      ['l2', 'Magánhangzók 🙂', 'prod', 'TRUE', 'a e'],
      ['mondat', 'Szótagok', 'prod'],                          // azonos név: nem hiba
      ['vazlat', 'Vázlat', 'draft'],
    ],
  );
  assert.deepEqual(r.errors, []);
  const { dev, prod } = r;

  assert.equal(dev.schemaVersion, 1);
  assert.equal(dev.environment, 'dev');
  assert.equal(dev.generatedAt, AT);
  assert.equal(dev.sourceGeneratedAt, null);
  assert.deepEqual(dev.packs.map((p) => p.id), ['l2', 'l1', 'mondat'], 'a kártyák fül oszlopsorrendje; draft nincs');
  assert.deepEqual(prod.packs.map((p) => p.id), ['l2', 'mondat'], 'prod: csak a prod stage, ugyanabban a sorrendben');
  assert.equal(prod.environment, 'prod');

  const [l2, l1, mondat] = dev.packs;
  assert.deepEqual(Object.keys(l2), ['id', 'name', 'stage', 'default', 'newLetters', 'description', 'cards']);
  assert.deepEqual(l2.cards, ['a', 'e', 'a']);
  assert.deepEqual(l1.cards, ['{m}a-ma', 'a ló húz.', 'ma'], 'a jelölés megmarad, a szöveg cleanItem-alakú');
  assert.deepEqual(mondat.cards, ['{k}a-ti, hív a pa-pa.', `a ${FAMILY} jön.`]);
  assert.equal(l2.name, 'Magánhangzók 🙂');
  assert.equal(l1.name, mondat.name);
  assert.equal(l2.default, true);
  assert.equal(l1.default, false, 'a default mindig boolean');
  assert.deepEqual(l1.newLetters, ['m', 'sz'], 'a többjegyű betű egy elem');
  assert.deepEqual(mondat.newLetters, [], 'a newLetters mindig tömb');
  assert.equal(l1.description, `Leírás ${FAMILY}`);
  assert.equal(l2.description, null, 'üres leírás: null');
});

test('érvényes sheet: a ZWJ-emoji bájtra változatlanul kerül a JSON-ba (3.1)', () => {
  const r = build({ a: [`${FAMILY}`, `ma ${FAMILY}`] }, [['a', `Család ${FAMILY}`, 'prod', 'TRUE', '', `${FAMILY}`]]);
  assert.deepEqual(r.errors, []);
  const out = serializeSnapshot(r.dev);
  assert.ok(out.includes(`"Család ${FAMILY}"`));
  assert.ok(out.includes(`"${FAMILY}"`));
  assert.ok(out.includes(`"ma ${FAMILY}"`));
  assert.equal(Buffer.from(r.dev.packs[0].cards[0]).toString('hex'), Buffer.from(FAMILY).toString('hex'));
});

test('az oszlop végi üres cellák nem számítanak; a packs fül sorrendje nem számít (2.1, 2.2)', () => {
  const r = build({ b: ['ma', '', '', ''], a: ['a'] }, [['a', 'A', 'prod', 'TRUE'], ['b', 'B', 'prod']]);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.dev.packs.map((p) => p.id), ['b', 'a']);
  assert.deepEqual(r.dev.packs[0].cards, ['ma']);
});

test('csak draft és dev csomagok mellett a prod kimenet üres, ez importkor nem hiba (4./10.)', () => {
  const r = build({ a: ['a'] }, [['a', 'A', 'dev', 'TRUE']]);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.prod.packs, []);
});

// ---------------------------------------------------------------- golden

test('golden: rögzített CSV-ből bájtra azonos JSON (8.)', () => {
  const r = buildSnapshots({
    cardsCsv: readFileSync(join(FIX, 'cards.csv'), 'utf8'),
    packsCsv: readFileSync(join(FIX, 'packs.csv'), 'utf8'),
    generatedAt: AT,
  });
  assert.deepEqual(r.errors, []);
  const got = Buffer.from(serializeSnapshot(r.dev), 'utf8');
  const want = readFileSync(join(FIX, 'dev.golden.json'));
  assert.ok(got.equals(want), `eltér a golden fájltól:\n${got.toString('utf8')}`);
});

// ---------------------------------------------------------------- hibák (4.)

test('hiba esetén nincs snapshot, és minden hiba listázva van (fail hard)', () => {
  const r = build(
    { a: ['a', 'mi-{k}i'], x: ['ma'], c: [] },
    [['a', '', 'prod', 'TRUE'], ['b', 'B', 'prod']],
  );
  assert.equal(r.dev, null);
  assert.equal(r.prod, null);
  for (const c of [ERR.INVALID_MARK, ERR.MISSING_NAME, ERR.CARDS_COLUMN_WITHOUT_PACK, ERR.PACK_WITHOUT_COLUMN]) {
    assert.ok(codes(r).includes(c), `hiányzik: ${c}`);
  }
});

test('a hiba strukturált objektum: code, tab, col, row, message', () => {
  const r = build({ a: ['a', 'mi-{k}i'] }, [['a', 'A', 'prod', 'TRUE']]);
  const e = hasError(r, ERR.INVALID_MARK);
  assert.deepEqual(Object.keys(e).sort(), ['code', 'col', 'message', 'row', 'tab']);
  assert.equal(e.tab, 'cards');
  assert.equal(e.col, 'A');
  assert.equal(e.row, 3, 'a táblázat sorszáma, 1-től (az 1. sor az azonosító)');
  assert.equal(typeof e.message, 'string');
  assert.ok(e.message.length > 0);
});

test('1. a kártyák fül oszlopához nincs packs sor', () => {
  const r = build({ ...OK_COLS, c: ['i'] }, OK_PACKS);
  hasError(r, ERR.CARDS_COLUMN_WITHOUT_PACK, { tab: 'cards', col: 'C', row: 1 });
});

test('1. azonosító nélküli, de kártyát tartalmazó oszlop is gazdátlan oszlop', () => {
  const r = buildSnapshots({
    cardsCsv: csv([['a', 'b', ''], ['a', 'ma', 'i']]),
    packsCsv: packsTab(OK_PACKS),
    generatedAt: AT,
  });
  hasError(r, ERR.CARDS_COLUMN_WITHOUT_PACK, { col: 'C', row: 1 });
});

test('2. packs sor, amelyhez nincs oszlop', () => {
  const r = build(OK_COLS, [...OK_PACKS, ['c', 'C', 'dev']]);
  hasError(r, ERR.PACK_WITHOUT_COLUMN, { tab: 'packs', row: 4 });
});

test('3. ismétlődő id a packs fülön és a kártyák fülön; ismétlődő név nem hiba', () => {
  const p = build(OK_COLS, [...OK_PACKS, ['b', 'Másik', 'dev']]);
  hasError(p, ERR.DUPLICATE_ID, { tab: 'packs', row: 4 });

  const c = buildSnapshots({
    cardsCsv: csv([['a', 'b', 'b'], ['a', 'ma', 'mi']]),
    packsCsv: packsTab(OK_PACKS),
    generatedAt: AT,
  });
  hasError(c, ERR.DUPLICATE_ID, { tab: 'cards', col: 'C', row: 1 });

  const n = build(OK_COLS, [['a', 'Ugyanaz', 'prod', 'TRUE'], ['b', 'Ugyanaz', 'prod']]);
  assert.deepEqual(n.errors, []);
});

test('4. érvénytelen id formátum', () => {
  for (const bad of ['L12', 'l 12', 'l_12', 'ló', 'l12🙂']) {
    const r = build({ [bad]: ['a'] }, [[bad, 'A', 'prod', 'TRUE']]);
    hasError(r, ERR.INVALID_ID, { tab: 'packs', row: 2 });
  }
  for (const good of ['l12', 'a-b-1', '0']) {
    assert.deepEqual(build({ [good]: ['a'] }, [[good, 'A', 'prod', 'TRUE']]).errors, [], good);
  }
});

test('4. hiányzó name', () => {
  hasError(build(OK_COLS, [['a', '  ', 'prod', 'TRUE'], OK_PACKS[1]]), ERR.MISSING_NAME, { tab: 'packs', row: 2, col: 'B' });
});

test('4. érvénytelen stage', () => {
  for (const bad of ['', 'Prod', 'teszt', 'éles']) {
    hasError(build(OK_COLS, [OK_PACKS[0], ['b', 'B', bad]]), ERR.INVALID_STAGE, { tab: 'packs', row: 3, col: 'C' });
  }
});

test('4. érvénytelen default érték (TRUE, FALSE vagy üres; döntés 2026-12-08: a FALSE a jelölőnégyzet miatt)', () => {
  for (const bad of ['igen', '1', 'x', 'IGAZ']) {
    hasError(build(OK_COLS, [OK_PACKS[0], ['b', 'B', 'prod', bad]]), ERR.INVALID_DEFAULT, { tab: 'packs', row: 3, col: 'D' });
  }
  const r = build(OK_COLS, [OK_PACKS[0], ['b', 'B', 'prod', 'FALSE']]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.dev.packs[1].default, false);
});

test('packs fül fejléc: oszlopnév szerint, bármilyen sorrendben; ismeretlen oszlop nem számít (döntés 2026-12-08)', () => {
  const packsCsv = csv([
    ['megjegyzés', 'stage', 'description', 'name', 'id', 'default', 'newLetters'],
    ['bármi', 'prod', 'Leírás', 'A', 'a', 'TRUE', ''],
    ['', 'prod', '', 'B', 'b', '', 'm'],
  ]);
  const r = buildSnapshots({ cardsCsv: cardsTab(OK_COLS), packsCsv, generatedAt: AT });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.dev.packs.map((p) => [p.id, p.name, p.default, p.description]), [['a', 'A', true, 'Leírás'], ['b', 'B', false, null]]);
});

test('packs fül fejléc: hiányzó kötelező oszlop (id, name, stage) → MISSING_COLUMN (döntés 2026-12-08)', () => {
  for (const missing of ['id', 'name', 'stage']) {
    const head = HEAD.filter((h) => h !== missing);
    const r = buildSnapshots({ cardsCsv: cardsTab(OK_COLS), packsCsv: csv([head]), generatedAt: AT });
    hasError(r, ERR.MISSING_COLUMN, { tab: 'packs', row: 1 });
    assert.equal(r.dev, null);
  }
  const typo = buildSnapshots({ cardsCsv: cardsTab(OK_COLS), packsCsv: csv([['ID', 'name', 'stage'], ['a', 'A', 'prod']]), generatedAt: AT });
  hasError(typo, ERR.MISSING_COLUMN);
  const optional = buildSnapshots({ cardsCsv: cardsTab(OK_COLS), packsCsv: csv([['id', 'name', 'stage'], ['a', 'A', 'prod'], ['b', 'B', 'prod']]), generatedAt: AT });
  // a default, newLetters, description oszlop elhagyható; default nélkül csak a 9./10. hiba jön
  assert.deepEqual(codes(optional).sort(), [ERR.NO_DEFAULT_DEV, ERR.NO_DEFAULT_PROD].sort());
});

test('teljesen üres oszlop (kártyák) és teljesen üres sor (packs) csendben kimarad (döntés 2026-12-08)', () => {
  const r = buildSnapshots({
    cardsCsv: csv([['a', '', 'b'], ['a', '', 'ma'], ['e', '', '']]),
    packsCsv: csv([HEAD, ['a', 'A', 'prod', 'TRUE', '', ''], ['', '', '', '', '', ''], ['b', 'B', 'prod', '', '', '']]),
    generatedAt: AT,
  });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.dev.packs.map((p) => p.id), ['a', 'b']);
  // a hely továbbra is a valódi táblázatcella: b a C oszlopban, a 4. sorban
  const bad = buildSnapshots({
    cardsCsv: csv([['a', '', 'b'], ['a', '', 'mi-{k}i']]),
    packsCsv: csv([HEAD, ['a', 'A', 'prod', 'TRUE'], ['', '', ''], ['b', '', 'prod']]),
    generatedAt: AT,
  });
  hasError(bad, ERR.INVALID_MARK, { col: 'C', row: 2 });
  hasError(bad, ERR.MISSING_NAME, { row: 4 });
});

test('5. newLetters ismeretlen elemmel; a többjegyű betű egy elem', () => {
  hasError(build(OK_COLS, [OK_PACKS[0], ['b', 'B', 'prod', '', 'm q']]), ERR.UNKNOWN_LETTER, { tab: 'packs', row: 3, col: 'E' });
  hasError(build(OK_COLS, [OK_PACKS[0], ['b', 'B', 'prod', '', 'M']]), ERR.UNKNOWN_LETTER);
  hasError(build(OK_COLS, [OK_PACKS[0], ['b', 'B', 'prod', '', 'msz']]), ERR.UNKNOWN_LETTER);
  assert.deepEqual(build(OK_COLS, [OK_PACKS[0], ['b', 'B', 'prod', '', ' dzs  gy ő ']]).errors, []);
});

test('5. a betűkészlet a hívótól jön (hangok.json), alapból a beépített osztályozás', () => {
  const sounds = { ...DEFAULT_SOUNDS, maganhangzo: [...DEFAULT_SOUNDS.maganhangzo].filter((x) => x !== 'ű') };
  const args = { cardsCsv: cardsTab(OK_COLS), packsCsv: packsTab([OK_PACKS[0], ['b', 'B', 'prod', '', 'ű']]), generatedAt: AT };
  assert.deepEqual(buildSnapshots(args).errors, []);
  assert.deepEqual(codes(buildSnapshots({ ...args, sounds })), [ERR.UNKNOWN_LETTER]);
});

test('6. üres csomag, draft is', () => {
  hasError(build({ ...OK_COLS, c: [] }, [...OK_PACKS, ['c', 'C', 'dev']]), ERR.EMPTY_PACK, { tab: 'cards', col: 'C', row: 1 });
  hasError(build({ ...OK_COLS, c: ['', ''] }, [...OK_PACKS, ['c', 'C', 'draft']]), ERR.EMPTY_PACK, { col: 'C' });
});

test('7. hibás jelölés a parseMarks szerint', () => {
  for (const bad of ['{m', 'm}a', '{}a', '{{m}}a', 'mi-{k}i', '{M}a', '{s}zó', '{ma}']) {
    hasError(build({ a: ['a', bad], b: ['ma'] }, OK_PACKS), ERR.INVALID_MARK, { tab: 'cards', col: 'A', row: 3 });
  }
  for (const good of ['{sz}ó', '{l}a-li {m}a-mi.', '{dzs}ip']) {
    assert.deepEqual(build({ a: ['a', good], b: ['ma'] }, OK_PACKS).errors, [], good);
  }
});

test('7. sortörés a cellában', () => {
  for (const bad of ['a\nló', 'a\r\nló', 'ma\n']) {
    hasError(build({ a: ['a', bad], b: ['ma'] }, OK_PACKS), ERR.LINE_BREAK, { col: 'A', row: 3 });
  }
});

test('7. üres cella két kártya között (lyuk), a csak szóközös cella is üres', () => {
  hasError(build({ a: ['a', '', 'e'], b: ['ma'] }, OK_PACKS), ERR.GAP, { col: 'A', row: 3 });
  hasError(build({ a: ['a', '   ', 'e'], b: ['ma'] }, OK_PACKS), ERR.GAP, { col: 'A', row: 3 });
});

test('8. túl hosszú kártya (graféma-klaszterekben)', () => {
  hasError(build({ a: ['a', 'm'.repeat(21)], b: ['ma'] }, OK_PACKS), ERR.CARD_TOO_LONG, { col: 'A', row: 3 });
  const s81 = 'a ' + 'm'.repeat(79);
  hasError(build({ a: ['a', s81], b: ['ma'] }, OK_PACKS), ERR.CARD_TOO_LONG, { col: 'A', row: 3 });
  assert.deepEqual(build({ a: ['a', 'm'.repeat(20), 'a ' + 'm'.repeat(78)], b: ['ma'] }, OK_PACKS).errors, []);
  assert.deepEqual(build({ a: ['a', FAMILY.repeat(20)], b: ['ma'] }, OK_PACKS).errors, [], '20 ZWJ-emoji = 20 graféma');
});

test('9. a dev kimenetben nincs default csomag (a draft default nem számít)', () => {
  hasError(build(OK_COLS, [['a', 'A', 'prod'], ['b', 'B', 'dev']]), ERR.NO_DEFAULT_DEV);
  hasError(build({ ...OK_COLS, c: ['i'] }, [['a', 'A', 'prod'], ['b', 'B', 'dev'], ['c', 'C', 'draft', 'TRUE']]), ERR.NO_DEFAULT_DEV);
});

test('10. a prod kimenetben van csomag, de nincs köztük default: már importkor hiba', () => {
  const r = build(OK_COLS, [['a', 'A', 'dev', 'TRUE'], ['b', 'B', 'prod']]);
  hasError(r, ERR.NO_DEFAULT_PROD);
  assert.ok(!codes(r).includes(ERR.NO_DEFAULT_DEV));
});

test('a draft csomag kártyái is validálódnak', () => {
  hasError(build({ ...OK_COLS, c: ['mi-{k}i'] }, [...OK_PACKS, ['c', 'C', 'draft']]), ERR.INVALID_MARK, { col: 'C' });
});

test('több hiba egyszerre: mind listázva, nem áll meg az elsőnél', () => {
  const r = build(
    { a: ['a', 'mi-{k}i', '', 'm'.repeat(25)], b: ['ma'] },
    [['a', 'A', 'prod', 'TRUE', 'q'], ['b', '', 'nincs']],
  );
  for (const c of [ERR.INVALID_MARK, ERR.GAP, ERR.CARD_TOO_LONG, ERR.UNKNOWN_LETTER, ERR.MISSING_NAME, ERR.INVALID_STAGE]) {
    assert.ok(codes(r).includes(c), `hiányzik: ${c}`);
  }
});

// ---------------------------------------------------------------- élesítés (5.3)

const devOf = (cols, packs) => {
  const r = build(cols, packs);
  assert.deepEqual(r.errors, []);
  return r.dev;
};
const DEV = () => devOf({ p1: ['a'], d1: ['ma'], p2: ['e'] }, [['p1', 'P1', 'prod'], ['d1', 'D1', 'dev', 'TRUE'], ['p2', 'P2', 'prod', 'TRUE']]);

test('élesítés: a dev snapshotból, a prod csomagokkal, sourceGeneratedAt = dev generatedAt', () => {
  const r = promoteSnapshot(DEV(), { generatedAt: LATER });
  assert.deepEqual(r.errors, []);
  assert.equal(r.prod.environment, 'prod');
  assert.equal(r.prod.generatedAt, LATER);
  assert.equal(r.prod.sourceGeneratedAt, AT);
  assert.deepEqual(r.prod.packs.map((p) => p.id), ['p1', 'p2']);
  assert.ok(r.prod.packs.every((p) => p.stage === 'prod'));
  assert.deepEqual(Object.keys(r.prod), ['schemaVersion', 'environment', 'generatedAt', 'sourceGeneratedAt', 'packs']);
});

test('élesítés: az importkori prod részhalmaz megegyezik az élesítettel (a dátumokon kívül)', () => {
  const r = build({ p1: ['a'], d1: ['ma'], p2: ['e'] }, [['p1', 'P1', 'prod'], ['d1', 'D1', 'dev', 'TRUE'], ['p2', 'P2', 'prod', 'TRUE']]);
  const p = promoteSnapshot(r.dev, { generatedAt: LATER });
  assert.deepEqual(p.prod.packs, r.prod.packs);
});

test('élesítés: hiba, ha nincs prod csomag', () => {
  const dev = devOf(OK_COLS, [['a', 'A', 'dev', 'TRUE'], ['b', 'B', 'dev']]);
  const r = promoteSnapshot(dev, { generatedAt: LATER });
  assert.equal(r.prod, null);
  assert.deepEqual(codes(r), [ERR.NO_PROD_PACKS]);
});

test('élesítés: hiba, ha a prod csomagok közt nincs default', () => {
  const dev = DEV();
  dev.packs.find((p) => p.id === 'p2').default = false;
  const r = promoteSnapshot(dev, { generatedAt: LATER });
  assert.equal(r.prod, null);
  assert.ok(codes(r).includes(ERR.NO_DEFAULT_PROD));
});

test('élesítés: újravalidálja a dev snapshotot (pl. utólag elrontott kártya)', () => {
  const dev = DEV();
  dev.packs[0].cards.push('mi-{k}i');
  const r = promoteSnapshot(dev, { generatedAt: LATER });
  assert.equal(r.prod, null);
  hasError(r, ERR.INVALID_MARK, { tab: 'dev.json', col: 'p1', row: 2 });
});

test('élesítés: nem dev környezetű snapshotot nem élesít', () => {
  const prod = promoteSnapshot(DEV(), { generatedAt: LATER }).prod;
  const r = promoteSnapshot(prod, { generatedAt: LATER });
  assert.equal(r.prod, null);
  assert.ok(codes(r).includes(ERR.SNAPSHOT_INVALID));
});

// ---------------------------------------------------------------- snapshot-validátor

test('validateSnapshot: az érvényes dev és prod snapshot hibátlan', () => {
  const dev = DEV();
  assert.deepEqual(validateSnapshot(dev), []);
  assert.deepEqual(validateSnapshot(promoteSnapshot(dev, { generatedAt: LATER }).prod), []);
});

test('validateSnapshot: a 4. pont szabályai a JSON-ra is (hely: fájl, csomag-id, kártya sorszáma)', () => {
  const mk = (edit) => { const d = DEV(); edit(d); return validateSnapshot(d).map((e) => e.code); };
  assert.ok(mk((d) => { d.packs[1].id = d.packs[0].id; }).includes(ERR.DUPLICATE_ID));
  assert.ok(mk((d) => { d.packs[0].id = 'P 1'; }).includes(ERR.INVALID_ID));
  assert.ok(mk((d) => { d.packs[0].name = ''; }).includes(ERR.MISSING_NAME));
  assert.ok(mk((d) => { d.packs[0].stage = 'draft'; }).includes(ERR.INVALID_STAGE), 'draft nem lehet snapshotban');
  assert.ok(mk((d) => { d.packs[0].newLetters = ['q']; }).includes(ERR.UNKNOWN_LETTER));
  assert.ok(mk((d) => { d.packs[0].cards = []; }).includes(ERR.EMPTY_PACK));
  assert.ok(mk((d) => { d.packs[0].cards = ['a\nb']; }).includes(ERR.LINE_BREAK));
  assert.ok(mk((d) => { d.packs[0].cards = ['m'.repeat(21)]; }).includes(ERR.CARD_TOO_LONG));
  assert.ok(mk((d) => { d.packs.forEach((p) => { p.default = false; }); }).includes(ERR.NO_DEFAULT_DEV));
  assert.ok(mk((d) => { d.packs[0].cards = [' a ']; }).includes(ERR.SNAPSHOT_INVALID), 'nem cleanItem-alakú kártya');
  assert.ok(mk((d) => { d.packs[0].default = 'TRUE'; }).includes(ERR.SNAPSHOT_INVALID), 'a default boolean');
  assert.ok(mk((d) => { d.schemaVersion = 2; }).includes(ERR.SNAPSHOT_INVALID));
});

test('validateSnapshot: prod snapshotban csak prod stage állhat', () => {
  const prod = promoteSnapshot(DEV(), { generatedAt: LATER }).prod;
  prod.packs[0].stage = 'dev';
  assert.ok(validateSnapshot(prod).map((e) => e.code).includes(ERR.INVALID_STAGE));
});

// ---------------------------------------------------------------- snapshot-olvasó (6.1, 3.)

test('readSnapshot: a szerializált snapshot visszaolvasva ugyanaz', () => {
  const dev = DEV();
  assert.deepEqual(readSnapshot(serializeSnapshot(dev)), dev);
});

test('readSnapshot: csak az ismert schemaVersion', () => {
  assert.equal(SCHEMA_VERSION, 1);
  assert.deepEqual(SUPPORTED_SCHEMAS, [1]);
  const s = JSON.parse(serializeSnapshot(DEV()));
  assert.throws(() => readSnapshot(JSON.stringify({ ...s, schemaVersion: 2 })), /schemaVersion|verzi/i);
  assert.throws(() => readSnapshot(JSON.stringify({ ...s, schemaVersion: '1' })));
  assert.throws(() => readSnapshot(JSON.stringify({ ...s, packs: undefined })));
});

test('readSnapshot: hibás JSON → Error, emberi üzenettel', () => {
  assert.throws(() => readSnapshot('{nem json'), (e) => e instanceof Error && e.message.length > 0);
  assert.throws(() => readSnapshot('<!doctype html>'));
  assert.throws(() => readSnapshot('null'));
});

test('serializeSnapshot: 2 szóközös behúzás, záró újsor, UTF-8 emoji escape nélkül', () => {
  const out = serializeSnapshot(devOf({ a: [FAMILY] }, [['a', 'A', 'prod', 'TRUE']]));
  assert.ok(out.endsWith('}\n'));
  assert.ok(out.startsWith('{\n  "schemaVersion": 1,'));
  assert.ok(!/\\u[0-9a-f]{4}/i.test(out));
});

// ---------------------------------------------------------------- közös hosszfüggvény (3.2)

test('graphemeCount: graféma-klaszterek, nem kódpontok', () => {
  assert.equal(graphemeCount('ma-ma'), 5);
  assert.equal(graphemeCount(FAMILY), 1);
  assert.equal(graphemeCount('👍🏽'), 1, 'bőrszín-módosító');
  assert.equal(graphemeCount('🇭🇺'), 1, 'zászló');
  assert.equal(graphemeCount('❤️'), 1, 'variációs szelektor');
  assert.equal(graphemeCount('e\u0301'), 1, 'kombináló ékezet');
});

test('cardLength: mondatra 80, másra 20 graféma; 80/20 átmegy, 81/21 nem', () => {
  assert.equal(CARD_MAXLEN, 20);
  assert.equal(CARD_MAXLEN_SENTENCE, 80);
  const s80 = 'a ' + 'm'.repeat(78), s81 = 'a ' + 'm'.repeat(79);
  assert.deepEqual(cardLength(s80), { length: 80, max: 80, ok: true });
  assert.deepEqual(cardLength(s81), { length: 81, max: 80, ok: false });
  assert.deepEqual(cardLength('m'.repeat(20)), { length: 20, max: 20, ok: true });
  assert.deepEqual(cardLength('m'.repeat(21)), { length: 21, max: 20, ok: false });
  assert.equal(cardLength(FAMILY.repeat(20)).ok, true);
  assert.equal(cardLength(FAMILY.repeat(21)).ok, false);
});

test('hossz: a jelölés zárójelei nem számítanak (a mai számolás a zárójel nélküli alakon megy)', () => {
  assert.deepEqual(build({ a: ['a', '{m}' + 'm'.repeat(19)], b: ['ma'] }, OK_PACKS).errors, [], '23 karakter, 20 graféma jelölés nélkül');
  hasError(build({ a: ['a', '{m}' + 'm'.repeat(20)], b: ['ma'] }, OK_PACKS), ERR.CARD_TOO_LONG);
});
