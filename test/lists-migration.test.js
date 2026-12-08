// Egyszeri migráció a két régi táblázatból az új, egy-táblázatos szerkezetre (docs/lists-json-specifikacio.md, 7.).
// Döntések (2026-12-08): eltérő default jelölőnél a prod nyer; amit a mai értelmező kihagy, az kimarad
// (figyelmeztetéssel); a közös csomag kártyáinál a sorrend is számít.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  readOldSheet, diffSheets, migrate, parity, toCsv, slugId, assignIds,
} from '../.github/scripts/lists-migration.mjs';
import { parseCsv } from '../js/core/csv.js';
import { parseSheetCsv } from '../js/core/lists.js';
import { buildSnapshots } from '../js/core/lists-json.js';

const CLI = join(import.meta.dirname, '..', '.github', 'scripts', 'migrate-lists.mjs');
const FAMILY = '👨‍👩‍👧';

/** Régi táblázat oszlopokból: [név, jelölő|null, ...kártyák] → CSV. */
const oldSheet = (cols) => {
  const body = cols.map(([name, flag, ...cards]) => [name, ...(flag === null ? [] : [flag]), ...cards]);
  const h = Math.max(...body.map((c) => c.length));
  return toCsv(Array.from({ length: h }, (_, r) => body.map((c) => c[r] ?? '')));
};
const names = (s) => s.packs.map((p) => p.name);

// ---------------------------------------------------------------- régi táblázat olvasása

test('readOldSheet: a mai értelmező szabályai, a kártyák jelöléssel, tisztítva', () => {
  const s = readOldSheet(oldSheet([
    ['Magánhangzók', 'TRUE', 'a', ' e ', 'a'],
    ['#Szótagok', 'FALSE', '{m}a-ma', 'a   ló\nhúz.'],
    ['Szavak', null, 'ma-ma', 'mi'],                  // nincs jelölő: a 2. sor kártya
  ]));
  assert.deepEqual(names(s), ['Magánhangzók', 'Szótagok', 'Szavak'], 'a # levágva; a forrás sorrendje');
  assert.deepEqual(s.packs.map((p) => p.preset), [true, false, false]);
  assert.deepEqual(s.packs[0].cards, ['a', 'e', 'a'], 'ismétlés megmarad');
  assert.deepEqual(s.packs[1].cards, ['{m}a-ma', 'a ló húz.'], 'a jelölés megmarad, a sortörés szóköz lett (cleanItem)');
  assert.deepEqual(s.packs[2].cards, ['ma-ma', 'mi']);
  assert.deepEqual(s.problems, []);
});

test('readOldSheet: a lyukas oszlop összezárva (a mai app sem látja az üres cellát)', () => {
  const s = readOldSheet(oldSheet([['A', 'TRUE', 'a', '', 'e']]));
  assert.deepEqual(s.packs[0].cards, ['a', 'e']);
});

test('readOldSheet: amit a mai értelmező kihagy, az kimarad, és figyelmeztetés jön', () => {
  const s = readOldSheet(oldSheet([
    ['A', 'TRUE', 'a', 'mi-{k}i', '#x', 'm'.repeat(21), 'a ' + 'm'.repeat(39), 'e'],
    ['a', 'TRUE', 'ugyanaz a név, kisbetűvel'],
    ['', null, 'név nélküli oszlop'],
    ['B', null, 'ma'],
  ]));
  assert.deepEqual(names(s), ['A', 'B']);
  assert.deepEqual(s.packs[0].cards, ['a', 'e']);
  assert.deepEqual(s.packs.map((p) => p.preset), [true, false], 'a kimaradt csomag jelölője sem számít');
  assert.equal(s.problems.length, 6);
  assert.deepEqual(s.problems, parseSheetCsv(oldSheet([
    ['A', 'TRUE', 'a', 'mi-{k}i', '#x', 'm'.repeat(21), 'a ' + 'm'.repeat(39), 'e'],
    ['a', 'TRUE', 'ugyanaz a név, kisbetűvel'],
    ['', null, 'név nélküli oszlop'],
    ['B', null, 'ma'],
  ])).problems, 'a mai app üzenetei');
});

test('readOldSheet: a megtartott kártyák jelölés nélkül = a mai parseSheetCsv tételei', () => {
  const csv = oldSheet([['A', 'TRUE', '{m}a-ma', 'ma', '{l}a-li {m}a-mi.', `${FAMILY} jön`], ['B', null, 'x', '{', 'y']]);
  const s = readOldSheet(csv);
  const old = parseSheetCsv(csv);
  for (const l of old.lists) {
    const p = s.packs.find((x) => x.name === l.name);
    assert.deepEqual(p.cards.map((c) => c.replace(/[{}]/g, '')), l.items);
  }
});

// ---------------------------------------------------------------- azonosítók

test('slugId: a névből, ékezet nélkül, kisbetűvel, kötőjellel', () => {
  assert.equal(slugId('Magánhangzók'), 'maganhangzok');
  assert.equal(slugId('12. lecke: ő, ű, sz'), '12-lecke-o-u-sz');
  assert.equal(slugId('  Árvíztűrő Tükörfúrógép  '), 'arvizturo-tukorfurogep');
  assert.equal(slugId(`Család ${FAMILY}`), 'csalad');
  assert.equal(slugId('🙂🙂'), 'csomag', 'ha semmi nem marad');
  assert.match(slugId('Bármi, akármi!'), /^[a-z0-9-]+$/);
});

test('assignIds: ütközésnél sorszám, a kimenet sorrendjében', () => {
  assert.deepEqual(assignIds(['Szótagok', 'szótagok', 'Szotagok!', 'Szótagok 2', '🙂', '❤️']),
    ['szotagok', 'szotagok-2', 'szotagok-3', 'szotagok-2-2', 'csomag', 'csomag-2']);
});

// ---------------------------------------------------------------- eltérés-jelentés (7./2.)

const DEV = () => readOldSheet(oldSheet([['A', 'TRUE', 'a', 'e'], ['Csak dev', null, 'x'], ['B', null, 'ma', 'mi']]));

test('diffSheets: azonos közös csomagok: nincs eltérés', () => {
  const prod = readOldSheet(oldSheet([['B', null, 'ma', 'mi'], ['A', 'TRUE', 'a', 'e'], ['Csak prod', null, 'y']]));
  assert.deepEqual(diffSheets(DEV(), prod).discrepancies, []);
});

test('diffSheets: név szerint (nameKey) párosít, a kis- és nagybetű nem számít', () => {
  const prod = readOldSheet(oldSheet([['a', 'TRUE', 'a', 'x']]));
  const d = diffSheets(DEV(), prod).discrepancies;
  assert.equal(d.length, 1);
  assert.equal(d[0].name, 'A');
});

test('diffSheets: eltérő kártyák: csak devben, csak prodban (ismétlésekkel)', () => {
  const prod = readOldSheet(oldSheet([['A', 'TRUE', 'a', 'a', 'o'], ['B', null, 'ma', 'mi']]));
  const [d, ...rest] = diffSheets(DEV(), prod).discrepancies;
  assert.deepEqual(rest, []);
  assert.equal(d.name, 'A');
  assert.deepEqual(d.onlyDev, ['e']);
  assert.deepEqual(d.onlyProd, ['a', 'o'], 'a második „a” is eltérés');
  assert.equal(d.orderOnly, false);
});

test('diffSheets: csak a sorrend tér el: az is eltérés (döntés 2026-12-08)', () => {
  const prod = readOldSheet(oldSheet([['A', 'TRUE', 'e', 'a'], ['B', null, 'ma', 'mi']]));
  const [d] = diffSheets(DEV(), prod).discrepancies;
  assert.deepEqual([d.onlyDev, d.onlyProd, d.orderOnly], [[], [], true]);
});

test('diffSheets: a jelölés különbsége is eltérés ({m}a vs ma)', () => {
  const prod = readOldSheet(oldSheet([['A', 'TRUE', 'a', 'e'], ['B', null, '{m}a', 'mi']]));
  const [d] = diffSheets(DEV(), prod).discrepancies;
  assert.deepEqual([d.name, d.onlyDev, d.onlyProd], ['B', ['ma'], ['{m}a']]);
});

test('diffSheets: az eltérő default jelölő nem eltérés, hanem a prod nyer (döntés 2026-12-08)', () => {
  const prod = readOldSheet(oldSheet([['A', null, 'a', 'e'], ['B', 'TRUE', 'ma', 'mi']]));
  const r = diffSheets(DEV(), prod);
  assert.deepEqual(r.discrepancies, []);
  assert.deepEqual(r.defaultOverrides, [{ name: 'A', dev: true, prod: false }, { name: 'B', dev: false, prod: true }]);
});

// ---------------------------------------------------------------- a két fül előállítása (7./1.)

const PROD = () => readOldSheet(oldSheet([['Csak prod', 'TRUE', 'y', 'y'], ['B', 'TRUE', 'ma', 'mi'], ['A', null, 'a', 'e']]));

test('migrate: kártyák fül: dev oszlopsorrend, a csak prodban létező csomagok a végén', () => {
  const m = migrate(DEV(), PROD());
  assert.deepEqual(m.cardsRows, [
    ['a', 'csak-dev', 'b', 'csak-prod'],
    ['a', 'x', 'ma', 'y'],
    ['e', '', 'mi', 'y'],
  ]);
});

test('migrate: packs fül: id, name, stage, default (a közös csomagnál a prod jelölője)', () => {
  const m = migrate(DEV(), PROD());
  assert.deepEqual(m.packsRows, [
    ['id', 'name', 'stage', 'default', 'newLetters', 'description'],
    ['a', 'A', 'prod', '', '', ''],              // devben TRUE, prodban nem: a prod nyer
    ['csak-dev', 'Csak dev', 'dev', '', '', ''],
    ['b', 'B', 'prod', 'TRUE', '', ''],          // devben nem, prodban TRUE
    ['csak-prod', 'Csak prod', 'prod', 'TRUE', '', ''],
  ]);
});

test('migrate: a csak devben létező csomag a dev jelölőjét kapja', () => {
  const dev = readOldSheet(oldSheet([['D', 'TRUE', 'a']]));
  const prod = readOldSheet(oldSheet([['P', 'TRUE', 'e']]));
  assert.deepEqual(migrate(dev, prod).packsRows.slice(1).map((r) => r.slice(0, 4)), [['d', 'D', 'dev', 'TRUE'], ['p', 'P', 'prod', 'TRUE']]);
});

test('migrate: a közös csomag neve a devből jön (kis-/nagybetű eltérésnél)', () => {
  const dev = readOldSheet(oldSheet([['Szótagok', 'TRUE', 'ma']]));
  const prod = readOldSheet(oldSheet([['szótagok', 'TRUE', 'ma']]));
  assert.deepEqual(migrate(dev, prod).packsRows[1].slice(0, 3), ['szotagok', 'Szótagok', 'prod']);
});

test('migrate: a kimenet hibátlanul importálható (PR1 generátor)', () => {
  const m = migrate(DEV(), PROD());
  const r = buildSnapshots({ cardsCsv: toCsv(m.cardsRows), packsCsv: toCsv(m.packsRows), generatedAt: 'x' });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.dev.packs.map((p) => p.id), ['a', 'csak-dev', 'b', 'csak-prod']);
  assert.deepEqual(r.prod.packs.map((p) => p.id), ['a', 'b', 'csak-prod']);
});

// ---------------------------------------------------------------- paritás-ellenőrzés (7./3.)

const OLD = {
  dev: oldSheet([['A', 'TRUE', 'a', '{m}a-ma', 'a'], ['Csak dev', null, 'x'], ['B', null, 'ma', 'mi'], ['Hibás', null, 'mi-{k}i', 'o']]),
  prod: oldSheet([['Csak prod', 'TRUE', 'y', `${FAMILY}`], ['B', 'TRUE', 'ma', 'mi'], ['A', null, 'a', '{m}a-ma', 'a'], ['Hibás', null, 'mi-{k}i', 'o']]),
};
const migrated = () => {
  const m = migrate(readOldSheet(OLD.dev), readOldSheet(OLD.prod));
  return { cardsCsv: toCsv(m.cardsRows), packsCsv: toCsv(m.packsRows) };
};

test('parity: a migrált adat egyezik a régivel; a várt különbségek megjegyzésként', () => {
  const r = parity({ devCsv: OLD.dev, prodCsv: OLD.prod }, migrated());
  assert.deepEqual(r.errors, []);
  const notes = r.notes.join('\n');
  assert.match(notes, /Csak prod/, 'a csak prodban létező csomag a dev snapshotban is ott van');
  assert.match(notes, /A\b.*default|default.*\bA\b/s, 'a devben jelölt, prodban nem jelölt A');
  assert.match(notes, /B\b.*default|default.*\bB\b/s);
});

test('parity: egy elveszett kártya hibát ad', () => {
  const m = migrated();
  const rows = parseCsv(m.cardsCsv);
  rows[2][0] = rows[3][0]; rows[3][0] = '';                // az A második kártyája kiesik
  const r = parity({ devCsv: OLD.dev, prodCsv: OLD.prod }, { ...m, cardsCsv: toCsv(rows) });
  assert.ok(r.errors.some((e) => /\bA\b/.test(e) && /dev/.test(e)), r.errors.join('\n'));
  assert.ok(r.errors.some((e) => /\bA\b/.test(e) && /prod/.test(e)), r.errors.join('\n'));
});

test('parity: elveszett jelölés hibát ad', () => {
  const m = migrated();
  const r = parity({ devCsv: OLD.dev, prodCsv: OLD.prod }, { ...m, cardsCsv: m.cardsCsv.replace('{m}a-ma', 'ma-ma') });
  assert.ok(r.errors.length > 0);
});

test('parity: eltérő default hibát ad', () => {
  const m = migrated();
  const rows = parseCsv(m.packsCsv);
  rows.find((r) => r[0] === 'csak-prod')[3] = '';
  rows.find((r) => r[0] === 'csak-dev')[3] = 'TRUE';
  const r = parity({ devCsv: OLD.dev, prodCsv: OLD.prod }, { ...m, packsCsv: toCsv(rows) });
  assert.ok(r.errors.some((e) => /default/i.test(e) && /Csak prod/.test(e)), r.errors.join('\n'));
  assert.ok(r.errors.some((e) => /default/i.test(e) && /Csak dev/.test(e)), r.errors.join('\n'));
});

test('parity: hiányzó, fölös és átnevezett csomag hibát ad', () => {
  const m = migrated();
  const rows = parseCsv(m.packsCsv);
  rows.find((r) => r[0] === 'csak-dev')[1] = 'Más név';
  const r = parity({ devCsv: OLD.dev, prodCsv: OLD.prod }, { ...m, packsCsv: toCsv(rows) });
  assert.ok(r.errors.some((e) => /Csak dev/.test(e)), r.errors.join('\n'));
  assert.ok(r.errors.some((e) => /Más név/.test(e)), r.errors.join('\n'));
});

test('parity: ha az új adat nem importálható, az import hibái a paritás hibái', () => {
  const m = migrated();
  const r = parity({ devCsv: OLD.dev, prodCsv: OLD.prod }, { ...m, packsCsv: m.packsCsv.replace(',prod,', ',éles,') });
  assert.ok(r.errors.some((e) => /INVALID_STAGE/.test(e)), r.errors.join('\n'));
});

test('parity: a csomagok sorrendjét nem veti össze', () => {
  const m = migrated();
  const rows = parseCsv(m.cardsCsv);
  const swapped = rows.map((r) => [r[2], r[1], r[0], ...r.slice(3)]);
  assert.deepEqual(parity({ devCsv: OLD.dev, prodCsv: OLD.prod }, { ...m, cardsCsv: toCsv(swapped) }).errors, []);
});

// ---------------------------------------------------------------- CSV írás

test('toCsv: idézőjel csak ha kell; visszaolvasva ugyanaz', () => {
  const rows = [['a', '{k}a-ti, hív a pa-pa.', 'idéz"őjel', ''], [' szóköz ', FAMILY, 'TRUE', 'x']];
  const out = toCsv(rows);
  assert.equal(out.split('\r\n')[0], 'a,"{k}a-ti, hív a pa-pa.","idéz""őjel",');
  assert.ok(out.endsWith('\r\n'));
  assert.deepEqual(parseCsv(out), rows);
});

// ---------------------------------------------------------------- parancssor

const run = (args, env = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, DEV_SHEET_CSV_URL: '', PROD_SHEET_CSV_URL: '', ...env } });
const files = (dev, prod) => {
  const dir = mkdtempSync(join(tmpdir(), 'migr-'));
  writeFileSync(join(dir, 'dev.csv'), dev);
  writeFileSync(join(dir, 'prod.csv'), prod);
  return dir;
};

test('parancssor: sikeres futás: két CSV fájl a kimeneti mappában, 0-s kilépési kód', () => {
  const dir = files(OLD.dev, OLD.prod);
  const out = join(dir, 'ki');
  const r = run(['--dev', join(dir, 'dev.csv'), '--prod', join(dir, 'prod.csv'), '--out', out]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const m = migrated();
  assert.equal(readFileSync(join(out, 'kartyak.csv'), 'utf8'), m.cardsCsv);
  assert.equal(readFileSync(join(out, 'packs.csv'), 'utf8'), m.packsCsv);
  assert.match(r.stdout, /mi-\{k\}i/, 'a kihagyott kártya figyelmeztetésként');
});

test('parancssor: eltérésnél nincs kimenet, 1-es kilépési kód, a jelentés a kimeneten', () => {
  const dir = files(OLD.dev, OLD.prod.replace('{m}a-ma', 'ma-ma'));
  const out = join(dir, 'ki');
  const r = run(['--dev', join(dir, 'dev.csv'), '--prod', join(dir, 'prod.csv'), '--out', out]);
  assert.equal(r.status, 1);
  assert.ok(!existsSync(join(out, 'kartyak.csv')));
  assert.ok(!existsSync(join(out, 'packs.csv')));
  assert.match(r.stdout + r.stderr, /\{m\}a-ma/);
});

test('parancssor: forrás nélkül hibával áll meg', () => {
  const r = run(['--out', join(tmpdir(), 'x')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /DEV_SHEET_CSV_URL|PROD_SHEET_CSV_URL|--prod/);
});
