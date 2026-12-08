// A kártyacsomag-workflow-k logikája (docs/lists-json-specifikacio.md 5. és 12. pont). Tiszta modul:
// fájlt nem olvas, hálózatot nem használ (kivéve treeInfo: a kódfa saját snapshot.js-ét tölti be).
// A parancssori belépő (lists.mjs) és a tesztek (test/lists-workflow.test.js) ezt hívják.
//
// Validálni és generálni csak a PR1 moduljaival szabad (js/core/lists-json.js), hogy az import, az
// élesítés és az app ugyanazokat a szabályokat lássa.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildSnapshots, promoteSnapshot, serializeSnapshot, ERR } from '../../js/core/lists-json.js';
import { DEFAULT_SOUNDS } from '../../js/core/hangok.js';

/** @typedef {import('../../js/core/lists-json.js').ListError} ListError */
/** @typedef {import('../../js/core/snapshot.js').Snapshot} Snapshot */

/** A workflow-szintű hibakódok (12. pont); a tartalmi hibák kódjai a lists-json.js ERR-jében. */
export const WF = Object.freeze({
  NOT_CSV: 'NOT_CSV',                     // a letöltés nem CSV (pl. a Google bejelentkező oldala)
  NO_DEV_SNAPSHOT: 'NO_DEV_SNAPSHOT',     // élesítés: nincs dev.json
  NO_PREV_SNAPSHOT: 'NO_PREV_SNAPSHOT',   // visszaállítás: nincs prod.prev.json
  NO_SNAPSHOT: 'NO_SNAPSHOT',             // deploy / visszaállítás: hiányzik a snapshot
  UNSUPPORTED_SCHEMA: 'UNSUPPORTED_SCHEMA', // deploy: a kódfa nem ismeri a schemaVersion-t
});

/** @returns {ListError} */
const err = (code, message, tab = null) => ({ code, tab, col: null, row: null, message });

/** JSON beolvasása; hibánál null. */
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };

// ---------------------------------------------------------------- 5.6 a táblázat címei

/**
 * A két közzétett CSV cím ellenőrzése letöltés előtt: Google táblázat, https, CSV kimenet, ugyanannak a
 * fájlnak (azonos /d/e/<azonosító>/pub) két különböző füle (gid).
 * @returns {string[]} a hibák emberi nyelven (üres: rendben)
 */
export function checkSheetUrls(cardsUrl, packsUrl) {
  const p = [];
  const one = (name, raw) => {
    if (!raw) { p.push(`${name}: a változó nincs beállítva.`); return null; }
    let u;
    try { u = new URL(raw); } catch { p.push(`${name}: nem érvényes cím.`); return null; }
    const m = u.pathname.match(/^\/spreadsheets\/d\/e\/([A-Za-z0-9_-]+)\/pub$/);
    if (u.protocol !== 'https:' || u.hostname !== 'docs.google.com' || !m) {
      p.push(`${name}: nem Google táblázat „Közzététel az interneten” címe (https://docs.google.com/spreadsheets/d/e/…/pub?…).`);
      return null;
    }
    if (u.searchParams.get('output') !== 'csv') { p.push(`${name}: nem CSV kimenet (output=csv kell).`); return null; }
    if (!u.searchParams.has('gid')) { p.push(`${name}: hiányzik a fül azonosítója (gid).`); return null; }
    return { file: m[1], gid: u.searchParams.get('gid') };
  };
  const c = one('LISTS_SHEET_CARDS_CSV_URL', cardsUrl);
  const k = one('LISTS_SHEET_PACKS_CSV_URL', packsUrl);
  if (c && k) {
    if (c.file !== k.file) p.push('a két cím nem ugyanannak a Google fájlnak a füleire mutat (eltér a /d/e/<azonosító>/pub rész).');
    else if (c.gid === k.gid) p.push('a két cím ugyanarra a fülre mutat (a gid azonos); a kártyák és a packs fül kell.');
  }
  return p;
}

// ---------------------------------------------------------------- különbség (5.2/5., 5.3/5.)

/**
 * Két snapshot különbsége csomagonként. A kártyaszám az ismétlésekkel együtt számít.
 * @param {Snapshot|null} prev  null: első futás
 * @param {Snapshot} next
 */
export function diffSnapshots(prev, next) {
  const before = new Map((prev?.packs ?? []).map((p) => [p.id, p]));
  const after = new Map(next.packs.map((p) => [p.id, p]));
  const brief = (p) => ({ id: p.id, name: p.name, stage: p.stage, cards: p.cards.length });
  const d = {
    first: prev === null,
    added: next.packs.filter((p) => !before.has(p.id)).map(brief),
    removed: (prev?.packs ?? []).filter((p) => !after.has(p.id)).map(brief),
    renamed: [], stageChanged: [], cardsChanged: [],
    packs: next.packs.length,
    cards: next.packs.reduce((n, p) => n + p.cards.length, 0),
    empty: false,
  };
  for (const p of next.packs) {
    const o = before.get(p.id);
    if (!o) continue;
    if (o.name !== p.name) d.renamed.push({ id: p.id, from: o.name, to: p.name });
    if (o.stage !== p.stage) d.stageChanged.push({ id: p.id, name: p.name, from: o.stage, to: p.stage });
    if (o.cards.length !== p.cards.length) d.cardsChanged.push({ id: p.id, name: p.name, from: o.cards.length, to: p.cards.length });
  }
  d.empty = !d.first && ['added', 'removed', 'renamed', 'stageChanged', 'cardsChanged'].every((k) => !d[k].length);
  return d;
}

/** A különbség a job summary-hoz (Markdown). */
export function diffMarkdown(d, { title }) {
  const L = [`### ${title}`, '', `${d.packs} csomag, ${d.cards} kártya (ismétlésekkel).`, ''];
  if (d.first) L.push('Első snapshot, nincs mihez hasonlítani.', '');
  if (d.empty) { L.push('Nincs változás a csomagokban az előzőhöz képest.'); return L.join('\n') + '\n'; }
  const k = (n) => `${n} kártya`;
  for (const p of d.added) L.push(`- **Új:** \`${p.id}\` (${p.name}, ${p.stage}, ${k(p.cards)})`);
  for (const p of d.removed) L.push(`- **Törölt:** \`${p.id}\` (${p.name}, ${k(p.cards)})`);
  for (const p of d.renamed) L.push(`- **Átnevezett:** \`${p.id}\`: ${p.from} → ${p.to}`);
  for (const p of d.stageChanged) L.push(`- **Stage:** \`${p.id}\` (${p.name}): ${p.from} → ${p.to}`);
  for (const p of d.cardsChanged) L.push(`- **Kártyaszám:** \`${p.id}\` (${p.name}): ${p.from} → ${p.to}`);
  return L.join('\n') + '\n';
}

// ---------------------------------------------------------------- 5.2 import

/** HTML-e a letöltés (pl. bejelentkező vagy hibaoldal CSV helyett). */
const looksHtml = (text) => /^\s*</.test(String(text).replace(/^﻿/, ''));

/**
 * Import: a két fül CSV-jéből a dev snapshot szövege, vagy (bármely hibánál) csak a hibák. A prod
 * részhalmazt is ellenőrzi (buildSnapshots), de nem írja ki: azt az élesítés készíti a dev.json-ból.
 * @param {{ cardsCsv: string, packsCsv: string, generatedAt: string, sounds?: object, prevDevText: string|null }} a
 * @returns {{ errors: ListError[], devText: string|null, diff: ReturnType<typeof diffSnapshots>|null }}
 */
export function runImport({ cardsCsv, packsCsv, generatedAt, sounds = DEFAULT_SOUNDS, prevDevText }) {
  const errors = [];
  if (looksHtml(cardsCsv)) errors.push(err(WF.NOT_CSV, 'Kártyák fül: a letöltés nem CSV (HTML oldal jött; be van-e kapcsolva a közzététel?).', 'cards'));
  if (looksHtml(packsCsv)) errors.push(err(WF.NOT_CSV, 'packs fül: a letöltés nem CSV (HTML oldal jött; be van-e kapcsolva a közzététel?).', 'packs'));
  if (errors.length) return { errors, devText: null, diff: null };

  const r = buildSnapshots({ cardsCsv, packsCsv, generatedAt, sounds });
  if (r.errors.length) return { errors: r.errors, devText: null, diff: null };
  const prev = prevDevText === null ? null : parse(prevDevText);
  const diff = prevDevText !== null && (prev === null || !Array.isArray(prev.packs)) ? null : diffSnapshots(prev, r.dev);
  return { errors: [], devText: serializeSnapshot(r.dev), diff };
}

// ---------------------------------------------------------------- 5.3 élesítés

/**
 * Élesítés: a dev.json-ból (nem a táblázatból) az új prod.json; a jelenlegi prod.json-ból prod.prev.json
 * (első élesítéskor nincs ilyen, ez nem hiba). Hibánál files üres.
 * @param {{ devText: string|null, prodText: string|null, generatedAt: string, sounds?: object }} a
 * @returns {{ errors: ListError[], files: Record<string, string>, diff: ReturnType<typeof diffSnapshots>|null }}
 */
export function runPromote({ devText, prodText, generatedAt, sounds = DEFAULT_SOUNDS }) {
  if (devText === null) return { errors: [err(WF.NO_DEV_SNAPSHOT, 'nincs dev.json a lists-data ágon (előbb importálni kell).')], files: {}, diff: null };
  const dev = parse(devText);
  if (dev === null) return { errors: [err(ERR.SNAPSHOT_INVALID, 'a dev.json nem érvényes JSON.', 'dev.json')], files: {}, diff: null };
  const r = promoteSnapshot(dev, { generatedAt, sounds });
  if (r.errors.length) return { errors: r.errors, files: {}, diff: null };

  const text = serializeSnapshot(r.prod);
  /** @type {Record<string, string>} */
  const files = { 'prod.json': text };
  if (prodText !== null) files['prod.prev.json'] = prodText;
  const old = prodText === null ? null : parse(prodText);
  const diff = prodText !== null && (old === null || !Array.isArray(old.packs)) ? null : diffSnapshots(old, r.prod);
  return { errors: [], files, diff };
}

// ---------------------------------------------------------------- 5.4 visszaállítás

/**
 * Visszaállítás: a prod.json és a prod.prev.json tartalmának cseréje (ismételt futtatás = újra előre).
 * @returns {{ errors: ListError[], files: Record<string, string> }}
 */
export function runRollback({ prodText, prevText }) {
  if (prevText === null) return { errors: [err(WF.NO_PREV_SNAPSHOT, 'nincs prod.prev.json: nincs mire visszaállni (a második élesítéstől érhető el).')], files: {} };
  if (prodText === null) return { errors: [err(WF.NO_SNAPSHOT, 'nincs prod.json a lists-data ágon.')], files: {} };
  return { errors: [], files: { 'prod.json': prevText, 'prod.prev.json': prodText } };
}

// ---------------------------------------------------------------- 5.5 deploy-beillesztés

/**
 * Egy kódfa képessége (12. pont): JSON-betöltős, ha a js/core/snapshot.js exportálja a LISTS_JSON-t.
 * A támogatott séma-verziók a kódfa saját SUPPORTED_SCHEMAS listája.
 * @param {string} root
 * @returns {Promise<{ capable: boolean, supported: number[] }>}
 */
export async function treeInfo(root) {
  const file = join(root, 'js', 'core', 'snapshot.js');
  if (!existsSync(file)) return { capable: false, supported: [] };
  const m = await import(pathToFileURL(file).href);
  if (typeof m.LISTS_JSON !== 'string') return { capable: false, supported: [] };
  return { capable: true, supported: [...(m.SUPPORTED_SCHEMAS ?? [])] };
}

/**
 * Kap-e snapshotot a kódfa, és ha igen, megfelel-e. Régi kódfa: skip (akkor is, ha nincs snapshot).
 * JSON-betöltős kódfa: a snapshotnak léteznie kell, és a schemaVersion-je a kódfa listájában kell legyen.
 * @param {{ tree: { capable: boolean, supported: number[] }, env: 'dev'|'prod', snapshotText: string|null }} a
 * @returns {{ action: 'skip'|'insert'|'fail', errors: ListError[] }}
 */
export function checkTreeSnapshot({ tree, env, snapshotText }) {
  if (!tree.capable) return { action: 'skip', errors: [] };
  const fail = (code, m) => ({ action: /** @type {'fail'} */ ('fail'), errors: [err(code, `${env}: ${m}`, `${env}.json`)] });
  if (snapshotText === null) return fail(WF.NO_SNAPSHOT, `a kódfa a lists.json-ból tölt, de nincs ${env}.json a lists-data ágon.`);
  const s = parse(snapshotText);
  if (s === null || typeof s !== 'object') return fail(ERR.SNAPSHOT_INVALID, `a ${env}.json nem érvényes JSON.`);
  if (!tree.supported.includes(s.schemaVersion)) {
    return fail(WF.UNSUPPORTED_SCHEMA, `a ${env}.json schemaVersion-je (${s.schemaVersion}) ismeretlen ennek a kódfának (ismeri: ${tree.supported.join(', ') || 'semmit'}).`);
  }
  return { action: 'insert', errors: [] };
}
