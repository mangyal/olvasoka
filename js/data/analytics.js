// Anonim használati statisztika (Umami), docs/analitika-specifikacio.md.
//
// Alapelv: a gyerekről, a tételekről és a haladásról semmi nem megy ki. Csak a játék és a beállítások
// (játék, kör sorszáma, listák, kártyaszám stb.) kerülnek az eseményekbe. A cím #hash része (Haladás
// nézet, benne tételkulcsok) és a ?keresés része sosem kerül a statisztikába.
//
// Ha nincs webhely-azonosító (helyi futtatás, tesztek, beállítatlan dev), semmi nem töltődik be.
// Hibát soha nem dob: a statisztika nem akaszthatja meg a gyakorlást.
//
// Az Umami szkript betöltése előtt érkező események sorba kerülnek, és a betöltéskor mennek ki
// (docs/nyitooldal-specifikacio.md, 7.: a landing-view az oldal betöltésekor jön, a szkript még nincs kész).
// Ha a szkript nem töltődik be (reklámblokkoló, nincs hálózat), a sor elvész.

export const SCRIPT_SRC = 'https://cloud.umami.is/script.js';
export const MAX_TEXT = 500;      // az Umami eseményadatának szöveghatára
export const MAX_QUEUE = 20;      // legfeljebb ennyi esemény vár a szkriptre; a régebbiek kiesnek

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isWebsiteId = (v) => typeof v === 'string' && UUID.test(v);

/** Csak szám, logikai érték és (vágott) szöveg marad; az üres értékek kimaradnak. */
export function clean(data) {
  const out = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string' && v) out[k] = v.length > MAX_TEXT ? v.slice(0, MAX_TEXT - 1) + '…' : v;
  }
  return out;
}

/**
 * @param {{ websiteId?: string, doc?: Document, win?: object }} [o]
 * @returns {{ enabled: boolean, track: (name: string, data?: object) => void }}
 */
export function createAnalytics({ websiteId, doc = globalThis.document, win = globalThis } = {}) {
  let enabled = false;
  const queue = [];
  /** A sorban várók kiküldése, ha az Umami már betöltődött. Egy hibás küldés a többit nem akasztja meg. */
  const flush = () => {
    const u = win.umami;
    if (!u) return;
    while (queue.length) {
      const [name, data] = queue.shift();
      try { u.track(name, data); } catch { /* nem akaszt meg semmit */ }
    }
  };
  if (isWebsiteId(websiteId) && doc?.head) {
    try {
      const s = doc.createElement('script');
      s.defer = true;
      s.src = SCRIPT_SRC;
      s.setAttribute('data-website-id', websiteId);
      s.setAttribute('data-exclude-hash', 'true');     // #haladas/tetel/<tétel>: tételadat, nem mehet ki
      s.setAttribute('data-exclude-search', 'true');
      s.addEventListener?.('load', flush);
      doc.head.append(s);
      enabled = true;
    } catch { /* statisztika nélkül fut */ }
  }
  return {
    enabled,
    // a betöltés előtt érkező esemény sorba kerül; reklámblokkoló mellett elvész, ez elfogadott
    track(name, data) {
      if (!enabled) return;
      queue.push([name, clean(data)]);
      if (queue.length > MAX_QUEUE) queue.shift();
      flush();
    },
  };
}
