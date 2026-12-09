// Átirányítás a nyitóoldalra (docs/nyitooldal-specifikacio.md, 3.). Nem modul: szinkron fut a <head> elején,
// a js/main.js előtt, így az app felülete nem villan fel. Ha átirányít, jelzi a main.js-nek, hogy ne fusson tovább
// (ne írjon tárolt adatot, ne töltse be a statisztikát, ne regisztrálja a service workert).
//
// Átirányít, ha mind igaz (3.1):
//   1. a címben nincs ?keresés és #hash rész (az útvonal nem számít: ez a szkript csak az app index.html-jében van);
//   2. az app nem telepítve fut (display-mode standalone / fullscreen, iOS-en navigator.standalone);
//   3. a localStorage olvasható és írható;
//   4. ezen a böngészőn a szülő még nem járt az appban: nincs nyitóoldal-jelző, tárolt állapot, munkamenetben
//      tárolt bemutató és haladásnapló.
//
// A környezet és a kulcsok neve a js/core/env.js és a js/core/nyitooldal.js szerint (modult itt nem lehet
// importálni); a test/nyito.test.js ellenőrzi, hogy egyeznek.

(function (g) {
  'use strict';

  /** A környezet tárolási nevei a címből (js/core/env.js envFrom, envConfig). */
  function keysFor(loc) {
    var path = (loc && loc.pathname) || '/';
    var host = (loc && loc.hostname) || '';
    var dev = /\/dev\//.test(path) || host === 'localhost' || host === '127.0.0.1';
    var sk = dev ? 'olvasoka-dev' : 'olvasoka';
    return {
      state: sk,                       // az app tárolt állapota (beállítás, csomagkijelölés, bemutató)
      marker: sk + '_nyitooldal',      // a nyitóoldal jelzője (3.3)
      tour: sk + '_tour',              // a munkamenetben tárolt bemutató (sessionStorage)
      progress: sk + '.haladas',       // a haladás naplója
      session: sk + '_nyito',          // a munkamenet-jelző (sessionStorage)
    };
  }

  /**
   * A döntés (3.1), tiszta függvény.
   * @param {{ search: string, hash: string, installed: boolean, storageOK: boolean,
   *   has: { marker: boolean, state: boolean, tour: boolean, progress: boolean } }} o
   */
  function decide(o) {
    if (o.search || o.hash) return false;
    if (o.installed) return false;
    if (!o.storageOK) return false;
    var h = o.has || {};
    return !(h.marker || h.state || h.tour || h.progress);
  }

  /** A localStorage olvasható és írható-e (mint a js/data/store.js). */
  function storageOK(w) {
    try {
      var k = '__olvasoka_probe';
      w.localStorage.setItem(k, '1');
      w.localStorage.removeItem(k);
      return true;
    } catch { return false; }
  }

  function installed(w) {
    try {
      if (w.navigator && w.navigator.standalone === true) return true;
      var mm = w.matchMedia;
      return Boolean(mm && (mm('(display-mode: standalone)').matches || mm('(display-mode: fullscreen)').matches));
    } catch { return false; }
  }

  function has(store, key) {
    try { return store.getItem(key) !== null; } catch { return false; }
  }

  /** Eldönti és végrehajtja; visszaadja, hogy átirányított-e. */
  function run(w) {
    var loc = w.location;
    var k = keysFor(loc);
    var ok = storageOK(w);
    var go = decide({
      search: loc.search, hash: loc.hash, installed: installed(w), storageOK: ok,
      has: ok ? {
        marker: has(w.localStorage, k.marker),
        state: has(w.localStorage, k.state),
        progress: has(w.localStorage, k.progress),
        tour: w.sessionStorage ? has(w.sessionStorage, k.tour) : false,
      } : {},
    });
    if (!go) return false;
    w.__olvasokaNyito = 'redirect';
    try { w.sessionStorage.setItem(k.session, JSON.stringify({ redirected: true })); } catch { /* statisztika nélkül */ }
    // replace: a Vissza gomb ne vigyen újra átirányító oldalra (3.2)
    loc.replace('bemutatkozas/');
    return true;
  }

  g.OlvasokaNyito = { keysFor: keysFor, decide: decide, run: run };
  run(g);
})(globalThis);
