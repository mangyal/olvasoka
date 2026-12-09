// A nyitóoldal (bemutatkozas/) szkriptje, docs/nyitooldal-specifikacio.md. Az app JavaScriptjét nem tölti be.
//
// - statisztika (7.): landing-view a betöltéskor (redirected: az appból irányítottuk át), landing-cta a Kipróbálom
//   gomboknál (place: header / hero / footer). Ugyanaz a webhely-azonosító, mint az appé; devben nincs küldés.
// - a betöltés ideje a munkamenetbe kerül: az app ettől méri az első körig eltelt időt, ha a gombbal érkezik.
// - devben a DEV jelzés, mint az appban.
// A gomb maga sima link (../?indulas=bemutato): szkript nélkül is működik.

import { createAnalytics } from './data/analytics.js';
import { ENV } from './core/env.js';
import { sessionKey, landingVisit, CTA_PLACES } from './core/nyitooldal.js';

const stats = createAnalytics({ websiteId: ENV.analyticsId });
const KEY = sessionKey(ENV.storageKey);

let stored = null;
try { stored = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { /* tárolás nélkül: nem átirányítás */ }
const visit = landingVisit(stored, Date.now());
try { sessionStorage.setItem(KEY, JSON.stringify(visit.save)); } catch { /* az első kör ideje az app betöltésétől számít */ }
stats.track('landing-view', visit.view);

for (const a of document.querySelectorAll('a[data-place]')) {
  const place = /** @type {HTMLElement} */ (a).dataset.place;
  if (!CTA_PLACES.includes(place)) continue;
  // az Umami keepalive kéréssel küld, így a navigáció nem vágja el
  a.addEventListener('click', () => stats.track('landing-cta', { place }));
}

if (ENV.env === 'dev') {
  document.documentElement.dataset.env = 'dev';
  document.title = document.title.replace(/^Olvasóka/, 'Olvasóka DEV');
  document.getElementById('lpEnv')?.removeAttribute('hidden');
}
