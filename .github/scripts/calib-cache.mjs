// Keresd meg!: a kalibrált görbe gyorsítótára (docs/keresd-meg-heurisztika.md, Kalibrálás deploy-kor).
//
// A görbe csak a bemeneteitől függ: a kalibráló szkript, a fa parok.json-ja, a beillesztett lists.json és a
// kalibrálás által betöltött js/core modulok (a szkript `mod('…')` hívásai és azok statikus importjai).
// Ezekből egy kulcs (sha256) készül; ugyanaz a kulcs ugyanazt a görbét adja, akármelyik környezetben és
// akármelyik futásban számolták. A workflow-k az actions/cache-ben tárolják a görbét ezzel a kulccsal.
//
//   node calib-cache.mjs key   <fa> <kalibráló szkript>   kiírja a kulcsot; üres, ha a fa nem gyorsítótárazható
//                                                         (nincs parok.json vagy lists.json: régi fa, élő táblázat)
//   node calib-cache.mjs store <fa> <fájl>                a fa kalibrált parok.json-jából a görbét a fájlba írja
//   node calib-cache.mjs apply <fa> <fájl>                a fájl görbéjét a fa parok.json-jába írja, a fa saját
//                                                         validateConfig-jával ellenőrizve; hibánál kilépési kód 1
//                                                         (a workflow ilyenkor újrakalibrál)
//   node calib-cache.mjs diff  <régi fájl|-> <új fájl>    Markdown-táblázat a két görbe különbségéről
//
// A js/core/config.js kimarad a kulcsból: környezetenként mást ír bele a deploy (táblázatcímek, statisztika),
// a kalibrálás pedig csak a régi, táblázatból töltő úton használja, amely nem gyorsítótárazható.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SCHEMA = 'olvasoka-calib-v1';
const CARD_COUNTS = ['4', '6', '8'];
const EXCLUDED = new Set(['js/core/config.js']);

/** A kalibráló szkript által betöltött modulok (a fa gyökeréhez képest): `mod('js/…')`. */
export function scriptModules(scriptText) {
  return [...scriptText.matchAll(/\bmod\(\s*['"]([^'"]+\.js)['"]\s*\)/g)].map((m) => m[1]);
}

/** Egy modul relatív statikus importjai (import … from, export … from, import '…'). */
export function staticImports(code) {
  const out = [];
  const re = /(?:^|[\s;])(?:import|export)\s*(?:[^'";]*?\sfrom\s*)?['"](\.{1,2}\/[^'"]+)['"]/g;
  for (const m of code.matchAll(re)) out.push(m[1]);
  return out;
}

/** A gyökér-modulokból elérhető modulok (a fa gyökeréhez képest, rendezve), a kizártak nélkül. */
export function moduleClosure(tree, roots) {
  const seen = new Set(), todo = roots.filter((r) => !EXCLUDED.has(r));
  while (todo.length) {
    const rel = todo.pop();
    if (seen.has(rel)) continue;
    const file = join(tree, rel);
    if (!existsSync(file)) throw new Error(`hiányzó modul a kalibrálás bemenetében: ${rel}`);
    seen.add(rel);
    for (const imp of staticImports(readFileSync(file, 'utf8'))) {
      const next = relative(resolve(tree), resolve(tree, dirname(rel), imp)).split('\\').join('/');
      if (!EXCLUDED.has(next)) todo.push(next);
    }
  }
  return [...seen].sort();
}

/** A gyorsítótár kulcsa; null, ha a fa nem gyorsítótárazható. */
export function cacheKey(tree, script) {
  if (!existsSync(join(tree, 'parok.json')) || !existsSync(join(tree, 'lists.json'))) return null;
  const scriptText = readFileSync(script, 'utf8');
  const h = createHash('sha256');
  const part = (name, data) => { h.update(`${name}\0${data.length}\0`); h.update(data); };
  part('schema', SCHEMA);
  part('node', process.versions.node.split('.')[0]);
  part('script', scriptText);
  part('parok.json', readFileSync(join(tree, 'parok.json')));
  part('lists.json', readFileSync(join(tree, 'lists.json')));
  for (const rel of moduleClosure(tree, scriptModules(scriptText))) part(rel, readFileSync(join(tree, rel)));
  return h.digest('hex');
}

/** Hiba, ha a görbe nem kártyaszámonkénti (4, 6, 8) objektum. */
function checkCurve(curve) {
  if (!curve || typeof curve !== 'object' || Array.isArray(curve)) throw new Error('a görbe nem kártyaszámonkénti objektum');
  for (const n of CARD_COUNTS) if (!Array.isArray(curve[n])) throw new Error(`a görbéből hiányzik: N = ${n}`);
}

export function store(tree, file) {
  const cfg = JSON.parse(readFileSync(join(tree, 'parok.json'), 'utf8'));
  const curve = cfg.racs?.csuszka_gorbe;
  checkCurve(curve);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ schema: SCHEMA, curve }, null, 2)}\n`);
  return curve;
}

export async function apply(tree, file) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (data.schema !== SCHEMA) throw new Error(`ismeretlen séma: ${data.schema}`);
  checkCurve(data.curve);
  const { validateConfig } = await import(pathToFileURL(join(tree, 'js/core/grid.js')).href);
  const path = join(tree, 'parok.json');
  const cfg = JSON.parse(readFileSync(path, 'utf8'));
  cfg.racs.csuszka_gorbe = data.curve;
  const problems = validateConfig(cfg);
  if (problems.length) throw new Error(`a gyorsítótárból vett görbével a parok.json hibás:\n- ${problems.join('\n- ')}`);
  writeFileSync(path, `${JSON.stringify(cfg, null, 2)}\n`);
  return data.curve;
}

/** Markdown-táblázat: kártyaszámonként a régi és az új töréspontok, és a legnagyobb eltérés. */
export function diffMarkdown(before, after) {
  const fmt = (c) => (c ? c.join(' · ') : '–');
  const rows = CARD_COUNTS.map((n) => {
    const a = before?.[n], b = after[n];
    const maxDiff = a && a.length === b.length ? Math.max(...b.map((v, i) => Math.abs(v - a[i]))) : null;
    return `| ${n} | ${fmt(a)} | ${fmt(b)} | ${maxDiff === null ? '–' : maxDiff.toFixed(3)} |`;
  });
  return ['| N | előtte | utána | legnagyobb eltérés |', '|---|---|---|---|', ...rows].join('\n');
}

async function main() {
  const [cmd, a, b] = process.argv.slice(2);
  try {
    if (cmd === 'key' && a && b) {
      console.log(cacheKey(a, b) ?? '');
    } else if (cmd === 'store' && a && b) {
      store(a, b);
      console.log(`${a}: a görbe a gyorsítótárba kerül.`);
    } else if (cmd === 'apply' && a && b) {
      const curve = await apply(a, b);
      for (const n of CARD_COUNTS) console.log(`${a}: N = ${n}: ${curve[n].join(' · ')}`);
      console.log(`${a}: a görbe a gyorsítótárból jött (nincs újrakalibrálás).`);
    } else if (cmd === 'diff' && a && b) {
      const read = (f) => (f === '-' || !existsSync(f) ? null : JSON.parse(readFileSync(f, 'utf8')).curve);
      console.log(diffMarkdown(read(a), read(b)));
    } else {
      console.error('Használat: node calib-cache.mjs key <fa> <szkript> | store <fa> <fájl> | apply <fa> <fájl> | diff <régi|-> <új>');
      process.exit(2);
    }
  } catch (e) {
    console.error(`::warning::kalibrálás-gyorsítótár (${cmd}): ${e.message}`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
