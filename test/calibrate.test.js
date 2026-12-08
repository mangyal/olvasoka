// A deploy-kalibráló szkript (.github/scripts/calibrate.mjs): görbe kártyaszámonként, tartalék lists.txt,
// hibás konfigurációnál megáll. Ideiglenes fa-másolaton fut, hálózat nélkül (a táblázat címe elérhetetlen).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateConfig } from '../js/core/grid.js';

const ROOT = new URL('..', import.meta.url).pathname;
const SCRIPT = join(ROOT, '.github/scripts/calibrate.mjs');
const env = { ...process.env, CALIBRATE_SHEET_URL: 'http://127.0.0.1:9/nincs.csv' };

function tree() {
  const d = mkdtempSync(join(tmpdir(), 'olvasoka-cal-'));
  for (const p of ['js', 'parok.json', 'lists.txt']) cpSync(join(ROOT, p), join(d, p), { recursive: true });
  return d;
}

test('kalibrálás: kártyaszámonkénti görbe a lists.txt tartalékból; érvényes marad', () => {
  const d = tree();
  try {
    const out = execFileSync(process.execPath, [SCRIPT, d, 'dev'], { env, encoding: 'utf8' });
    assert.match(out, /tartalék: lists\.txt/);
    const cfg = JSON.parse(readFileSync(join(d, 'parok.json'), 'utf8'));
    assert.deepEqual(Object.keys(cfg.racs.csuszka_gorbe), ['4', '6', '8']);
    assert.deepEqual(validateConfig(cfg), []);
    assert.equal(cfg.racs.kezdet_suly, 0.5, 'a kezdet súlya megmarad a kiadott példányban');
    // a repó parok.json-ja nem változik
    assert.ok(Array.isArray(JSON.parse(readFileSync(join(ROOT, 'parok.json'), 'utf8')).racs.csuszka_gorbe));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('kalibrálás: hibás parok.json → kilépési kód 1 (a deploy megáll)', () => {
  const d = tree();
  try {
    const cfg = JSON.parse(readFileSync(join(d, 'parok.json'), 'utf8'));
    cfg.racs.csuszka_gorbe = [0, 0.9, 0.5, 0.7, 1];
    writeFileSync(join(d, 'parok.json'), JSON.stringify(cfg));
    const r = spawnSync(process.execPath, [SCRIPT, d, 'prod'], { env, encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /parok\.json hibás/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('kalibrálás: hibás kezdet_suly → kilépési kód 1 (a deploy megáll)', () => {
  for (const bad of [-0.1, 1.5, '0.5']) {
    const d = tree();
    try {
      const cfg = JSON.parse(readFileSync(join(d, 'parok.json'), 'utf8'));
      cfg.racs.kezdet_suly = bad;
      writeFileSync(join(d, 'parok.json'), JSON.stringify(cfg));
      const r = spawnSync(process.execPath, [SCRIPT, d, 'dev'], { env, encoding: 'utf8' });
      assert.equal(r.status, 1, JSON.stringify(bad));
      assert.match(r.stderr, /kezdet_suly/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  }
});

test('kalibrálás: parok.json nélkül (Keresd meg! előtti fa) nem csinál semmit', () => {
  const d = tree();
  try {
    rmSync(join(d, 'parok.json'));
    const r = spawnSync(process.execPath, [SCRIPT, d, 'prod'], { env, encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.match(r.stdout, /kimarad/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

// ---- lists.json (docs/lists-json-specifikacio.md 5.5/4.): a JSON-betöltős fa a beillesztett snapshotból
// kalibrál, nem a táblázatból és nem a lists.txt-ből.

/** A repó lists.txt-jének csomagjai snapshotként, ugyanabban a sorrendben (így a görbe összevethető). */
async function snapshotFromListsTxt(d, env) {
  const { parseListsText } = await import(pathToFileURL(join(d, 'js/core/lists.js')).href);
  const { lists } = parseListsText(readFileSync(join(d, 'lists.txt'), 'utf8'));
  return {
    schemaVersion: 1, environment: env, generatedAt: '2026-12-08T09:00:00Z',
    sourceGeneratedAt: env === 'prod' ? '2026-12-08T08:00:00Z' : null,
    packs: lists.map((l, i) => ({
      id: `p${i}`, name: l.name, stage: 'prod', default: i === 0, newLetters: [], description: null, cards: [...l.items],
    })),
  };
}

test('kalibrálás: van lists.json → abból számol (nem a táblázatból, nem a lists.txt-ből), ugyanazt a görbét adja', async () => {
  const ref = tree();
  const d = tree();
  try {
    execFileSync(process.execPath, [SCRIPT, ref, 'prod'], { env, encoding: 'utf8' });
    const want = JSON.parse(readFileSync(join(ref, 'parok.json'), 'utf8')).racs.csuszka_gorbe;

    writeFileSync(join(d, 'lists.json'), JSON.stringify(await snapshotFromListsTxt(d, 'prod')));
    rmSync(join(d, 'lists.txt'));
    const out = execFileSync(process.execPath, [SCRIPT, d, 'prod'], { env, encoding: 'utf8' });
    assert.match(out, /lists\.json alapján/);
    assert.doesNotMatch(out, /táblázat nem használható/, 'a táblázatot meg sem próbálja');
    const cfg = JSON.parse(readFileSync(join(d, 'parok.json'), 'utf8'));
    assert.deepEqual(validateConfig(cfg), []);
    assert.deepEqual(cfg.racs.csuszka_gorbe, want);
  } finally { for (const x of [ref, d]) rmSync(x, { recursive: true, force: true }); }
});

test('kalibrálás: hibás lists.json (nem JSON vagy ismeretlen schemaVersion) → kilépési kód 1, nincs tartalék', async () => {
  for (const bad of ['{ nem json', async (d) => JSON.stringify({ ...(await snapshotFromListsTxt(d, 'dev')), schemaVersion: 99 })]) {
    const d = tree();
    try {
      writeFileSync(join(d, 'lists.json'), typeof bad === 'string' ? bad : await bad(d));
      const r = spawnSync(process.execPath, [SCRIPT, d, 'dev'], { env, encoding: 'utf8' });
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stderr, /lists\.json/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  }
});
