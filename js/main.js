// Indítás és állapotváltás: ADMIN ⇄ PRACTICE → REWARD → ADMIN, Keresd meg! módban ADMIN ⇄ FIND → REWARD → ADMIN.

import { createStore } from './data/store.js';
import { createAnalytics } from './data/analytics.js';
import { fetchLists, fetchPairs, fetchProgressConfig, fetchSounds } from './data/remote.js';
import { setClasses, applyLook } from './ui/glyphs.js';
import { createProgressLog } from './data/progress-log.js';
import { resolve as resolveProgress } from './core/haladas-config.js';
import { readSnapshot, snapshotLists } from './core/snapshot.js';
import { clampSettings, clampFind, clampLook, normalizeMode, levelToDegree } from './core/settings.js';
import { clampFilter } from './core/type-filter.js';
import { buildTasks, effectiveCards } from './core/find.js';
import { clickSelect, paint, reconcile, existing, wantedSelection, namesToIds } from './core/selection.js';
import { initFont, fontLooksRight } from './font.js';
import { ENV } from './core/env.js';
import { VERSION } from './version.js';
import { createAdmin } from './ui/admin.js';
import { createPractice } from './ui/practice.js';
import { createProgressView } from './ui/haladas.js';
import { createTour } from './ui/tour.js';
import { TOUR_VERSION, normalizeTour, shouldAutoStart, fitsViewport, tourStartData, tourEndData } from './core/tour.js';
import { DEFAULTS as PROGRESS_DEFAULTS } from './core/haladas-config.js';
import { firstRoundKey, initFirstRound, firstRoundData } from './core/first-round.js';
import { practiceDaysKey, normalizePracticeDays, backfillPracticeDays, recordFinishedRound } from './core/practice-days.js';
import { dayOf } from './core/exposures.js';
import { sessionKey, normalizeSession, landingMarkerKey, landingMarker, parseIndulas, firstRoundEntry } from './core/nyitooldal.js';

// A js/nyito.js épp a nyitóoldalra irányít (docs/nyitooldal-specifikacio.md, 3.2): az app nem fut tovább, így nem
// ír tárolt adatot, nem tölti be a statisztikát és nem regisztrálja a service workert. (Az importált modulok
// betöltéskor nem csinálnak semmit.)
if (/** @type {any} */ (globalThis).__olvasokaNyito === 'redirect') await new Promise(() => {});

const $ = (id) => document.getElementById(id);
const el = new Proxy({}, { get: (c, k) => (c[k] ??= $(k)) });

// Anonim használati statisztika (docs/analitika-specifikacio.md); webhely-azonosító nélkül nem csinál semmit
const stats = createAnalytics({ websiteId: ENV.analyticsId });
let roundNo = 0;                  // a kör sorszáma az oldal betöltése óta

const store = createStore();

/* ---------- Idő az első körig (docs/kartyacsomagok-specifikacio.md, 7.) ----------
   Még az első mentés előtt kell eldönteni, van-e már Olvasóka adat a készüléken: régi felhasználótól nem
   kérünk első kört. Tárolás nélkül nincs esemény. */
const local = (fn) => { try { return fn(globalThis.localStorage); } catch { return null; } };

/* ---------- Érkezés a nyitóoldalról (docs/nyitooldal-specifikacio.md, 4.) ----------
   ?indulas=bemutato: a nyitóoldal Kipróbálom gombja. A jelző azonnal mentődik (aki a bemutató közben bezárja a lapot,
   legközelebb sem kerül vissza a nyitóoldalra), és a munkamenetbe kerül, hogy innen jött (first-round, 7.).
   ?indulas=app: a telepített app (manifest start_url). A paraméter mindkét esetben eltűnik a címből. */
const SESSION_KEY = sessionKey(ENV.storageKey);
const readSession = () => { try { return normalizeSession(JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null')); } catch { return normalizeSession(null); } };
const arrival = parseIndulas(location.search);
const fromLanding = arrival.indulas === 'bemutato';
if (fromLanding) {
  local((s) => s.setItem(landingMarkerKey(ENV.storageKey), JSON.stringify(landingMarker(Date.now()))));
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ ...readSession(), cta: true })); } catch { /* entry: direct */ }
}
if (arrival.present) history.replaceState(history.state, '', location.pathname + arrival.clean + location.hash);
const FIRST_KEY = firstRoundKey(ENV.storageKey);
const firstRound = (() => {
  const stored = local((s) => JSON.parse(s.getItem(FIRST_KEY) || 'null'));
  const legacy = Boolean(local((s) => s.getItem(ENV.storageKey) !== null || s.getItem(ENV.progressKey) !== null));
  const r = initFirstRound({ stored, legacy, storageOK: store.available, now: Date.now() });
  if (r.save && !local((s) => { s.setItem(FIRST_KEY, JSON.stringify(r.save)); return true; })) return { ...r, pending: false };
  return r;
})();
let tourOutcome = 'none';         // ebben a betöltésben: 'done' | 'skipped' | 'none'
/** A készüléken legelőször induló kör, a round-start előtt. Ha a jelző nem menthető, nem küld (különben ismétlődne). */
function trackFirstRound(game) {
  if (!firstRound.pending) return;
  firstRound.pending = false;
  const seen = local((s) => JSON.parse(s.getItem(FIRST_KEY) || 'null'))?.seen ?? Date.now();
  if (!local((s) => { s.setItem(FIRST_KEY, JSON.stringify({ seen, sent: true })); return true; })) return;
  const { entry, ms } = firstRoundEntry({ session: readSession(), now: Date.now(), sinceLoad: performance.now() });
  stats.track('first-round', firstRoundData({ ms, firstVisit: firstRound.firstVisit, entry, tour: tourOutcome, game }));
}

const saved = store.read();

const app = {
  lists: [], problems: [], selected: [], anchor: null,
  preset: [],                       // az alapból kijelölt (default) csomagok id-je (F-L1d)
  // a szülő még nem választott csomagot (az „Összes csomag” is választás): a kijelölés a default csomagokat követi, és nem mentődik (F-L1d).
  // Az üresen mentett kijelölés („Egyik sem”) újratöltéskor szintén a default csomagokat kapja (döntés 2026-11-18).
  // A régi, név szerint mentett kijelölés (lastPacks null) választásnak számít; az első betöltéskor id-re alakul.
  autoSel: saved.lastPacks !== null && saved.lastPacks.length === 0 && saved.settings.source !== 'all',
  emptied: false,                   // a szülő ebben a munkamenetben mindent kivett: frissítéskor is üres marad
  listsState: 'loading',            // 'loading' | 'ok' | 'stale' | 'error'
  loadError: '', fetchedAt: saved.listsCache?.fetchedAt || 0,
  mode: saved.mode,                 // a kiválasztott játék: 'read' | 'find'
  settings: saved.settings, find: saved.find, hideHelp: saved.hideHelp,
  lastPacks: saved.lastPacks || [],  // a szülő saját kijelölése: csomag-azonosítók (lists-json 6.2)
  look: saved.look,                 // Megjelenés (docs/megjelenes-specifikacio.md, MJ-1–MJ-3)
  typeFilter: saved.typeFilter,     // tételszűrő: a kikapcsolt típuskulcsok (SZR-6)
  // Első lépések (docs/bemutato-specifikacio.md, 5.); ha a helyi tárolás nem írható, a munkamenetből
  tour: saved.tour || readSessionTour(),
  pairs: { state: 'loading', cc: null },  // a Keresd meg! konfigurációja (parok.json); 'failed': a fül inaktív
  font: { state: 'loading', name: 'Arial' },
  // élő érték: ha egy későbbi írás bukik (pl. betelt a tárhely), a figyelmeztetés is megjelenik (F-S4)
  get storageOK() { return store.available; },
};
let listsCache = saved.listsCache;   // a legutóbb letöltött lists.json (6.1); a régi `cache` mezőt nem olvassa
/** A régi, név szerint mentett kijelölés, amíg a csomagok be nem töltődnek (6.2); utána null. */
let legacyNames = saved.lastPacks === null ? saved.legacyLastLists : null;

/** Új csomagok az appban; a régi, név szerinti kijelölés az első alkalommal id-re alakul (6.2). */
function setLists({ lists, problems, preset }) {
  app.lists = lists; app.problems = problems; app.preset = preset;
  if (legacyNames && lists.length) {
    app.lastPacks = namesToIds(legacyNames, lists);
    legacyNames = null;
  }
}

// azonnali indulás a legutóbb letöltött csomagokkal, amíg a friss megjön (az ismeretlen vagy hibás tárolt példány nem számít)
if (listsCache) {
  try { setLists(snapshotLists(readSnapshot(listsCache.text))); } catch { listsCache = null; }
}

function persist() {
  // amíg a parok.json nem jött meg (vagy hibás), a tárolt mód nem íródik felül: legközelebb újra próbálja
  const mode = app.pairs.state === 'ok' ? app.mode : saved.mode;
  // amíg a szülő nem választott csomagot, a kijelölés (és vele a tételforrás) nem mentődik: legközelebb is a default csomagok döntenek
  const sel = app.autoSel ? { lastPacks: [], settings: { ...app.settings, source: 'list' } } : { lastPacks: app.lastPacks, settings: app.settings };
  // amíg a régi, név szerinti kijelölés nem alakult id-re (nincs még betöltött csomag), a nevek megmaradnak
  const packs = legacyNames ? { lastLists: legacyNames } : { lastPacks: sel.lastPacks };
  return store.write({ v: 4, mode: normalizeMode(mode), settings: sel.settings, find: app.find, look: app.look, typeFilter: app.typeFilter, ...packs, hideHelp: app.hideHelp, tour: app.tour, listsCache });
}

/* Első lépések: ha a localStorage nem írható (pl. privát ablak), a sessionStorage-ba kerül, hogy a
   munkameneten belül ne jöjjön újra (5.). Élesben 'olvasoka_tour', devben 'olvasoka-dev_tour'. */
function readSessionTour() {
  try { return normalizeTour(JSON.parse(sessionStorage.getItem(`${ENV.storageKey}_tour`) || 'null')); } catch { return null; }
}
let tourVia = null;               // a futó bemutató indulási helye; a tour-end ezt küldi, nem a tárolásból olvas (3.1)
function trackTourStart(via) {
  tourVia = via;
  stats.track('tour-start', tourStartData(via, performance.now()));
}
function saveTour(how, step) {
  tourOutcome = how;
  stats.track('tour-end', tourEndData(how, step, tourVia));
  storeTour(how);
}
function storeTour(how) {
  app.tour = { v: TOUR_VERSION, how, at: Date.now() };
  if (persist()) return;
  try { sessionStorage.setItem(`${ENV.storageKey}_tour`, JSON.stringify(app.tour)); } catch { /* memóriában marad */ }
}
/** A kijelölés kulcsai: a csomagok id-je, megjelenési sorrendben (lists-json 6.2). */
const listKeys = () => app.lists.map((l) => l.id);

/* A látható pipák (app.selected) és a szülő saját kijelölése (app.lastPacks) a „Kijelölt csomagok” forrásnál
   ugyanaz. „Összes csomag” forrásnál minden csomag pipás, a saját kijelölés viszont nem változik: a kapcsolóval
   visszaváltva az jön vissza (docs/kartyacsomagok-specifikacio.md, 3.1). */
const isAll = () => app.settings.source === 'all';
function setSelection(sel) {
  app.selected = sel;
  if (!listKeys().includes(app.anchor)) app.anchor = null;
  // Összesnél, és amíg nincs betöltött csomag, a saját kijelölés nem változik
  if (isAll() || !app.lists.length) return;
  const set = new Set(sel);
  app.lastPacks = app.lists.filter((l) => set.has(l.id)).map((l) => l.id);
}

function pickSelected() {
  const keys = listKeys();
  // „Összes csomag” módban egy újonnan megjelent csomag is bekerül; mentett kijelölés nélkül a táblázat jelölői (F-L1d)
  if (isAll()) { setSelection(keys); return; }
  if (app.emptied) { setSelection([]); return; }
  const want = wantedSelection(app.autoSel
    ? { source: 'list', selected: [], last: [], preset: app.preset, keys }
    : { source: 'list', selected: app.selected, last: app.lastPacks, preset: app.preset, keys });
  setSelection(reconcile(want, keys));
}

/** A szülő saját kijelölése (kattintás, végighúzás, Egyik sem): Összesből Kijelöltre vált. */
function choose(sel, anchor = app.anchor) {
  app.autoSel = false;
  if (isAll()) app.settings = { ...app.settings, source: 'list' };
  app.anchor = anchor;
  setSelection(sel);
  app.emptied = !sel.length;
  persist(); admin.render();
}

// Haladás: a gyakorlás naplója a szülő eszközén (docs/haladas-specifikacio.md). Ha a tárolás nem
// elérhető, memóriában fut; a gyakorlást semmi nem akasztja meg.
const progress = createProgressLog({ key: ENV.progressKey, config: resolveProgress(null, { skipDayRules: ENV.skipDayRules }) });

/* ---------- Visszatérés mérése (docs/visszateres-specifikacio.md) ----------
   A gyakorlónapok számlálói a készüléken. Ha még nincsenek, a haladásnaplóból pótlódnak, és új készüléken
   is azonnal létrejönnek (így a pótlás készülékenként egyszer fut). Ha a napló most nem olvasható (pl.
   ismeretlen verzió egy visszaállítás után), a pótlás a következő betöltésre marad. */
const PD_KEY = practiceDaysKey(ENV.storageKey);
if (store.available && progress.available && !local((s) => normalizePracticeDays(JSON.parse(s.getItem(PD_KEY) || 'null')))) {
  const firstRoundSent = local((s) => JSON.parse(s.getItem(FIRST_KEY) || 'null'))?.sent === true;
  const init = backfillPracticeDays({ rounds: progress.root.rounds, firstRoundSent });
  local((s) => s.setItem(PD_KEY, JSON.stringify(init)));
}
/** Végigment kör, a round-end előtt. Mindig frissen olvas (több lap), és csak sikeres mentés után küld (különben ismétlődne). */
function trackPracticeDay(game) {
  const state = local((s) => normalizePracticeDays(JSON.parse(s.getItem(PD_KEY) || 'null')));
  if (!state) return;
  const r = recordFinishedRound(state, dayOf(Date.now()), game);
  if (!local((s) => { s.setItem(PD_KEY, JSON.stringify(r.state)); return true; })) return;
  if (r.event) stats.track('practice-day', r.event);
}

/** A kör csomagjai: „Összes csomag” módban mind, különben a kijelöltek (megjelenési sorrendben). */
const roundPacks = () => (app.settings.source === 'all' ? app.lists : app.lists.filter((l) => app.lastPacks.includes(l.id)));

const practice = createPractice(el, {
  onExit: () => { el.admin.hidden = false; admin.render(); },
  progress,
  onRoundEnd: ({ game, completed }) => {
    if (completed) trackPracticeDay(game);
    stats.track('round-end', { game, round: roundNo, completed });
  },
  onReward: (name) => stats.track('reward-pick', { reward: name, round: roundNo }),
});

/** A kör indulása a statisztikába: csak a játék és a beállítások, tétel soha. */
function trackRoundStart(game, cards) {
  roundNo += 1;
  const all = app.settings.source === 'all';
  const names = roundPacks().map((l) => l.name);
  // colorMode, markMode: a Megjelenés; filtered: a tételszűrő kizárt-e tételt (N-3); a játék a `game` mezőben
  const base = { game, round: roundNo, lists: all ? '(összes lista)' : names.join(' | '), listCount: names.length,
    colorMode: app.look.color, markMode: app.look.mark, filtered: admin.roundFiltered() };
  stats.track('round-start', game === 'find'
    ? { ...base, cards, tasks: app.find.tasks, level: app.find.level }
    : { ...base, count: app.settings.count, flashMs: app.settings.flashMs, mixed: app.settings.mixed });
}

/* ---------- Haladás nézet (8.1): #haladas, #haladas/csoport/<csoport>, #haladas/tetel/<tételkulcs> ---------- */
// A hash miatt a rendszer vissza gombja és gesztusa is működik. Gyakorlás közben nem érhető el.
// A tétel részleteinél a history.state `from` mezője mondja meg, honnan jött (újratöltés után is megmarad).
const GROUP_IDS = ['fluent', 'unsure', 'practice', 'lowdata'];
function parseRoute(hash) {
  if (hash === '#haladas') return { view: 'overview' };
  const g = /^#haladas\/csoport\/(.*)$/.exec(hash);
  if (g) return GROUP_IDS.includes(g[1]) ? { view: 'group', group: g[1] } : { view: 'overview', redirect: '#haladas' };
  const m = /^#haladas\/tetel\/(.+)$/.exec(hash);
  if (m) {
    const from = typeof history.state?.from === 'string' && history.state.from.startsWith('#haladas/csoport/') ? history.state.from : '#haladas';
    try { return { view: 'item', item: decodeURIComponent(m[1]), from }; } catch { return { view: 'overview', redirect: '#haladas' }; }
  }
  return null;
}
const trail = [];                 // a munkamenetben bejárt címek: a „Vissza” a böngésző előzményét használja, ha lehet
const plainUrl = () => location.pathname + location.search;
let goingBack = false;            // a „Vissza” link vagy az Esc előzmény nélkül (újratöltés után) is visszalépés
function back(target) {
  if (trail.length > 1 && trail.at(-2) === target) { history.back(); return; }
  goingBack = true;
  history.replaceState(null, '', target || plainUrl());
  route();
}
const progressView = createProgressView(el.haladas, {
  data: () => ({
    daily: progress.root.daily.filter((d) => d.child === progress.root.child),
    lists: app.lists, cfg: progress.config, now: Date.now(), available: progress.available,
  }),
  back,
  open(hash, from) { history.pushState({ from }, '', hash); route(); },
});
function route() {
  const hash = location.hash;
  let restore = goingBack;
  goingBack = false;
  if (trail.at(-2) === hash) { trail.pop(); restore = true; } else if (trail.at(-1) !== hash) trail.push(hash);
  const r = parseRoute(hash);
  if (r && practice.active) { history.replaceState(null, '', plainUrl()); trail.pop(); return; }
  if (r?.redirect) { history.replaceState(null, '', r.redirect); trail.pop(); route(); return; }
  if (r) {
    if (el.haladas.hidden) stats.track('progress-open');
    el.admin.hidden = true; el.haladas.hidden = false;
    progressView.show(r, { restore });
  } else if (!el.haladas.hidden) {
    el.haladas.hidden = true; el.admin.hidden = false;
    admin.render();
    el.progressBtn.focus({ preventScroll: true });
  }
}
addEventListener('hashchange', route);
el.progressBtn.addEventListener('click', () => { if (!practice.active) location.hash = '#haladas'; });

const admin = createAdmin(el, app, {
  // kattintás egy csomagra: a pipáját váltja; range (Shift): tartomány az előző kattintott sortól. Visszaadja az új állapotot.
  select(id, { range = false } = {}) {
    const r = clickSelect(app.selected, id, { range, anchor: app.anchor, keys: listKeys() });
    choose(r.sel, r.anchor);
    return r.on;
  },
  // egérrel végighúzva: a sor az első sor új állapotát kapja
  paint(id, on) {
    const k = id;
    if (app.selected.includes(k) === on && !isAll()) return;
    choose(paint(app.selected, [k], on, listKeys()));
  },
  // „Egyik sem”
  selectNone() { choose([], null); },
  mode(m) {
    app.mode = normalizeMode(m, app.pairs.state === 'failed' ? ['read'] : undefined);
    persist(); admin.render();
  },
  find(patch) {
    app.find = clampFind({ ...app.find, ...patch });
    persist(); admin.render();
  },
  // Megjelenés: mindkét játékra és az előnézetre érvényes, megmarad (MJ-3)
  look(patch) {
    app.look = clampLook({ ...app.look, ...patch });
    applyLook(app.look);
    persist(); admin.render();
  },
  // tételszűrő: mindkét játékra érvényes, megmarad (SZR-5, SZR-6)
  typeFilter(off) {
    app.typeFilter = clampFilter(off);
    persist(); admin.render();
  },
  setting(patch) {
    app.settings = clampSettings({ ...app.settings, ...patch });
    if ('source' in patch) {
      app.autoSel = false;
      // Összes: minden pipás; Kijelölt: a szülő legutóbbi saját kijelölése (lehet üres is)
      const keys = listKeys();
      setSelection(isAll() ? keys : existing(app.lastPacks, keys));
      app.emptied = !app.selected.length;
    }
    persist(); admin.render();
  },
  refresh,
  start(ev) {
    // modális ablak (súgó, betűteszt, alsó lap) alatt nem indul; a nem modális súgó-popover bezárul
    if (practice.active || !admin.canStart() || document.querySelector('dialog:modal')) return;
    tour.gameStarted();               // a bemutató közben indított játék = Kész (4.2)
    admin.closeHow();
    el.admin.hidden = true;
    if (app.mode === 'find') {
      // F-K1, F-K10: minden feladat a kör indulásakor készül; telefonon legfeljebb 6 kártya
      const cards = effectiveCards(app.find.cards, innerWidth, innerHeight);
      const cc = app.pairs.cc;
      const tasks = buildTasks(admin.roundItems(), { cards, tasks: app.find.tasks, level: levelToDegree(app.find.level, cc.levels) }, cc);
      trackFirstRound('find');
      trackRoundStart('find', cards);   // a ténylegesen mutatott kártyaszám (telefonon legfeljebb 6)
      practice.startFind(tasks, cards, ev, { marks: admin.roundMarks() });
      return;
    }
    trackFirstRound('read');
    trackRoundStart('read');
    practice.start(admin.roundItems(), app.settings, ev, { packs: roundPacks().map((l) => ({ id: l.id, name: l.name })), undoMs: progress.config.szures.javitott_melle_ms,
      marks: admin.roundMarks(), look: app.look });
  },
  fontTest() {
    const ok = fontLooksRight(app.font);
    el.fontResult.textContent = ok
      ? (app.font.name === 'Arial'
        ? '✓ Rendben – az Arial betűtípus jelenik meg.'
        : '✓ Rendben – az Arimo látszik, ami az Arial pontos megfelelője (ezen a gépen nincs Arial).')
      : app.font.state === 'loading' ? 'A betűtípus még töltődik…' : '✕ Nem az Arial látszik – a gyerek nem a tanult betűalakokat fogja látni (pl. ő, ű)!';
    el.fontResult.className = ok ? '' : 'err';
    // a Súgó ablakból nyílik: előbb az zárul be, a két ablak nem nyílik egymásra
    if (el.dlgHelp.open) el.dlgHelp.close();
    el.dlgFont.showModal();
  },
});

async function refresh() {
  app.listsState = 'loading'; admin.render();
  try {
    const r = await fetchLists();
    setLists(r); app.loadError = '';
    app.listsState = 'ok'; app.fetchedAt = Date.now();
    // a friss snapshot lép a tárolt helyére (6.1)
    listsCache = { schemaVersion: r.snapshot.schemaVersion, generatedAt: r.snapshot.generatedAt, fetchedAt: app.fetchedAt, text: r.text };
    persist();
    if (app.lists.length) progress.syncLists(app.lists);
    progressView.refresh();
  } catch (e) {
    app.loadError = e.message;
    app.listsState = app.lists.length ? 'stale' : 'error';
  }
  pickSelected();
  admin.render();
  if (app.lists.length) listsReady();
}

/* ---------- Keresd meg! konfiguráció (parok.json) ---------- */
// Hibás vagy betölthetetlen konfigurációval a Keresd meg! fül inaktív, a Felolvasás érintetlen.
async function loadPairs() {
  try {
    app.pairs = { state: 'ok', cc: await fetchPairs() };
  } catch (e) {
    console.warn('Keresd meg!: a parok.json nem használható.', e.message);
    app.pairs = { state: 'failed', cc: null };
    app.mode = 'read';
  }
  if (!practice.active) admin.render();
}

/* ---------- Betűszínezés (hangok.json) ---------- */
// Hiányzó vagy hibás fájlnál a beépített besorolás marad (D-5), a konzolra figyelmeztet.
async function loadSounds() {
  try {
    setClasses(await fetchSounds());
    if (!practice.active) admin.render(true);
  } catch (e) {
    console.warn('Megjelenés: a hangok.json nem használható, a beépített besorolással színez.', e.message);
  }
}

/* ---------- Haladás küszöbei (haladas.json) ---------- */
// Hiányzó vagy hibás fájlnál a beépített alapértékekkel fut, és a konzolra figyelmeztet (7.8).
async function loadProgressConfig() {
  try {
    const cfg = await fetchProgressConfig();
    progress.setConfig(resolveProgress(cfg, { skipDayRules: ENV.skipDayRules }));
    // a bemutató a beállított napszámot mondja, a teszteléshez való napszabály-kapcsolótól függetlenül
    tourDays = resolveProgress(cfg).allapot.min_nap;
    tour.refresh();
  } catch (e) {
    console.warn('Haladás: a haladas.json nem használható, az alapértékekkel fut.', e.message);
  }
}

/* ---------- billentyűk ---------- */
document.addEventListener('keydown', (e) => {
  if (practice.active) { practice.key(e); return; }
  if (!el.haladas.hidden) { progressView.key(e); return; }
  if (tour.key(e)) return;
  if (admin.key(e)) return;
  if ((e.ctrlKey || e.metaKey) && (e.code === 'Enter' || e.code === 'NumpadEnter')) {
    e.preventDefault();
    if (!e.repeat) el.startBtn.click();
  }
}, true);

document.querySelectorAll('dialog [data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
// súgó: a fejlécből bármikor; a nyitóoldal gombjával érkezve helyette az Első lépések bemutató (docs/nyitooldal-specifikacio.md, 4.)
el.helpBtn.addEventListener('click', () => el.dlgHelp.showModal());
// a Betűteszt gombja a (már bezárt) Súgó ablakban van, ezért bezáráskor a fejléc Súgó gombja kapja a fókuszt
el.dlgFont.addEventListener('close', () => el.helpBtn.focus({ preventScroll: true }));

/* ---------- Első lépések (bemutató) ---------- */
let tourDays = PROGRESS_DEFAULTS.allapot.min_nap;
const tour = createTour(el, { minDays: () => tourDays, onStart: trackTourStart, onEnd: saveTour });
// „Bemutató újra” a Súgóban: az 1. lépéstől; a végén a tárolt állapot felülíródik (4.5)
el.tourAgain.addEventListener('click', () => { el.dlgHelp.close(); tour.start('help'); });

// Magától csak a nyitóoldal gombjával érkezve indul, üdvözlő ablak nélkül (docs/nyitooldal-specifikacio.md, 4.), ha még
// nem látta (4.1): a listák betöltődtek (első renderelés listákkal) vagy 3 mp eltelt, és az ablak elég nagy.
let listsReady;
const listsLoaded = new Promise((r) => { listsReady = r; setTimeout(r, 3000); });
function autoStartTour() {
  if (!fromLanding) return;
  if (!shouldAutoStart({ tour: app.tour, hideHelp: app.hideHelp, hash: location.hash })) return;
  if (app.lists.length) listsReady();
  listsLoaded.then(() => new Promise((ok) => {
    const check = () => { if (fitsViewport(innerWidth, innerHeight)) { removeEventListener('resize', check); ok(); } };
    addEventListener('resize', check);
    check();
  })).then(() => {
    // közben elindított játék vagy Súgóból indított bemutató: nem indul újra
    if (!practice.active && !tour.active && !app.tour) tour.start('landing');
  });
}

/* ---------- verzió és környezet ---------- */
// a fejlécben a verzió; a dev környezet feltűnő jelzést kap, hogy ne lehessen összetéveszteni
el.appVersion.textContent = `v${VERSION}`;
if (ENV.env === 'dev') {
  document.documentElement.dataset.env = 'dev';
  document.title = 'Olvasóka DEV';
  el.appVersion.textContent = `DEV · v${VERSION}`;
}

/* ---------- indulás ---------- */
applyLook(app.look);
pickSelected();
admin.render();
route();                          // ha a cím #haladas…, rögtön a Haladás nézet
autoStartTour();
initFont((late) => { app.font = late; if (!practice.active) admin.render(); })
  .then((f) => { app.font = f; if (!practice.active) admin.render(); });
refresh();
loadPairs();
loadSounds();
loadProgressConfig();

// PWA: offline indulás (sw.js). Csak https-en vagy localhoston; hiba esetén a program ugyanúgy fut.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
