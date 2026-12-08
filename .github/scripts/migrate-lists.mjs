// Egyszeri migráció a régi dev és prod táblázatból (docs/lists-json-specifikacio.md, 7.). A táblázatba
// nem ír: a két fül tartalmát CSV-ként adja, Miklós illeszti be (Fájl → Importálás → a fül cseréje).
//
// Használat:
//   node .github/scripts/migrate-lists.mjs [--dev <cím|fájl>] [--prod <cím|fájl>] [--out <mappa>]
// Forrás nélkül a DEV_SHEET_CSV_URL és PROD_SHEET_CSV_URL környezeti változó (a repository variable-ök
// értéke); ha nincs dev cím, a dev a prod címét kapja (mint a deployban).
// Kimenet: <mappa>/kartyak.csv és <mappa>/packs.csv (alapból ./lists-migration).
//
// Kilépési kód: 0 rendben; 1 eltérés a két táblázat közös csomagjainál vagy sikertelen paritás-ellenőrzés
// (ilyenkor nincs kimenet); 2 hiányzó vagy nem olvasható forrás.
// A PR6 (takarítás) ezt a fájlt is törli.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readOldSheet, diffSheets, migrate, parity, toCsv } from './lists-migration.mjs';

const { values: a } = parseArgs({ options: { dev: { type: 'string' }, prod: { type: 'string' }, out: { type: 'string' } } });
const env = (k) => (process.env[k] || '').trim();
const prodSrc = a.prod || env('PROD_SHEET_CSV_URL');
const devSrc = a.dev || env('DEV_SHEET_CSV_URL') || prodSrc;
const out = resolve(a.out || 'lists-migration');

if (!prodSrc) {
  console.error('Hiányzik a prod forrás: --prod <cím|fájl> vagy PROD_SHEET_CSV_URL.');
  process.exit(2);
}

async function load(label, src) {
  try {
    if (!/^https?:\/\//.test(src)) return readFileSync(src, 'utf8');
    const res = await fetch(src);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (/html/i.test(res.headers.get('content-type') || '') || /^\s*</.test(text)) throw new Error('nem CSV jött (közzé van téve CSV-ként?)');
    return text;
  } catch (e) {
    console.error(`A ${label} táblázat nem olvasható (${src}): ${e.message}`);
    process.exit(2);
  }
}

const devCsv = await load('dev', devSrc);
const prodCsv = await load('prod', prodSrc);
const dev = readOldSheet(devCsv), prod = readOldSheet(prodCsv);
const line = (s = '') => console.log(s);

line(`Dev: ${dev.packs.length} csomag (${devSrc})`);
line(`Prod: ${prod.packs.length} csomag (${prodSrc})`);

for (const [label, s] of [['dev', dev], ['prod', prod]]) {
  if (!s.problems.length) continue;
  line(`\nFigyelmeztetés, ${label} táblázat: ezek a mai appban sem látszanak, ezért kimaradnak:`);
  for (const p of s.problems) line(`  - ${p}`);
}

// 2. Eltérés-jelentés
const diff = diffSheets(dev, prod);
if (diff.discrepancies.length) {
  line('\nELTÉRÉS: ezek a csomagok mindkét táblázatban szerepelnek, de a kártyáik eltérnek.');
  line('Oldd fel a régi táblázatokban, és futtasd újra. Kimenet nem készült.');
  for (const d of diff.discrepancies) {
    line(`\n  „${d.name}”`);
    if (d.orderOnly) line('    ugyanazok a kártyák, más sorrendben');
    if (d.onlyDev.length) line(`    csak devben: ${d.onlyDev.join(' | ')}`);
    if (d.onlyProd.length) line(`    csak prodban: ${d.onlyProd.join(' | ')}`);
  }
  process.exit(1);
}

// 1. A két fül
const m = migrate(dev, prod);
const cardsCsv = toCsv(m.cardsRows), packsCsv = toCsv(m.packsRows);

// 3. Paritás-ellenőrzés
const p = parity({ devCsv, prodCsv }, { cardsCsv, packsCsv });
if (p.errors.length) {
  line('\nPARITÁS: az új adat eltér attól, amit a mai app mutat. Kimenet nem készült.');
  for (const e of p.errors) line(`  - ${e}`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'kartyak.csv'), cardsCsv);
writeFileSync(join(out, 'packs.csv'), packsCsv);

const rows = m.packsRows.slice(1);
const count = (st) => rows.filter((r) => r[2] === st).length;
line(`\nKész: ${rows.length} csomag (prod: ${count('prod')}, dev: ${count('dev')}), alapból kijelölt: ${rows.filter((r) => r[3] === 'TRUE').map((r) => r[1]).join(', ') || '–'}.`);
if (p.notes.length) {
  line('\nVárt különbségek (a modellből következnek):');
  for (const n of p.notes) line(`  - ${n}`);
}
line(`\nKimenet:\n  ${join(out, 'kartyak.csv')}  → kártyák fül\n  ${join(out, 'packs.csv')}  → packs fül`);
