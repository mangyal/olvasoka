// A kártyacsomagok JSON snapshotja (docs/lists-json-specifikacio.md, 3.): séma-verzió és olvasó.
// Tiszta modul (Node és böngésző). Az olvasó csak a fájl alakját ellenőrzi (típusok, séma-verzió);
// a tartalmi szabályokat (4.) a lists-json.js validateSnapshot-ja nézi.
//
// Az app (PR4) a lists.json-t ezzel olvassa; az élesítés a dev.json-t.

import { art } from './items.js';

/** A generátor által írt séma-verzió. */
export const SCHEMA_VERSION = 1;
/** Az ezzel a kóddal betölthető séma-verziók; a deploy ehhez hasonlítja a snapshotot (5.5). */
export const SUPPORTED_SCHEMAS = Object.freeze([1]);

/**
 * @typedef {{ id: string, name: string, stage: string, default: boolean, newLetters: string[],
 *   description: string|null, cards: string[] }} SnapshotPack
 * @typedef {{ schemaVersion: number, environment: 'dev'|'prod', generatedAt: string,
 *   sourceGeneratedAt: string|null, packs: SnapshotPack[] }} Snapshot
 */

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x) => typeof x === 'string';
const strArray = (x) => Array.isArray(x) && x.every(isStr);

/**
 * A snapshot alakjának hibái (üres tömb: rendben). A hibák emberi nyelven, a csomag sorszámával.
 * @param {unknown} s
 * @returns {string[]}
 */
export function shapeProblems(s) {
  if (!isObj(s)) return ['a snapshot nem JSON objektum'];
  const p = [];
  const o = /** @type {Record<string, unknown>} */ (s);
  if (!Number.isInteger(o.schemaVersion)) p.push('a schemaVersion nem egész szám');
  else if (!SUPPORTED_SCHEMAS.includes(/** @type {number} */ (o.schemaVersion))) {
    p.push(`ismeretlen schemaVersion: ${o.schemaVersion} (ez a verzió ezeket ismeri: ${SUPPORTED_SCHEMAS.join(', ')})`);
  }
  if (o.environment !== 'dev' && o.environment !== 'prod') p.push('az environment nem „dev” és nem „prod”');
  if (!isStr(o.generatedAt)) p.push('a generatedAt nem szöveg');
  if (o.sourceGeneratedAt !== null && !isStr(o.sourceGeneratedAt)) p.push('a sourceGeneratedAt nem szöveg és nem null');
  if (!Array.isArray(o.packs)) { p.push('a packs nem tömb'); return p; }
  o.packs.forEach((pk, i) => {
    const at = `${art(i + 1)} ${i + 1}. csomag`;
    if (!isObj(pk)) { p.push(`${at} nem objektum`); return; }
    if (!isStr(pk.id)) p.push(`${at}: az id nem szöveg`);
    if (!isStr(pk.name)) p.push(`${at}: a name nem szöveg`);
    if (!isStr(pk.stage)) p.push(`${at}: a stage nem szöveg`);
    if (typeof pk.default !== 'boolean') p.push(`${at}: a default nem igaz/hamis érték`);
    if (!strArray(pk.newLetters)) p.push(`${at}: a newLetters nem szövegek tömbje`);
    if (pk.description !== null && !isStr(pk.description)) p.push(`${at}: a description nem szöveg és nem null`);
    if (!strArray(pk.cards)) p.push(`${at}: a cards nem szövegek tömbje`);
  });
  return p;
}

/**
 * A snapshot beolvasása. Hibás JSON, ismeretlen séma-verzió vagy hibás alak esetén Error-t dob,
 * felhasználónak szóló üzenettel (a hívó a mai betöltési hiba-kezelés szerint mutatja, 6.1).
 * @param {string} text
 * @returns {Snapshot}
 */
export function readSnapshot(text) {
  let s;
  try {
    s = JSON.parse(String(text));
  } catch (e) {
    throw new Error('A kártyacsomagok fájlja hibás (nem érvényes JSON).', { cause: e });
  }
  const p = shapeProblems(s);
  if (p.length) throw new Error(`A kártyacsomagok fájlja hibás: ${p.join('; ')}.`);
  return s;
}
