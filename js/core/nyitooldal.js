// Nyitóoldal és belépési útvonal: a DOM nélküli rész (docs/nyitooldal-specifikacio.md).
// A munkamenet jelzője a sessionStorage-ban: `<storageKey>_nyito` = { redirected, at, cta }
//   redirected: az app ebben a lapban épp átirányított a nyitóoldalra (js/nyito.js írja, a nyitóoldal olvassa és törli)
//   at: a nyitóoldal legutóbbi betöltésének ideje (Date.now()), az első körig mért időhöz (7.)
//   cta: ebben a munkamenetben a nyitóoldal Kipróbálom gombjával érkezett az appba (az app írja, 4.)

/** A munkamenet-jelző kulcsa, pl. 'olvasoka_nyito', devben 'olvasoka-dev_nyito'. */
export const sessionKey = (storageKey) => `${storageKey}_nyito`;

/** A tárolt jelző: { redirected: boolean, at: number|null, cta: boolean }. Hibás érték: üres jelző. */
export function normalizeSession(o) {
  const ok = Boolean(o) && typeof o === 'object' && !Array.isArray(o);
  return {
    redirected: ok && o.redirected === true,
    at: ok && Number.isFinite(o.at) ? o.at : null,
    cta: ok && o.cta === true,
  };
}

/**
 * A nyitóoldal betöltésekor: a landing-view adata és a mentendő jelző. Az átirányítás jelzője egyszer számít,
 * az újratöltés már nem átirányítás.
 * @returns {{ view: { redirected: boolean }, save: { redirected: false, at: number, cta: boolean } }}
 */
export function landingVisit(stored, now) {
  const s = normalizeSession(stored);
  return { view: { redirected: s.redirected }, save: { redirected: false, at: now, cta: s.cta } };
}

/** A Kipróbálom gombok helye a landing-cta eseményben. */
export const CTA_PLACES = Object.freeze(['header', 'hero', 'footer']);

/* ---------- Belépés az appba (4.) ---------- */

/** A nyitóoldal jelzőjének kulcsa a localStorage-ban (3.3): 'olvasoka_nyitooldal', devben 'olvasoka-dev_nyitooldal'. */
export const landingMarkerKey = (storageKey) => `${storageKey}_nyitooldal`;
/** A nyitóoldal jelzője: a Kipróbálom gombbal érkezett ezen a böngészőn (4., 1. lépés). */
export const landingMarker = (now) => ({ v: 1, at: now });

/**
 * A cím `?indulas=` paramétere (4.): 'bemutato' (a nyitóoldal gombja), 'app' (a telepített app), egyéb érték vagy
 * hiány: null. `clean`: a keresőrész a paraméter nélkül (a többi paraméter megmarad), a history.replaceState-hez.
 * @returns {{ indulas: 'bemutato'|'app'|null, present: boolean, clean: string }}
 */
export function parseIndulas(search) {
  const q = new URLSearchParams(search || '');
  const v = q.get('indulas');
  q.delete('indulas');
  const rest = q.toString();
  return { indulas: v === 'bemutato' || v === 'app' ? v : null, present: v !== null, clean: rest ? `?${rest}` : '' };
}

/**
 * A first-round esemény belépési adatai (7.): `entry` 'landing', ha ebben a munkamenetben a nyitóoldal gombjával
 * érkezett, különben 'direct'; `ms` a nyitóoldal betöltésétől (ha onnan jött és ismert az ideje), különben az app
 * betöltésétől (performance.now()).
 */
export function firstRoundEntry({ session, now, sinceLoad }) {
  const s = normalizeSession(session);
  if (!s.cta) return { entry: 'direct', ms: sinceLoad };
  return { entry: 'landing', ms: s.at !== null && s.at <= now ? now - s.at : sinceLoad };
}
