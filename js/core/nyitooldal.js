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
