// A kártyacsomagok JSON adatmodellje (docs/lists-json-specifikacio.md): validátor és generátor.
// Tiszta modul, Node-ban és böngészőben is fut. Az import (5.2) és az élesítés (5.3) is ezt használja.
//
// Bemenet: a Google táblázat két fülének CSV-je.
//   Kártyák fül: oszloponként egy csomag; 1. sor a csomag-azonosító, alatta cellánként egy kártya.
//   packs fül:   csomagonként egy sor; az 1. sor a fejléc (id, name, stage, default, newLetters,
//                description), az oszlopok név szerint, bármilyen sorrendben.
// Kimenet: a dev és a prod snapshot, vagy (bármely hibánál) csak a hibák listája, mind (fail hard, 4.).
//
// A kártyák tisztítása (cleanItem), jelölése (parseMarks) és hossza (cardLength) az app saját függvénye,
// így amit az import elfogad, azt az app is ugyanígy látja.
//
// Pontosítások (döntés 2026-12-08): a default oszlopban a FALSE is érvényes (a Google jelölőnégyzete így
// exportál); a packs fül hiányzó kötelező oszlopa MISSING_COLUMN hiba, az ismeretlen oszlop nem számít;
// a teljesen üres oszlop (kártyák) és a teljesen üres sor (packs) csendben kimarad.

import { cleanItem, cardLength, art } from './items.js';
import { parseMarks } from './marks.js';
import { parseCsv, colName } from './csv.js';
import { DEFAULT_SOUNDS, SOUND_KEYS } from './hangok.js';
import { SCHEMA_VERSION, shapeProblems } from './snapshot.js';

/** @typedef {import('./snapshot.js').Snapshot} Snapshot */
/** @typedef {import('./snapshot.js').SnapshotPack} SnapshotPack */
/**
 * Egy hiba. A tesztek a code-ot nézik. A táblázatnál tab: 'cards' | 'packs', col: oszlopbetű, row: a
 * táblázat sora 1-től. A snapshotnál tab: a fájl neve (dev.json), col: a csomag id-je, row: a kártya
 * sorszáma 1-től (csomagszintű hibánál null).
 * @typedef {{ code: string, tab: string|null, col: string|null, row: number|null, message: string }} ListError
 */

/** A hibakódok (4. pont; zárójelben a pont sorszáma). */
export const ERR = Object.freeze({
  CARDS_COLUMN_WITHOUT_PACK: 'CARDS_COLUMN_WITHOUT_PACK', // 1.
  PACK_WITHOUT_COLUMN: 'PACK_WITHOUT_COLUMN',             // 2.
  DUPLICATE_ID: 'DUPLICATE_ID',                           // 3.
  INVALID_ID: 'INVALID_ID',                               // 4.
  MISSING_NAME: 'MISSING_NAME',                           // 4.
  INVALID_STAGE: 'INVALID_STAGE',                         // 4.
  INVALID_DEFAULT: 'INVALID_DEFAULT',                     // 4.
  UNKNOWN_LETTER: 'UNKNOWN_LETTER',                       // 5.
  EMPTY_PACK: 'EMPTY_PACK',                               // 6.
  INVALID_MARK: 'INVALID_MARK',                           // 7.
  LINE_BREAK: 'LINE_BREAK',                               // 7.
  GAP: 'GAP',                                             // 7.
  CARD_TOO_LONG: 'CARD_TOO_LONG',                         // 8.
  NO_DEFAULT_DEV: 'NO_DEFAULT_DEV',                       // 9.
  NO_DEFAULT_PROD: 'NO_DEFAULT_PROD',                     // 10.
  NO_PROD_PACKS: 'NO_PROD_PACKS',                         // 5.3/4.
  MISSING_COLUMN: 'MISSING_COLUMN',                       // packs fül fejléce (döntés 2026-12-08)
  SNAPSHOT_INVALID: 'SNAPSHOT_INVALID',                   // a snapshot alakja (újravalidálás)
});

export const STAGES = Object.freeze(['draft', 'dev', 'prod']);
const ID_RE = /^[a-z0-9-]+$/;
const PACK_COLUMNS = Object.freeze(['id', 'name', 'stage', 'default', 'newLetters', 'description']);
const REQUIRED = Object.freeze(['id', 'name', 'stage']);
const TAB_NAMES = { cards: 'Kártyák fül', packs: 'packs fül' };

/** Hibagyűjtő; a hely emberi alakja az üzenet elejére kerül. */
function collector() {
  /** @type {ListError[]} */
  const errors = [];
  /**
   * @param {string} code
   * @param {{ tab?: string|null, col?: string|null, row?: number|null }} at
   * @param {string} text
   */
  const add = (code, { tab = null, col = null, row = null }, text) => {
    const where = tab !== null && tab in TAB_NAMES
      ? `${TAB_NAMES[tab]}, ${col ?? ''}${row ?? ''}`.replace(/, $/, '')
      : [tab, col, row !== null ? `${row}. kártya` : null].filter(Boolean).join(', ');
    errors.push({ code, tab, col, row, message: where ? `${where}: ${text}` : text });
  };
  return { errors, add };
}

/** Idézett érték a helyes névelővel: „a „ma””, „az „igen””, „az „5””. */
const q = (x) => {
  const v = String(x);
  const a = /^\d/.test(v) ? art(v.match(/^\d+/)[0]) : /^[aáeéiíoóöőuúüű]/i.test(v) ? 'az' : 'a';
  return `${a} „${v}”`;
};

/** A betűkészlet (5.): a hangok.json minden betűje (a többjegyű betű egy elem). */
const letterSet = (sounds) => new Set(Object.keys(SOUND_KEYS).flatMap((k) => sounds?.[k] ?? []));

/**
 * Egy kártya ellenőrzése (7., 8.). A sortörés a cellában hiba; a jelölés a parseMarks szerint; a hossz
 * a jelölés nélküli alakon, grafémákban.
 * @param {string} raw  a cella / a snapshot kártyája, tisztítás előtt
 * @returns {string|null}  a tisztított kártya, vagy null, ha hibás
 */
function checkCard(raw, add, at) {
  if (/[\r\n]/.test(raw)) { add(ERR.LINE_BREAK, at, 'a cellában sortörés van; egy cella egy kártya, egy sorban.'); return null; }
  const clean = cleanItem(raw);
  const { text } = parseMarks(clean);
  if (text === null) {
    add(ERR.INVALID_MARK, at, `${q(clean)} jelölése hibás (a kapcsos zárójelbe egy szó első betűje kerülhet, kisbetűvel).`);
    return null;
  }
  const len = cardLength(text);
  if (!len.ok) { add(ERR.CARD_TOO_LONG, at, `${q(clean)} túl hosszú (${len.length}/${len.max} betű).`); return null; }
  return clean;
}

/** A newLetters cella / tömb ellenőrzése (5.). */
function checkLetters(list, letters, add, at) {
  for (const x of list) if (!letters.has(x)) add(ERR.UNKNOWN_LETTER, at, `${q(x)} nem szerepel a betűkészletben (hangok.json).`);
}

/** @returns {Snapshot} a kulcsok rögzített sorrendjében */
const snapshotOf = (environment, generatedAt, sourceGeneratedAt, packs) =>
  ({ schemaVersion: SCHEMA_VERSION, environment, generatedAt, sourceGeneratedAt, packs });

/** @returns {SnapshotPack} a kulcsok rögzített sorrendjében, másolatként */
const packOf = (p) => ({
  id: p.id, name: p.name, stage: p.stage, default: p.default,
  newLetters: [...p.newLetters], description: p.description, cards: [...p.cards],
});

/** Az alapból kijelölt csomag ellenőrzése (9., 10.). */
function checkDefaults(dev, prod, add) {
  if (!dev.some((p) => p.default)) add(ERR.NO_DEFAULT_DEV, {}, 'a dev kimenetben nincs alapból kijelölt (default) csomag.');
  if (prod.length && !prod.some((p) => p.default)) add(ERR.NO_DEFAULT_PROD, {}, 'a prod kimenetben van csomag, de nincs köztük alapból kijelölt (default).');
}

/**
 * Import (5.2): a két fül CSV-jéből a dev és a prod snapshot. Bármely hibánál dev és prod null, és az
 * errors minden hibát tartalmaz. A prod részhalmaz itt csak ellenőrzésre készül (az élesítés a dev
 * snapshotból dolgozik, promoteSnapshot).
 * @param {{ cardsCsv: string, packsCsv: string, generatedAt: string, sounds?: object }} args
 *   sounds: a hangok.json tartalma (alapból a beépített osztályozás)
 * @returns {{ errors: ListError[], dev: Snapshot|null, prod: Snapshot|null }}
 */
export function buildSnapshots({ cardsCsv, packsCsv, generatedAt, sounds = DEFAULT_SOUNDS }) {
  const { errors, add } = collector();
  const letters = letterSet(sounds);

  // ---- packs fül
  const prow = parseCsv(packsCsv).map((r) => r.map((c) => c.normalize('NFC').trim()));
  const head = prow[0] ?? [];
  /** @type {Record<string, number>} */
  const idx = {};
  head.forEach((h, i) => { if (PACK_COLUMNS.includes(h) && !(h in idx)) idx[h] = i; });
  const missing = REQUIRED.filter((h) => !(h in idx));
  for (const h of missing) add(ERR.MISSING_COLUMN, { tab: 'packs', row: 1 }, `hiányzik ${q(h)} oszlop a fejlécből.`);
  const headerOk = missing.length === 0;

  /** @type {Map<string, any>} id → csomag (az első előfordulás) */
  const meta = new Map();
  if (headerOk) {
    const colOf = (h) => (h in idx ? colName(idx[h]) : null);
    for (let r = 1; r < prow.length; r++) {
      const row = prow[r];
      if (row.every((c) => !c)) continue;                       // teljesen üres sor
      const get = (h) => (h in idx ? row[idx[h]] ?? '' : '');
      const at = (h) => ({ tab: 'packs', col: colOf(h), row: r + 1 });
      const id = get('id'), name = get('name'), stage = get('stage'), def = get('default');

      if (!ID_RE.test(id)) add(ERR.INVALID_ID, at('id'), `${q(id)} nem érvényes csomag-azonosító (kisbetű, számjegy, kötőjel).`);
      else if (meta.has(id)) add(ERR.DUPLICATE_ID, at('id'), `${q(id)} azonosító már szerepel ${art(meta.get(id).row)} ${meta.get(id).row}. sorban.`);
      if (!name) add(ERR.MISSING_NAME, at('name'), 'hiányzik a csomag neve.');
      if (!STAGES.includes(stage)) add(ERR.INVALID_STAGE, at('stage'), `${q(stage)} nem érvényes stage (draft, dev vagy prod).`);
      if (def !== '' && def !== 'TRUE' && def !== 'FALSE') add(ERR.INVALID_DEFAULT, at('default'), `${q(def)} nem érvényes (TRUE, FALSE vagy üres).`);
      const newLetters = get('newLetters').split(/\s+/).filter(Boolean);
      checkLetters(newLetters, letters, add, at('newLetters'));

      if (!meta.has(id)) {
        meta.set(id, { id, name, stage, default: def === 'TRUE', newLetters, description: get('description') || null, row: r + 1, col: colOf('id') });
      }
    }
  }

  // ---- kártyák fül
  const crow = parseCsv(cardsCsv);
  const width = crow.reduce((w, r) => Math.max(w, r.length), 0);
  const columns = [];
  const seenCols = new Map();
  for (let c = 0; c < width; c++) {
    const col = colName(c);
    const id = (crow[0]?.[c] ?? '').normalize('NFC').trim();
    const raw = crow.slice(1).map((r) => r[c] ?? '');
    const filled = raw.map((x) => cleanItem(x) !== '');
    const last = filled.lastIndexOf(true);                      // az oszlop végi üres cellák nem számítanak
    if (!id && last < 0) continue;                              // teljesen üres oszlop

    const cards = [];
    for (let i = 0; i <= last; i++) {
      const at = { tab: 'cards', col, row: i + 2 };
      if (!filled[i]) { add(ERR.GAP, at, 'üres cella két kártya között.'); continue; }
      const card = checkCard(raw[i], add, at);
      if (card !== null) cards.push(card);
    }

    const head1 = { tab: 'cards', col, row: 1 };
    if (!id) { add(ERR.CARDS_COLUMN_WITHOUT_PACK, head1, 'az oszlopnak nincs csomag-azonosítója, de vannak kártyái.'); continue; }
    if (seenCols.has(id)) { add(ERR.DUPLICATE_ID, head1, `${q(id)} azonosító már szerepel itt: ${seenCols.get(id)}1.`); continue; }
    seenCols.set(id, col);
    if (!headerOk) continue;
    if (!meta.has(id)) { add(ERR.CARDS_COLUMN_WITHOUT_PACK, head1, `${q(id)} csomaghoz nincs sor a packs fülön.`); continue; }
    if (last < 0) add(ERR.EMPTY_PACK, head1, `${q(id)} csomagnak nincs kártyája.`);
    columns.push({ ...meta.get(id), cards });
  }

  // ---- párosítás és alapból kijelölt csomag
  if (headerOk) {
    for (const p of meta.values()) {
      if (!seenCols.has(p.id)) add(ERR.PACK_WITHOUT_COLUMN, { tab: 'packs', col: p.col, row: p.row }, `${q(p.id)} csomagnak nincs oszlopa a kártyák fülön.`);
    }
    const dev = columns.filter((p) => p.stage === 'dev' || p.stage === 'prod');
    checkDefaults(dev, dev.filter((p) => p.stage === 'prod'), add);
  }

  if (errors.length) return { errors, dev: null, prod: null };
  const devPacks = columns.filter((p) => p.stage !== 'draft').map(packOf);
  return {
    errors,
    dev: snapshotOf('dev', generatedAt, null, devPacks),
    prod: snapshotOf('prod', generatedAt, generatedAt, devPacks.filter((p) => p.stage === 'prod').map(packOf)),
  };
}

/**
 * Egy kész snapshot ellenőrzése (az élesítés ezzel validálja újra a dev.json-t, 5.3). Ugyanazok a
 * szabályok, a JSON-ra alkalmazva; a dev snapshotban draft, a prodban csak prod stage-ű csomag állhat.
 * @param {unknown} snap
 * @param {{ sounds?: object }} [opts]
 * @returns {ListError[]}
 */
export function validateSnapshot(snap, { sounds = DEFAULT_SOUNDS } = {}) {
  const { errors, add } = collector();
  const shape = shapeProblems(snap);
  if (shape.length) {
    for (const m of shape) add(ERR.SNAPSHOT_INVALID, {}, `${m}.`);
    return errors;
  }
  const s = /** @type {Snapshot} */ (snap);
  const tab = `${s.environment}.json`;
  const letters = letterSet(sounds);
  const allowed = s.environment === 'dev' ? ['dev', 'prod'] : ['prod'];
  if (s.environment === 'dev' && s.sourceGeneratedAt !== null) add(ERR.SNAPSHOT_INVALID, { tab }, 'a dev snapshot sourceGeneratedAt mezője nem null.');
  if (s.environment === 'prod' && s.sourceGeneratedAt === null) add(ERR.SNAPSHOT_INVALID, { tab }, 'a prod snapshot sourceGeneratedAt mezője hiányzik.');

  const ids = new Set();
  for (const p of s.packs) {
    const at = { tab, col: p.id, row: null };
    if (!ID_RE.test(p.id)) add(ERR.INVALID_ID, at, `${q(p.id)} nem érvényes csomag-azonosító.`);
    else if (ids.has(p.id)) add(ERR.DUPLICATE_ID, at, `${q(p.id)} azonosító többször szerepel.`);
    ids.add(p.id);
    if (!p.name.trim()) add(ERR.MISSING_NAME, at, 'hiányzik a csomag neve.');
    if (!allowed.includes(p.stage)) add(ERR.INVALID_STAGE, at, `${q(p.stage)} stage nem állhat a ${tab} fájlban.`);
    checkLetters(p.newLetters, letters, add, at);
    if (!p.cards.length) add(ERR.EMPTY_PACK, at, 'a csomagnak nincs kártyája.');
    p.cards.forEach((card, i) => {
      const cat = { tab, col: p.id, row: i + 1 };
      if (!/[\r\n]/.test(card) && (card === '' || cleanItem(card) !== card)) {
        add(ERR.SNAPSHOT_INVALID, cat, `${q(card)} nincs tisztított alakban.`);
        return;
      }
      checkCard(card, add, cat);
    });
  }

  if (s.environment === 'dev') checkDefaults(s.packs, s.packs.filter((p) => p.stage === 'prod'), add);
  else if (!s.packs.length) add(ERR.NO_PROD_PACKS, { tab }, 'a prod snapshotban nincs csomag.');
  else if (!s.packs.some((p) => p.default)) add(ERR.NO_DEFAULT_PROD, { tab }, 'a prod snapshotban nincs alapból kijelölt (default) csomag.');
  return errors;
}

/**
 * Élesítés (5.3, 2–4. lépés): a dev snapshotból (nem a táblázatból) a prod snapshot. Újravalidálja a dev
 * snapshotot; hiba, ha nincs prod csomag, vagy nincs köztük default.
 * @param {unknown} dev  a beolvasott dev.json
 * @param {{ generatedAt: string, sounds?: object }} opts
 * @returns {{ errors: ListError[], prod: Snapshot|null }}
 */
export function promoteSnapshot(dev, { generatedAt, sounds = DEFAULT_SOUNDS }) {
  const errors = validateSnapshot(dev, { sounds });
  const d = /** @type {Snapshot} */ (dev);
  if (!errors.length && d.environment !== 'dev') {
    const { errors: env, add } = collector();
    add(ERR.SNAPSHOT_INVALID, { tab: `${d.environment}.json` }, 'csak dev snapshotból lehet élesíteni.');
    errors.push(...env);
  }
  if (errors.length) return { errors, prod: null };

  const packs = d.packs.filter((p) => p.stage === 'prod').map(packOf);
  const prod = snapshotOf('prod', generatedAt, d.generatedAt, packs);
  const more = validateSnapshot(prod, { sounds });               // NO_PROD_PACKS, NO_DEFAULT_PROD
  return more.length ? { errors: more, prod: null } : { errors: [], prod };
}

/**
 * A snapshot fájl tartalma: 2 szóközös behúzás, záró újsor, UTF-8 (az emojik escape nélkül). Ugyanarra
 * a bemenetre bájtra azonos (a kulcsok sorrendjét a snapshotOf/packOf rögzíti).
 * @param {Snapshot} snap
 */
export const serializeSnapshot = (snap) => JSON.stringify(snap, null, 2) + '\n';
