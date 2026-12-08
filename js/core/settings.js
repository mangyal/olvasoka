// Beállítások és a helyben tárolt állapot sémája. Tiszta modul.

import { normalizeTour } from './tour.js';
import { clampFilter } from './type-filter.js';

/** A „Szünet a tételek között” választható értékei (ms). */
export const GAPS = [0, 500, 1000, 2000, 3000];
export const FLASH_MAX = 25000;
// mixed: a Felolvasás „Kevert sorrend” kapcsolója (2.14, F-1, F-2); alapból csoportosított sorrend.
export const DEFAULT_SETTINGS = Object.freeze({ flashMs: 10000, gapMs: 0, count: 10, source: 'list', mixed: false });

/**
 * Megjelenés (docs/megjelenes-specifikacio.md, MJ-1–MJ-3): betűszínezés és nagybetű-jelölés, mindkét játékra
 * és a szülői felület előnézetére. color: 'none' | 'sound'; mark: 'none' | 'outline'.
 */
export const DEFAULT_LOOK = Object.freeze({ color: 'none', mark: 'none' });

/** Bármilyen bemenetből érvényes Megjelenés; ismeretlen érték helyett az alapérték. */
export function clampLook(l) {
  l = l && typeof l === 'object' ? l : {};
  return { color: l.color === 'sound' ? 'sound' : 'none', mark: l.mark === 'outline' ? 'outline' : 'none' };
}

/** A játékok: Felolvasás és Keresd meg!. */
export const MODES = ['read', 'find'];
export const ACTIVE_MODES = ['read', 'find'];

/** Keresd meg! beállítások (spec 3.3a). level: 1 = nagyon eltérő … 5 = nagyon hasonló. */
export const CARDS = [4, 6, 8];
export const TASKS_MIN = 1, TASKS_MAX = 30;
export const LEVELS = [1, 2, 3, 4, 5];
export const DEFAULT_FIND = Object.freeze({ cards: 4, tasks: 10, level: 1 });
/** A nehézség fokozatainak szövege (U-A8). */
export const LEVEL_LABELS = Object.freeze({
  1: 'nagyon eltérő', 2: 'inkább eltérő', 3: 'vegyes', 4: 'inkább hasonló', 5: 'nagyon hasonló',
});

const num = (v, d) => (Number.isFinite(+v) ? +v : d);

/** A legközelebbi választható szünet; döntetlennél (pl. 1500) a kisebb. */
export function snapGap(ms) {
  const v = num(ms, 0);
  let best = GAPS[0];
  for (const g of GAPS) if (Math.abs(g - v) < Math.abs(best - v)) best = g;
  return best;
}

/** Bármilyen bemenetből érvényes beállítás. flashMs = 0: kézi léptetés. mixed: csak a true kapcsol be. */
export function clampSettings(s) {
  s = s && typeof s === 'object' ? s : {};
  let f = Math.round(num(s.flashMs, DEFAULT_SETTINGS.flashMs) / 500) * 500;
  f = Math.min(FLASH_MAX, Math.max(0, f));
  let c = Math.round(num(s.count, DEFAULT_SETTINGS.count));
  c = Math.min(50, Math.max(1, c));
  return { flashMs: f, gapMs: snapGap(s.gapMs), count: c, source: s.source === 'all' ? 'all' : 'list', mixed: s.mixed === true };
}

/** Bármilyen bemenetből érvényes Keresd meg! beállítás; hiányzó vagy érvénytelen mezőnél az alapérték. */
export function clampFind(f) {
  f = f && typeof f === 'object' ? f : {};
  const int = (v) => (Number.isFinite(+v) && String(v).trim() !== '' ? Math.round(+v) : NaN);
  const cards = CARDS.includes(int(f.cards)) ? int(f.cards) : DEFAULT_FIND.cards;
  const t = int(f.tasks);
  const tasks = Number.isFinite(t) ? Math.min(TASKS_MAX, Math.max(TASKS_MIN, t)) : DEFAULT_FIND.tasks;
  const level = LEVELS.includes(int(f.level)) ? int(f.level) : DEFAULT_FIND.level;
  return { cards, tasks, level };
}

/** A szülő 1–5 fokozata a heurisztika fokozatára (0 · 0,25 · 0,5 · 0,75 · 1; F-S6). */
export const levelToDegree = (level, levels = [0, 0.25, 0.5, 0.75, 1]) =>
  levels[Math.min(levels.length, Math.max(1, Math.round(level))) - 1];

/** A kiválasztható játék; inaktív vagy ismeretlen játék helyett a Felolvasás. */
export const normalizeMode = (m, active = ACTIVE_MODES) => (active.includes(m) ? m : 'read');

/**
 * Helyi állapot: { v: 4, mode, settings, find, look, typeFilter, lastPacks: string[], hideHelp: boolean, tour,
 *                  listsCache: { schemaVersion, generatedAt, fetchedAt, text } | null }.
 * mode: a kiválasztott játék ('read' | 'find').
 * find: a Keresd meg! beállításai (clampFind); look: a Megjelenés (clampLook); typeFilter: a tételszűrő
 * kikapcsolt típuskulcsai (type-filter.js, SZR-6); settings.mixed (2.14). Mind csak hozzáadás, a v marad 4.
 * hideHelp: a régi „Ne jelenjen meg újra” jelölő; már csak olvassuk (aki bepipálta, annak a bemutató sem indul magától).
 * tour: az Első lépések bemutató állapota (js/core/tour.js): null | { v, how: 'done'|'skipped', at }.
 *
 * Kártyacsomagok (docs/lists-json-specifikacio.md 6.1, 6.2):
 * lastPacks: a legutóbb kijelölt csomagok azonosítója. A régi állapot a csomagok nevét tárolta (lastLists;
 * a v2-ben lastList); ilyenkor lastPacks null, és a nevek a legacyLastLists-ben várják, hogy a csomagok
 * betöltése után egyszer azonosítóra alakuljanak. A lastLists-et az új verzió nem írja vissza.
 * listsCache: a legutóbb letöltött lists.json. A régi `cache` mezőt (táblázat CSV / lists.txt) az új verzió
 * nem olvassa és nem írja, így egy visszalépés után a régi verzió nem próbál JSON-t lists.txt-ként értelmezni.
 * Ismeretlen vagy sérült bemenetnél alapállapot.
 */
export function normalizeState(o) {
  const base = { v: 4, mode: 'read', settings: clampSettings(null), find: clampFind(null), look: clampLook(null), typeFilter: [],
    lastPacks: [], legacyLastLists: [], hideHelp: false, tour: null, listsCache: null };
  if (!o || typeof o !== 'object') return base;
  const strs = (a) => a.filter((x) => typeof x === 'string');
  const legacy = Array.isArray(o.lastLists) ? strs(o.lastLists) : typeof o.lastList === 'string' ? [o.lastList] : [];
  const packs = Array.isArray(o.lastPacks) ? strs(o.lastPacks) : legacy.length ? null : [];
  const lc = o.listsCache;
  return {
    v: 4,
    mode: normalizeMode(o.mode),
    settings: clampSettings(o.settings),
    find: clampFind(o.find),
    look: clampLook(o.look),
    typeFilter: clampFilter(o.typeFilter),
    lastPacks: packs,
    legacyLastLists: packs === null ? legacy : [],
    hideHelp: o.hideHelp === true,
    tour: normalizeTour(o.tour),
    listsCache: lc && typeof lc === 'object' && Number.isInteger(lc.schemaVersion) && typeof lc.generatedAt === 'string'
      && typeof lc.text === 'string' && Number.isFinite(lc.fetchedAt)
      ? { schemaVersion: lc.schemaVersion, generatedAt: lc.generatedAt, fetchedAt: lc.fetchedAt, text: lc.text } : null,
  };
}

/** Számok tizedesvesszővel. */
export const fmtNum = (x) => String(x).replace('.', ',');

/**
 * A kör becsült hossza a szülői felületre: { count: '10 tétel', time: 'kb. 40 mp' }.
 * Kézi léptetésnél time = 'kézi léptetés'; 60 mp fölött percekkel („kb. 1 perc 20 mp”).
 */
export function estimate(s) {
  const count = `${s.count} kártya`;
  if (s.flashMs === 0) return { count, time: 'kézi léptetés' };
  const total = Math.round(s.count * (s.flashMs + s.gapMs) / 1000);
  const time = total < 60 ? `kb. ${total} mp`
    : `kb. ${Math.floor(total / 60)} perc${total % 60 ? ` ${total % 60} mp` : ''}`;
  return { count, time };
}

/** A Keresd meg! becslése a szülői felületre: „10 feladat · 4 kártya”. */
export const findEstimate = (f) => `${f.tasks} feladat · ${f.cards} kártya`;
