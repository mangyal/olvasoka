// Visszatérés mérése: a `practice-day` statisztikai esemény (docs/visszateres-specifikacio.md).
// Tiszta modul: a dátum- és sávszámítás itt van, a tárolást és a küldést a main.js végzi.
//
// Gyakorlónap: helyi naptári nap, amelyen a készüléken legalább egy kör végigment (bármelyik játékban).
// A készüléken csak néhány számláló van (`<storageKey>_gyakorlonapok`); a statisztikába csak sávos értékek
// mennek, azonosító, pontos dátum és pontos darabszám nem.

import { dayOf } from './exposures.js';

/** A számlálók kulcsa, a meglévő elnevezési rend szerint (pl. 'olvasoka_gyakorlonapok', devben 'olvasoka-dev_gyakorlonapok'). */
export const practiceDaysKey = (storageKey) => `${storageKey}_gyakorlonapok`;

export const VERSION = 1;
const ORIGINS = ['new', 'backfilled', 'unknown'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v) => typeof v === 'string' && DAY_RE.test(v);
const isCount = (v) => Number.isInteger(v) && v >= 0;

/**
 * @typedef {{ v: number, origin: 'new'|'backfilled'|'unknown', firstDay: string|null, lastDay: string|null,
 *   dayCount: number, lastDayRounds: number }} PracticeDays
 */

/** Tárolt számlálók, vagy null, ha hiányzik, sérült vagy ismeretlen verziójú. */
export function normalizePracticeDays(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== VERSION || !ORIGINS.includes(o.origin)) return null;
  if (!(o.firstDay === null || isDay(o.firstDay)) || !(o.lastDay === null || isDay(o.lastDay))) return null;
  if (!isCount(o.dayCount) || !isCount(o.lastDayRounds)) return null;
  return { v: VERSION, origin: o.origin, firstDay: o.firstDay, lastDay: o.lastDay, dayCount: o.dayCount, lastDayRounds: o.lastDayRounds };
}

/* ---------- naptár ---------- */

const utc = (day) => { const [y, m, d] = day.split('-').map(Number); return Date.UTC(y, m - 1, d); };

/** Naptári napok különbsége (b − a), nem 24 órás szakaszok: 23:50 → 00:10 is 1. Az óraátállítás nem zavarja. */
export const dayDiff = (a, b) => Math.round((utc(b) - utc(a)) / 86_400_000);

/** ISO 8601 hét: '2026-W48'. A hét hétfőn kezdődik; az év az, amelyikbe a hét csütörtökje esik. */
export function isoWeek(day) {
  const t = new Date(utc(day));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/* ---------- sávok (6.) ---------- */

/** Hányadik gyakorlónap (a mai is számít): 1, 2, 3, 4, 5, 6-10, 11-20, 21+ */
export const bucketDayN = (n) => (n <= 5 ? String(n) : n <= 10 ? '6-10' : n <= 20 ? '11-20' : '21+');
/** Napok az első gyakorlónap óta: 0, 1, 2-6, 7-13, 14-27, 28+ */
export const bucketSinceFirst = (d) => (d <= 1 ? String(Math.max(0, d)) : d <= 6 ? '2-6' : d <= 13 ? '7-13' : d <= 27 ? '14-27' : '28+');
/** Napok az előző gyakorlónap óta: 1, 2-3, 4-7, 8-14, 15+ */
export const bucketGap = (d) => (d <= 1 ? '1' : d <= 3 ? '2-3' : d <= 7 ? '4-7' : d <= 14 ? '8-14' : '15+');
/** Végigment körök az előző gyakorlónapon: 1, 2-3, 4-10, 11+ (0: none) */
export const bucketRounds = (n) => (n <= 0 ? 'none' : n === 1 ? '1' : n <= 3 ? '2-3' : n <= 10 ? '4-10' : '11+');

/* ---------- pótlás az első betöltéskor (5.) ---------- */

/**
 * Az első betöltéskor, amikor még nincsenek számlálók. Mindig ad állapotot (új készüléken is), így a
 * pótlás készülékenként egyszer fut: egy félbehagyott első kör utáni újratöltés nem teszi `unknown`-ná.
 * @param {{ rounds: Array<{ t0?: number, completed?: boolean }>, firstRoundSent: boolean }} o
 *   rounds: a haladásnapló körei (csak Felolvasás); firstRoundSent: az `_elsokor` jelző `sent` mezője
 * @returns {PracticeDays}
 */
export function backfillPracticeDays({ rounds, firstRoundSent }) {
  const days = (rounds || []).filter((r) => r?.completed === true && Number.isFinite(r.t0)).map((r) => dayOf(r.t0));
  if (days.length) {
    const sorted = [...new Set(days)].sort();
    const lastDay = sorted.at(-1);
    return { v: VERSION, origin: 'backfilled', firstDay: sorted[0], lastDay, dayCount: sorted.length,
      lastDayRounds: days.filter((d) => d === lastDay).length };
  }
  return { v: VERSION, origin: firstRoundSent ? 'unknown' : 'new', firstDay: null, lastDay: null, dayCount: 0, lastDayRounds: 0 };
}

/* ---------- végigment kör (4.) ---------- */

/**
 * Egy végigment kör (`round-end`, `completed: true`). Az esemény a nap első végigment körénél jön, egyébként null.
 * Ha az óra visszaállt (today < lastDay), esemény nincs: a mai nap lesz az utolsó, így a kijavított óra
 * mellett holnaptól újra rendben megy (nem hallgat el napokig).
 * @param {PracticeDays} s
 * @param {string} today  helyi naptári nap (YYYY-MM-DD)
 * @param {'read'|'find'} game
 * @returns {{ state: PracticeDays, event: Record<string, string>|null }}
 */
export function recordFinishedRound(s, today, game) {
  if (s.lastDay === today) return { state: { ...s, lastDayRounds: s.lastDayRounds + 1 }, event: null };
  if (s.lastDay !== null && today < s.lastDay) return { state: { ...s, lastDay: today, lastDayRounds: 1 }, event: null };

  const unknown = s.origin === 'unknown';
  const dayCount = s.dayCount + 1;
  // az ismeretlen előzményű készüléknek nincs első napja: kohorsza és az első nap óta eltelt idő mindig `unknown`
  const firstDay = unknown ? null : (s.firstDay ?? today);
  // ismeretlen előzménynél az első mért nap előtti szünet sem ismert
  const noPrev = unknown ? 'unknown' : null;
  const event = {
    cohort_week: firstDay ? isoWeek(firstDay) : 'unknown',
    day_n: bucketDayN(dayCount),
    days_since_first: firstDay ? bucketSinceFirst(dayDiff(firstDay, today)) : 'unknown',
    gap: s.lastDay ? bucketGap(dayDiff(s.lastDay, today)) : (noPrev ?? 'first'),
    prev_day_rounds: s.lastDay ? bucketRounds(s.lastDayRounds) : (noPrev ?? 'none'),
    game,
    origin: s.origin,
  };
  return { state: { ...s, firstDay, lastDay: today, dayCount, lastDayRounds: 1 }, event };
}
