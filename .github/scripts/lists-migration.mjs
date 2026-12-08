// Egyszeri migráció: a két régi (dev, prod) táblázatból az új, egy-táblázatos szerkezet két füle
// (docs/lists-json-specifikacio.md, 7.). Tiszta függvények; a parancssor: migrate-lists.mjs.
// A PR6 (takarítás) ezt a fájlt is törli, a parseSheetCsv-vel együtt.
//
// Döntések (2026-12-08):
// - Közös csomag (név szerint mindkét táblázatban): ha a default jelölő eltér, a prod jelölője érvényes.
// - Amit a mai értelmező (parseSheetCsv) kihagy, az kimarad; a mai figyelmeztetések kiíródnak.
// - A közös csomag kártyáinál a sorrend is számít: eltérő sorrend = eltérés.

import { parseCsv } from '../../js/core/csv.js';
import { parseSheetCsv, presetFlag } from '../../js/core/lists.js';
import { cleanItem, maxLenOf, nameKey } from '../../js/core/items.js';
import { parseMarks } from '../../js/core/marks.js';
import { buildSnapshots } from '../../js/core/lists-json.js';

/**
 * @typedef {{ name: string, key: string, preset: boolean, cards: string[] }} OldPack
 *   cards: a megtartott kártyák cleanItem-alakban, a jelöléssel együtt, ismétlésekkel, lyuk nélkül
 * @typedef {{ packs: OldPack[], problems: string[] }} OldSheet
 */

/**
 * Egy régi táblázat CSV-je, a mai parseSheetCsv szabályaival, de a kártyák nyers (jelölt) alakjával.
 * @param {string} csv
 * @returns {OldSheet}
 */
export function readOldSheet(csv) {
  const rows = parseCsv(csv).map((r) => r.map((c) => c.normalize('NFC').trim()));
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  const packs = [], seen = new Set();
  for (let c = 0; c < width; c++) {
    const name = (rows[0]?.[c] || '').replace(/^#+/, '').trim();
    const flag = presetFlag(rows[1]?.[c]);
    const cells = [];
    for (let r = flag === null ? 1 : 2; r < rows.length; r++) if (rows[r][c]) cells.push(rows[r][c]);
    if (!name) continue;                                   // név nélkül: a mai app is kihagyja
    const key = nameKey(name);
    if (seen.has(key)) continue;                           // ismétlődő név: a második kimarad
    seen.add(key);
    const cards = [];
    for (const cell of cells) {
      const clean = cleanItem(cell);
      if (!clean) continue;
      const { text } = parseMarks(clean);
      if (text === null || text.startsWith('#') || [...text].length > maxLenOf(text)) continue;
      cards.push(clean);
    }
    packs.push({ name, key, preset: flag === true, cards });
  }
  return { packs, problems: parseSheetCsv(csv).problems };
}

/** Multihalmaz-különbség: a-nak azok az elemei (sorrendben, ismétlésekkel), amelyek b-ben nincsenek meg. */
function minus(a, b) {
  const left = new Map();
  for (const x of b) left.set(x, (left.get(x) || 0) + 1);
  return a.filter((x) => {
    const n = left.get(x) || 0;
    if (n) { left.set(x, n - 1); return false; }
    return true;
  });
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Eltérés-jelentés (7./2.): a mindkét táblázatban szereplő csomagok, amelyeknek a kártyái eltérnek.
 * A default jelölő eltérése nem eltérés: defaultOverrides (a prod nyer).
 * @param {OldSheet} dev
 * @param {OldSheet} prod
 */
export function diffSheets(dev, prod) {
  const byKey = new Map(prod.packs.map((p) => [p.key, p]));
  const discrepancies = [], defaultOverrides = [];
  for (const d of dev.packs) {
    const p = byKey.get(d.key);
    if (!p) continue;
    if (!same(d.cards, p.cards)) {
      const onlyDev = minus(d.cards, p.cards), onlyProd = minus(p.cards, d.cards);
      discrepancies.push({ name: d.name, onlyDev, onlyProd, orderOnly: !onlyDev.length && !onlyProd.length });
    }
    if (d.preset !== p.preset) defaultOverrides.push({ name: d.name, dev: d.preset, prod: p.preset });
  }
  return { discrepancies, defaultOverrides };
}

/** Csomag-azonosító a névből: ékezet nélkül, kisbetűvel, minden más kötőjel; ha semmi nem marad: csomag. */
export function slugId(name) {
  const s = String(name).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s || 'csomag';
}

/** Azonosítók a nevekhez, a megadott sorrendben; ütközésnél -2, -3 … */
export function assignIds(names) {
  const used = new Set();
  return names.map((n) => {
    const base = slugId(n);
    let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
    used.add(id);
    return id;
  });
}

export const PACK_HEADER = Object.freeze(['id', 'name', 'stage', 'default', 'newLetters', 'description']);

/**
 * A két fül tartalma (7./1.). Feltételezi, hogy a diffSheets nem talált eltérést (a közös csomag kártyái
 * a devből jönnek). Kártyák fül: dev oszlopsorrend, a csak prodban létező csomagok a végén.
 * @param {OldSheet} dev
 * @param {OldSheet} prod
 * @returns {{ cardsRows: string[][], packsRows: string[][] }}
 */
export function migrate(dev, prod) {
  const prodByKey = new Map(prod.packs.map((p) => [p.key, p]));
  const devKeys = new Set(dev.packs.map((p) => p.key));
  const packs = [
    ...dev.packs.map((d) => {
      const p = prodByKey.get(d.key);
      return { name: d.name, cards: d.cards, stage: p ? 'prod' : 'dev', default: p ? p.preset : d.preset };
    }),
    ...prod.packs.filter((p) => !devKeys.has(p.key)).map((p) => ({ name: p.name, cards: p.cards, stage: 'prod', default: p.preset })),
  ];
  const ids = assignIds(packs.map((p) => p.name));
  const height = Math.max(0, ...packs.map((p) => p.cards.length));
  return {
    cardsRows: [ids, ...Array.from({ length: height }, (_, r) => packs.map((p) => p.cards[r] ?? ''))],
    packsRows: [[...PACK_HEADER], ...packs.map((p, i) => [ids[i], p.name, p.stage, p.default ? 'TRUE' : '', '', ''])],
  };
}

/** Amit az app egy csomagból lát: tételek (jelölés nélkül, ismétlésekkel), jelölések, default. */
function viewOf(name, items, marks, isDefault) {
  return { name, items, marks: JSON.stringify([...marks]), default: isDefault };
}

function oldView(csv) {
  const p = parseSheetCsv(csv);
  const preset = new Set(p.preset.map(nameKey));
  return new Map(p.lists.map((l) => [nameKey(l.name), viewOf(l.name, l.items, l.marks || new Map(), preset.has(nameKey(l.name)))]));
}

function newView(snapshot) {
  return new Map(snapshot.packs.map((pk) => {
    const items = [], marks = new Map();
    for (const card of pk.cards) {
      const { text, marks: m } = parseMarks(card);
      items.push(text);
      if (m.length && !marks.has(text)) marks.set(text, m);
    }
    return [nameKey(pk.name), viewOf(pk.name, items, marks, pk.default)];
  }));
}

const yesNo = (b) => (b ? 'igen' : 'nem');

function compare(env, want, got, errors, notes) {
  for (const [k, w] of want) {
    const g = got.get(k);
    if (!g) { errors.push(`${env}: a „${w.name}” csomag hiányzik az új adatból.`); continue; }
    if (g.name !== w.name) notes.push(`${env}: a „${w.name}” csomag neve „${g.name}” lesz (a dev táblázat írásmódja).`);
    if (!same(w.items, g.items)) {
      const lost = minus(w.items, g.items), extra = minus(g.items, w.items);
      errors.push(`${env}, „${w.name}”: a kártyák eltérnek. Hiányzik: ${lost.join(' | ') || '–'}; fölös: ${extra.join(' | ') || '–'}${!lost.length && !extra.length ? '; a sorrend más' : ''}.`);
    }
    if (w.marks !== g.marks) errors.push(`${env}, „${w.name}”: a nagybetű-jelölések eltérnek.`);
    if (w.default !== g.default) errors.push(`${env}, „${w.name}”: a default eltér (régi: ${yesNo(w.default)}, új: ${yesNo(g.default)}).`);
  }
  for (const [k, g] of got) if (!want.has(k)) errors.push(`${env}: a „${g.name}” csomag az új adatban van, a régiben nincs.`);
}

/**
 * Paritás-ellenőrzés (7./3.): a régi értelmezővel a régi CSV-kből és az új generátorral az új CSV-kből
 * előállított adat környezetenként: csomagnevek, kártyák (ismétlésekkel), jelölések, alapból kijelölt
 * csomagok. A csomagok sorrendjét nem veti össze.
 * A modellből következő, várt különbségek (notes): a csak prodban létező csomag a devben is látszik
 * (a prod a dev része), és a közös csomag default jelölője a prodé.
 * @param {{ devCsv: string, prodCsv: string }} old
 * @param {{ cardsCsv: string, packsCsv: string }} neu
 * @returns {{ errors: string[], notes: string[] }}
 */
export function parity(old, neu) {
  const r = buildSnapshots({ ...neu, generatedAt: 'paritas' });
  if (r.errors.length) return { errors: r.errors.map((e) => `${e.code}: ${e.message}`), notes: [] };

  const errors = [], notes = [];
  const oldDev = oldView(old.devCsv), oldProd = oldView(old.prodCsv);

  const wantDev = new Map(oldDev);
  for (const [k, p] of oldProd) {
    const d = wantDev.get(k);
    if (!d) {
      wantDev.set(k, p);
      notes.push(`dev: a „${p.name}” csomag eddig csak a prod táblázatban volt; mostantól a devben is látszik (a prod a dev része).`);
    } else if (d.default !== p.default) {
      wantDev.set(k, { ...d, default: p.default });
      notes.push(`dev: a „${d.name}” csomag default jelölője a prodé lesz (dev: ${yesNo(d.default)}, prod: ${yesNo(p.default)}).`);
    }
  }
  compare('dev', wantDev, newView(r.dev), errors, notes);
  compare('prod', oldProd, newView(r.prod), errors, notes);
  return { errors, notes };
}

/** CSV írás (RFC 4180): idézőjel csak ha kell; sorvég CRLF, a végén is. */
export function toCsv(rows) {
  const field = (v) => {
    const s = String(v ?? '');
    return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(field).join(',')).join('\r\n') + '\r\n';
}
