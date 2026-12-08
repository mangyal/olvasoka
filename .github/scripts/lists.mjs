// A kártyacsomag-workflow-k parancssori belépője (docs/lists-json-specifikacio.md 5. pont). A logika a
// lists-lib.mjs-ben van; ez csak fájlt olvas/ír, letölt, naplóz és kilépési kódot ad.
//
//   node lists.mjs import   --data <dir> [--cards-file f --packs-file f] [--generated-at iso]
//       a táblázatból (LISTS_SHEET_CARDS_CSV_URL, LISTS_SHEET_PACKS_CSV_URL) a <dir>/dev.json
//   node lists.mjs promote  --data <dir> [--generated-at iso]
//       <dir>/dev.json → <dir>/prod.json, az előző prod.json → <dir>/prod.prev.json
//   node lists.mjs rollback --data <dir>
//       <dir>/prod.json ⇄ <dir>/prod.prev.json
//   node lists.mjs check-tree --tree <dir>
//       0, ha a kódfa a lists.json-ból tölt (12. pont: LISTS_JSON), különben 1
//   node lists.mjs insert   --tree <dir> --env <dev|prod> --data <dir>
//       deploy: a <data>/<env>.json → <tree>/lists.json, ha a kódfa JSON-betöltős (5.5)
//
// Kilépési kód: 0 rendben, 1 hiba (semmi nem íródott), 2 hibás hívás. Minden hiba ::error:: sorként a
// naplóban, és a GITHUB_STEP_SUMMARY-ban is (ha be van állítva). A --cards-file / --packs-file a
// tesztekhez és a helyi próbához van; ilyenkor a címek ellenőrzése és a letöltés kimarad.

import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  checkSheetUrls, diffMarkdown, runImport, runPromote, runRollback, treeInfo, checkTreeSnapshot,
} from './lists-lib.mjs';
import { DEFAULT_SOUNDS, validateSounds } from '../../js/core/hangok.js';

const ROOT = new URL('../..', import.meta.url).pathname;
const [cmd, ...rest] = process.argv.slice(2);
/** @type {Record<string, string>} */
const opt = {};
for (let i = 0; i < rest.length; i += 2) {
  if (!rest[i].startsWith('--') || rest[i + 1] === undefined) usage();
  opt[rest[i].slice(2)] = rest[i + 1];
}

function usage() {
  console.error('Használat: node lists.mjs <import|promote|rollback|check-tree|insert> [--data dir] [--tree dir] [--env dev|prod] …');
  process.exit(2);
}

const summary = (md) => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n'); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : null);
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const need = (...keys) => { for (const k of keys) if (!opt[k]) usage(); };

/** Minden hiba a naplóba és az összesítőbe; utána kilépés 1-gyel. */
function failWith(title, errors) {
  for (const e of errors) console.log(`::error::${e.message} [${e.code}]`);
  console.log(`\n${errors.length} hiba. Semmi nem íródott.`);
  summary([`### ${title}: ${errors.length} hiba, semmi nem íródott`, '', ...errors.map((e) => `- \`${e.code}\` ${e.message}`), ''].join('\n'));
  process.exit(1);
}

/** A repó betűkészlete (hangok.json); hibás vagy hiányzó fájlnál a beépített besorolás (4./5.). */
function sounds() {
  const text = read(join(ROOT, 'hangok.json'));
  const cfg = text === null ? null : (() => { try { return JSON.parse(text); } catch { return null; } })();
  if (cfg && !validateSounds(cfg).length) return cfg;
  console.log('::warning::a hangok.json nem használható, a beépített betűkészlet érvényes.');
  return DEFAULT_SOUNDS;
}

async function download(url, name) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new TextDecoder('utf-8').decode(await res.arrayBuffer());
  } catch (e) {
    console.log(`::error::${name}: a letöltés nem sikerült (${e.message}).`);
    summary(`### Import: a ${name} letöltése nem sikerült (${e.message})\n`);
    process.exit(1);
  } finally { clearTimeout(t); }
}

if (cmd === 'import') {
  need('data');
  let cardsCsv, packsCsv;
  if (opt['cards-file'] || opt['packs-file']) {
    need('cards-file', 'packs-file');
    cardsCsv = readFileSync(opt['cards-file'], 'utf8');
    packsCsv = readFileSync(opt['packs-file'], 'utf8');
  } else {
    const { LISTS_SHEET_CARDS_CSV_URL: c, LISTS_SHEET_PACKS_CSV_URL: p } = process.env;
    const bad = checkSheetUrls(c, p);
    if (bad.length) {
      for (const m of bad) console.log(`::error::${m}`);
      summary(['### Import: hibás táblázat-címek (repository variable-ök), letöltés nem történt', '', ...bad.map((m) => `- ${m}`), ''].join('\n'));
      process.exit(1);
    }
    [cardsCsv, packsCsv] = await Promise.all([download(c, 'Kártyák fül'), download(p, 'packs fül')]);
  }
  const file = join(opt.data, 'dev.json');
  const r = runImport({ cardsCsv, packsCsv, generatedAt: opt['generated-at'] || now(), sounds: sounds(), prevDevText: read(file) });
  if (r.errors.length) failWith('Import', r.errors);
  writeFileSync(file, r.devText);
  const md = r.diff ? diffMarkdown(r.diff, { title: 'Dev snapshot: különbség az előző dev.json-hoz képest' })
    : '### Dev snapshot\n\nAz előző dev.json nem olvasható, különbség nem készült.\n';
  console.log(md);
  summary(md);
} else if (cmd === 'promote') {
  need('data');
  const r = runPromote({
    devText: read(join(opt.data, 'dev.json')), prodText: read(join(opt.data, 'prod.json')),
    generatedAt: opt['generated-at'] || now(), sounds: sounds(),
  });
  if (r.errors.length) failWith('Élesítés', r.errors);
  // előbb a prev (a régi prod), utána az új prod: így félbeszakadáskor sem vész el a régi
  if ('prod.prev.json' in r.files) writeFileSync(join(opt.data, 'prod.prev.json'), r.files['prod.prev.json']);
  else console.log('Első élesítés: nincs előző prod.json, a prod.prev.json nem készül.');
  writeFileSync(join(opt.data, 'prod.json'), r.files['prod.json']);
  const md = r.diff ? diffMarkdown(r.diff, { title: 'Prod snapshot: különbség az előző prod.json-hoz képest' })
    : '### Prod snapshot\n\nAz előző prod.json nem olvasható, különbség nem készült.\n';
  console.log(md);
  summary(md);
} else if (cmd === 'rollback') {
  need('data');
  const r = runRollback({ prodText: read(join(opt.data, 'prod.json')), prevText: read(join(opt.data, 'prod.prev.json')) });
  if (r.errors.length) failWith('Visszaállítás', r.errors);
  for (const [f, text] of Object.entries(r.files)) writeFileSync(join(opt.data, f), text);
  const at = (t) => { try { return JSON.parse(t).generatedAt; } catch { return '?'; } };
  const md = `### Visszaállítás\n\nÉles: a ${at(r.files['prod.json'])} snapshot (előtte: ${at(r.files['prod.prev.json'])}). Újrafuttatva visszacserél.\n`;
  console.log(md);
  summary(md);
} else if (cmd === 'check-tree') {
  need('tree');
  const t = await treeInfo(opt.tree);
  if (!t.capable) {
    console.log(`::error::a ${opt.tree} kódfa még nem a lists.json-ból tölt (nincs LISTS_JSON a js/core/snapshot.js-ben, PR4 előtt).`);
    process.exit(1);
  }
  console.log(`${opt.tree}: JSON-betöltős kódfa (séma: ${t.supported.join(', ')}).`);
} else if (cmd === 'insert') {
  need('tree', 'env', 'data');
  if (!['dev', 'prod'].includes(opt.env)) usage();
  const tree = await treeInfo(opt.tree);
  const r = checkTreeSnapshot({ tree, env: /** @type {'dev'|'prod'} */ (opt.env), snapshotText: read(join(opt.data, `${opt.env}.json`)) });
  if (r.action === 'fail') failWith(`Deploy (${opt.env})`, r.errors);
  if (r.action === 'skip') console.log(`${opt.env}: régi (lists.txt-s) kódfa, nem kap snapshotot.`);
  else {
    writeFileSync(join(opt.tree, 'lists.json'), read(join(opt.data, `${opt.env}.json`)));
    console.log(`${opt.env}: ${opt.env}.json → ${join(opt.tree, 'lists.json')}`);
  }
} else usage();
