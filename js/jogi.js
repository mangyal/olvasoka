// A jogi oldalak (impresszum/, adatkezeles/) betöltője, docs/jogi-szovegek-specifikacio.md.
//
// A szöveg nem a kódban van: a <main data-src="…"> Markdown-fájlja (jogi/*.md) töltődik be és jelenik meg.
// A szöveg módosításához csak a .md fájlt kell szerkeszteni (README: Jogi szövegek szerkesztése).
// Az oldal megnyitása névtelen oldalmegtekintésként a statisztikába kerül (mint az appé, esemény nélkül).

import { renderMarkdown, firstHeading } from './core/markdown.js';
import { createAnalytics } from './data/analytics.js';
import { ENV } from './core/env.js';

createAnalytics({ websiteId: ENV.analyticsId });

const main = /** @type {HTMLElement} */ (document.getElementById('jogi'));
const src = main?.dataset.src;

async function load() {
  if (!main || !src) return;
  try {
    const res = await fetch(src, { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    const md = await res.text();
    main.innerHTML = renderMarkdown(md);   // a renderMarkdown mindent escape-el, link csak biztonságos címre
    const title = firstHeading(md);
    if (title) document.title = `${title} · Olvasóka`;
    main.removeAttribute('aria-busy');
  } catch {
    main.removeAttribute('aria-busy');
    main.querySelector('.jogi-loading')?.setAttribute('hidden', '');
    main.querySelector('.jogi-error')?.removeAttribute('hidden');
  }
}

document.getElementById('jogiRetry')?.addEventListener('click', () => location.reload());
load();
