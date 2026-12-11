// A kalibrált görbe gyorsítótára (.github/scripts/calib-cache.mjs; docs/keresd-meg-heurisztika.md,
// Kalibrálás deploy-kor): a kulcs pontosan a kalibrálás bemeneteitől függ, a görbe oda-vissza átvihető, és a
// gyorsítótárból vett görbével a fa ugyanaz, mint újrakalibrálva. Ideiglenes fa-másolaton, hálózat nélkül.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  cacheKey, moduleClosure, scriptModules, staticImports, diffMarkdown,
} from '../.github/scripts/calib-cache.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const CAL = join(ROOT, '.github/scripts/calibrate.mjs');
const CLI = join(ROOT, '.github/scripts/calib-cache.mjs');
const LISTS = join(ROOT, 'test/fixtures/lists-json/app.json');

/** Egy kiadott fa másolata a fixture lists.json-nal. */
function tree() {
  const d = mkdtempSync(join(tmpdir(), 'olvasoka-calib-'));
  for (const p of ['js', 'parok.json']) cpSync(join(ROOT, p), join(d, p), { recursive: true });
  cpSync(LISTS, join(d, 'lists.json'));
  return d;
}
const run = (args) => execFileSync(process.execPath, args, { encoding: 'utf8' });

test('kulcs: a szkript mod() hívásai és a statikus importok alapján; a config.js kimarad', () => {
  const mods = scriptModules(readFileSync(CAL, 'utf8'));
  assert.ok(mods.includes('js/core/grid.js') && mods.includes('js/core/config.js'));
  assert.deepEqual(staticImports("import { a } from './x.js';\nexport { b } from \"../y.js\";\nimport './z.js';\n/** @type {import('./t.js').T} */"),
    ['./x.js', '../y.js', './z.js']);
  const closure = moduleClosure(ROOT, mods);
  assert.ok(closure.includes('js/core/grid.js') && closure.includes('js/core/items.js'), 'közvetett import is');
  assert.ok(!closure.includes('js/core/config.js'), 'a környezetenként írt config.js nincs benne');
  assert.ok(!closure.includes('js/core/tour.js'), 'a kalibrálástól független modul nincs benne');
});

test('kulcs: pontosan a bemenetek változására változik', () => {
  const d = tree();
  try {
    const k0 = cacheKey(d, CAL);
    assert.match(k0, /^[0-9a-f]{64}$/);
    assert.equal(cacheKey(d, CAL), k0, 'determinisztikus');
    // nem bemenet: config.js, version.js, független modul → ugyanaz a kulcs
    appendFileSync(join(d, 'js/core/config.js'), '\n// dev környezet\n');
    appendFileSync(join(d, 'js/version.js'), '\n// 1.2.3+4\n');
    appendFileSync(join(d, 'js/core/tour.js'), '\n// ui\n');
    assert.equal(cacheKey(d, CAL), k0);
    // bemenet: közvetett modul, lists.json, parok.json, szkript → új kulcs
    const seen = new Set([k0]);
    const bump = (f) => { appendFileSync(join(d, f), '\n'); const k = cacheKey(d, CAL); assert.ok(!seen.has(k), f); seen.add(k); };
    bump('js/core/items.js');
    bump('js/core/grid.js');
    bump('lists.json');
    bump('parok.json');
    const s2 = join(d, 'calibrate-copy.mjs');
    writeFileSync(s2, `${readFileSync(CAL, 'utf8')}\n// más szkript\n`);
    assert.ok(!seen.has(cacheKey(d, s2)), 'a kalibráló szkript is bemenet');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('kulcs: lists.json nélküli (régi, táblázatból töltő) fa nem gyorsítótárazható', () => {
  const d = tree();
  try {
    rmSync(join(d, 'lists.json'));
    assert.equal(cacheKey(d, CAL), null);
    assert.equal(run([CLI, 'key', d, CAL]).trim(), '');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('store → apply: a gyorsítótárból vett görbével a parok.json ugyanaz, mint újrakalibrálva', () => {
  const a = tree(), b = tree();
  try {
    assert.equal(cacheKey(a, CAL), cacheKey(b, CAL), 'azonos bemenet, azonos kulcs');
    run([CAL, a, 'dev']);
    const file = join(a, '.calib/curve.json');
    run([CLI, 'store', a, file]);
    const out = run([CLI, 'apply', b, file]);
    assert.match(out, /gyorsítótárból/);
    assert.deepEqual(JSON.parse(readFileSync(join(b, 'parok.json'), 'utf8')), JSON.parse(readFileSync(join(a, 'parok.json'), 'utf8')));
  } finally { rmSync(a, { recursive: true, force: true }); rmSync(b, { recursive: true, force: true }); }
});

test('apply: hibás görbe vagy ismeretlen séma → kilépési kód 1, a parok.json nem változik', () => {
  const d = tree();
  try {
    const before = readFileSync(join(d, 'parok.json'), 'utf8');
    const file = join(d, 'bad.json');
    for (const data of [
      { schema: 'olvasoka-calib-v1', curve: { 4: [0, 0.9, 0.5, 0.7, 1], 6: [0, 0.2, 0.4, 0.6, 1], 8: [0, 0.2, 0.4, 0.6, 1] } },
      { schema: 'olvasoka-calib-v1', curve: { 4: [0, 0.2, 0.4, 0.6, 1] } },
      { schema: 'valami-más', curve: { 4: [0, 0.2, 0.4, 0.6, 1], 6: [0, 0.2, 0.4, 0.6, 1], 8: [0, 0.2, 0.4, 0.6, 1] } },
    ]) {
      writeFileSync(file, JSON.stringify(data));
      const r = spawnSync(process.execPath, [CLI, 'apply', d, file], { encoding: 'utf8' });
      assert.equal(r.status, 1, JSON.stringify(data));
      assert.equal(readFileSync(join(d, 'parok.json'), 'utf8'), before);
    }
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('diff: kártyaszámonként előtte, utána és a legnagyobb eltérés', () => {
  const c = (x) => ({ 4: [0, x, 0.7, 0.8, 1], 6: [0, 0.5, 0.7, 0.8, 1], 8: [0, 0.5, 0.7, 0.8, 1] });
  const md = diffMarkdown(c(0.5), c(0.55));
  assert.match(md, /\| 4 \| 0 · 0\.5 · 0\.7 · 0\.8 · 1 \| 0 · 0\.55 · 0\.7 · 0\.8 · 1 \| 0\.050 \|/);
  assert.match(md, /\| 6 \| .* \| 0\.000 \|/);
  assert.match(diffMarkdown(null, c(0.5)), /\| 4 \| – \| 0 · 0\.5/);
});
