// Visszatérés mérése (docs/visszateres-specifikacio.md): gyakorlónapok, pótlás, sávok, a practice-day esemény.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  practiceDaysKey, normalizePracticeDays, dayDiff, isoWeek, bucketDayN, bucketSinceFirst, bucketGap, bucketRounds,
  backfillPracticeDays, recordFinishedRound,
} from '../js/core/practice-days.js';
import { dayOf } from '../js/core/exposures.js';

const fresh = (origin = 'new') => backfillPracticeDays({ rounds: [], firstRoundSent: origin === 'unknown' });
/** Helyi időpont (ms) a böngésző időzónájában, mint a naplóban. */
const at = (y, m, d, h = 10, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const round = (t0, completed = true) => ({ t0, completed });
/** Egymás utáni végigment körök; visszaadja a végső állapotot és a kiment eseményeket. */
function play(state, steps) {
  const events = [];
  for (const [day, game = 'read'] of steps) {
    const r = recordFinishedRound(state, day, game);
    state = r.state;
    if (r.event) events.push(r.event);
  }
  return { state, events };
}

test('gyakorlónap: a kulcs a meglévő elnevezési rendhez igazodik', () => {
  assert.equal(practiceDaysKey('olvasoka'), 'olvasoka_gyakorlonapok');
  assert.equal(practiceDaysKey('olvasoka-dev'), 'olvasoka-dev_gyakorlonapok');
});

test('gyakorlónap (1): új készülék, első végigment kör', () => {
  const { state, events } = play(fresh(), [['2026-12-08']]);
  assert.deepEqual(events, [{ cohort_week: '2026-W50', day_n: '1', days_since_first: '0', gap: 'first', prev_day_rounds: 'none', game: 'read', origin: 'new' }]);
  assert.deepEqual(state, { v: 1, origin: 'new', firstDay: '2026-12-08', lastDay: '2026-12-08', dayCount: 1, lastDayRounds: 1 });
});

test('gyakorlónap (2, 3): ugyanazon a napon nincs új esemény; másnap day_n=2, gap=1, prev_day_rounds=4-10', () => {
  const same = Array(6).fill(['2026-12-08']);
  const a = play(fresh(), same);
  assert.equal(a.events.length, 1);
  assert.equal(a.state.lastDayRounds, 6);
  const b = play(a.state, [['2026-12-09']]);
  assert.deepEqual(b.events[0], { cohort_week: '2026-W50', day_n: '2', days_since_first: '1', gap: '1', prev_day_rounds: '4-10', game: 'read', origin: 'new' });
});

test('gyakorlónap (4): 9 nap szünet: gap=8-14, days_since_first a naptári különbség', () => {
  const { events } = play(fresh(), [['2026-12-01'], ['2026-12-02'], ['2026-12-11']]);
  assert.equal(events[2].gap, '8-14');
  assert.equal(events[2].days_since_first, '7-13');   // 10 nap
  assert.equal(events[2].day_n, '3');
});

test('gyakorlónap (5, 5a): pótlás a naplóból, csak a végigment körök napjai', () => {
  const rounds = [
    round(at(2026, 11, 23)), round(at(2026, 11, 23, 18)), round(at(2026, 11, 25)), round(at(2026, 11, 30)),
    round(at(2026, 12, 3, 9)), round(at(2026, 12, 3, 11)), round(at(2026, 12, 3, 12)),
    round(at(2026, 11, 20), false), round(at(2026, 12, 5), false),            // félbehagyott: nem számít
  ];
  const s = backfillPracticeDays({ rounds, firstRoundSent: true });
  assert.deepEqual(s, { v: 1, origin: 'backfilled', firstDay: '2026-11-23', lastDay: '2026-12-03', dayCount: 4, lastDayRounds: 3 });
  const { events } = play(s, [['2026-12-08']]);
  assert.deepEqual(events[0], { cohort_week: '2026-W48', day_n: '5', days_since_first: '14-27', gap: '4-7', prev_day_rounds: '2-3', game: 'read', origin: 'backfilled' });
});

test('gyakorlónap (6): ha csak ma volt végigment kör, ma nem megy esemény', () => {
  const today = dayOf(at(2026, 12, 8));
  const s = backfillPracticeDays({ rounds: [round(at(2026, 12, 8, 8)), round(at(2026, 12, 8, 9))], firstRoundSent: true });
  assert.equal(s.lastDay, today);
  const r = recordFinishedRound(s, today, 'read');
  assert.equal(r.event, null);
  assert.equal(r.state.lastDayRounds, 3);
});

test('gyakorlónap (7): elküldött első kör, de nincs végigment kör a naplóban: origin=unknown', () => {
  const s = fresh('unknown');
  assert.deepEqual(s, { v: 1, origin: 'unknown', firstDay: null, lastDay: null, dayCount: 0, lastDayRounds: 0 });
  const { state, events } = play(s, [['2026-12-08', 'find'], ['2026-12-08'], ['2026-12-10']]);
  assert.deepEqual(events[0], { cohort_week: 'unknown', day_n: '1', days_since_first: 'unknown', gap: 'unknown', prev_day_rounds: 'unknown', game: 'find', origin: 'unknown' });
  // az első nap ismeretlen marad, a többi a kiadástól számol
  assert.deepEqual(events[1], { cohort_week: 'unknown', day_n: '2', days_since_first: 'unknown', gap: '2-3', prev_day_rounds: '2-3', game: 'read', origin: 'unknown' });
  assert.equal(state.firstDay, null);
});

test('gyakorlónap: semmi előzmény (első kör még nem ment el): origin=new', () => {
  assert.equal(backfillPracticeDays({ rounds: [round(at(2026, 12, 1), false)], firstRoundSent: false }).origin, 'new');
  assert.equal(backfillPracticeDays({ rounds: undefined, firstRoundSent: false }).origin, 'new');
});

test('gyakorlónap (8, 8a): 23:59 és 00:01 két nap, gap=1; a nap a kör végének napja (a hívó adja)', () => {
  assert.equal(dayDiff(dayOf(at(2026, 12, 8, 23, 59)), dayOf(at(2026, 12, 9, 0, 1))), 1);
  const { events } = play(fresh(), [[dayOf(at(2026, 12, 8, 23, 59))], [dayOf(at(2026, 12, 9, 0, 1))]]);
  assert.equal(events.length, 2);
  assert.equal(events[1].gap, '1');
});

test('gyakorlónap (9): visszaállított óra: nincs esemény, nincs hiba; a kijavított óra mellett másnap újra megy', () => {
  const a = play(fresh(), [['2026-12-08']]);
  const back = recordFinishedRound(a.state, '2026-12-07', 'read');
  assert.equal(back.event, null);
  assert.equal(back.state.lastDay, '2026-12-07');
  assert.equal(back.state.dayCount, 1);
  // előre állított, majd kijavított óra: nem hallgat el a jövőbeli napig
  const future = play(fresh(), [['2027-06-01']]).state;
  const fixed = play(future, [['2026-12-08'], ['2026-12-09']]);
  assert.equal(fixed.events.length, 1);
  assert.equal(fixed.events[0].day_n, '2');
});

test('gyakorlónap (11): Keresd meg! a nap első végigment köre: game=find', () => {
  assert.equal(play(fresh(), [['2026-12-08', 'find']]).events[0].game, 'find');
});

test('gyakorlónap: az esemény minden értéke szöveg, és csak a megengedett mezők', () => {
  const { events } = play(fresh(), [['2026-12-08'], ['2026-12-20']]);
  for (const e of events) {
    assert.deepEqual(Object.keys(e).sort(), ['cohort_week', 'day_n', 'days_since_first', 'game', 'gap', 'origin', 'prev_day_rounds']);
    for (const v of Object.values(e)) assert.equal(typeof v, 'string');
  }
});

test('gyakorlónap (12): ISO hét az évhatáron', () => {
  assert.equal(isoWeek('2026-12-31'), '2026-W53');
  assert.equal(isoWeek('2027-01-01'), '2026-W53');
  assert.equal(isoWeek('2027-01-03'), '2026-W53');
  assert.equal(isoWeek('2027-01-04'), '2027-W01');
  assert.equal(isoWeek('2025-12-29'), '2026-W01');
  assert.equal(isoWeek('2026-11-23'), '2026-W48');
});

test('gyakorlónap (12): naptári különbség, óraátállításon át is', () => {
  assert.equal(dayDiff('2026-03-28', '2026-03-30'), 2);   // tavaszi óraátállítás
  assert.equal(dayDiff('2026-10-24', '2026-10-26'), 2);   // őszi
  assert.equal(dayDiff('2026-12-31', '2027-01-01'), 1);
});

test('gyakorlónap (12): sávhatárok', () => {
  const t = (f, pairs) => { for (const [n, want] of pairs) assert.equal(f(n), want, `${f.name}(${n})`); };
  t(bucketDayN, [[1, '1'], [5, '5'], [6, '6-10'], [10, '6-10'], [11, '11-20'], [20, '11-20'], [21, '21+'], [400, '21+']]);
  t(bucketSinceFirst, [[0, '0'], [1, '1'], [2, '2-6'], [6, '2-6'], [7, '7-13'], [13, '7-13'], [14, '14-27'], [27, '14-27'], [28, '28+']]);
  t(bucketGap, [[1, '1'], [2, '2-3'], [3, '2-3'], [4, '4-7'], [7, '4-7'], [8, '8-14'], [14, '8-14'], [15, '15+']]);
  t(bucketRounds, [[0, 'none'], [1, '1'], [2, '2-3'], [3, '2-3'], [4, '4-10'], [10, '4-10'], [11, '11+']]);
});

test('gyakorlónap: sérült vagy ismeretlen tárolt állapot újnak számít (újra pótlódik)', () => {
  const ok = { v: 1, origin: 'new', firstDay: '2026-12-08', lastDay: '2026-12-08', dayCount: 1, lastDayRounds: 2 };
  assert.deepEqual(normalizePracticeDays(ok), ok);
  for (const bad of [null, 'x', [], { ...ok, v: 2 }, { ...ok, origin: 'x' }, { ...ok, lastDay: '12/08' }, { ...ok, dayCount: -1 }, { ...ok, lastDayRounds: 1.5 }]) {
    assert.equal(normalizePracticeDays(bad), null, JSON.stringify(bad));
  }
});

test('gyakorlónap: a főprogram a round-end előtt küldi, csak végigment körnél, mentés után', () => {
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  const hook = main.slice(main.indexOf('onRoundEnd:'), main.indexOf('onReward:'));
  assert.ok(hook.indexOf('if (completed) trackPracticeDay(game)') >= 0, 'csak completed: true');
  assert.ok(hook.indexOf('trackPracticeDay(') < hook.indexOf("stats.track('round-end'"), 'practice-day a round-end előtt');
  const fn = main.slice(main.indexOf('function trackPracticeDay('));
  assert.ok(fn.indexOf('setItem(PD_KEY') < fn.indexOf("stats.track('practice-day'"), 'előbb mentés, aztán küldés');
  // a pótlás a haladásnapló betöltése után fut
  assert.ok(main.indexOf('createProgressLog({') < main.indexOf('backfillPracticeDays({'));
});
