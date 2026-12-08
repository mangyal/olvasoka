// Jogi oldalak (docs/jogi-szovegek-specifikacio.md): a Markdown-értelmező és a jogi/*.md tartalma.
// A tartalom-ellenőrzés miatt egy hibás szövegmódosítás a GitHub Actions-ben piros lesz (mint a lists.txt-nél).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { renderMarkdown, inline, safeHref, escapeHtml, firstHeading, placeholders } from '../js/core/markdown.js';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');
const PAGES = [
  { dir: 'impresszum', md: 'jogi/impresszum.md', title: 'Impresszum' },
  { dir: 'adatkezeles', md: 'jogi/adatkezeles.md', title: 'Adatkezelési tájékoztató' },
];

// ---------- értelmező ----------

test('md: címsorok, bekezdés (a sorok összefűződnek)', () => {
  assert.equal(renderMarkdown('# Cím\n\n## Al\n### Kis\n\nelső\nmásodik'),
    '<h1>Cím</h1>\n<h2>Al</h2>\n<h3>Kis</h3>\n<p>első második</p>');
});

test('md: félkövér, dőlt, kód', () => {
  assert.equal(inline('**Ingyenes.** szöveg *Hatályos* `x<y`'),
    '<strong>Ingyenes.</strong> szöveg <em>Hatályos</em> <code>x&lt;y</code>');
  assert.equal(inline('2 * 3 * 4'), '2 * 3 * 4', 'szóközös csillag nem dőlt');
});

test('md: linkek és automatikus linkek', () => {
  assert.equal(inline('[NAIH](https://naih.hu)'), '<a href="https://naih.hu" rel="noopener">NAIH</a>');
  assert.equal(inline('<https://naih.hu>'), '<a href="https://naih.hu" rel="noopener">https://naih.hu</a>');
  assert.equal(inline('írj: <hello@olvasoka.hu>.'), 'írj: <a href="mailto:hello@olvasoka.hu">hello@olvasoka.hu</a>.');
  assert.equal(inline('[Impresszum](../impresszum/)'), '<a href="../impresszum/">Impresszum</a>');
});

test('md: biztonság – nyers HTML és veszélyes link nem megy át', () => {
  assert.equal(inline('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(inline('[x](javascript:alert(1))'), '[x](javascript:alert(1))');
  assert.doesNotMatch(renderMarkdown('[x](javascript:alert(1))'), /<a /);
  assert.doesNotMatch(renderMarkdown('[x](data:text/html,1)'), /<a /);
  assert.doesNotMatch(renderMarkdown('[x](JaVaScRiPt:1)'), /<a /);
  assert.match(renderMarkdown('[a "b"](https://x.hu/?q="1")'), /href="https:\/\/x\.hu\/\?q=&quot;1&quot;"/);
  assert.equal(safeHref('mailto:a@b.hu'), true);
  assert.equal(safeHref('./a'), true);
  assert.equal(safeHref('vbscript:x'), false);
  assert.equal(escapeHtml(`<&>"'`), '&lt;&amp;&gt;&quot;&#39;');
});

test('md: felsorolás, beágyazott lista, folytatósor', () => {
  const html = renderMarkdown('- egy\n- **kettő:**\n  - a\n  - b\n- három\n  folytatás');
  assert.equal(html, '<ul>\n<li>egy</li>\n<li><strong>kettő:</strong>\n<ul>\n<li>a</li>\n<li>b</li>\n</ul></li>\n<li>három folytatás</li>\n</ul>');
});

test('md: számozott lista', () => {
  assert.equal(renderMarkdown('1. **A.** a\n2. b\n10. c'), '<ol>\n<li><strong>A.</strong> a</li>\n<li>b</li>\n<li>c</li>\n</ol>');
});

test('md: táblázat, cellánként a fejléc data-label-ként (keskeny nézet)', () => {
  const html = renderMarkdown('| Ki | Mit |\n| --- | --- |\n| **GitHub** | IP-cím (1) f) |\n| Google | |');
  assert.match(html, /<th scope="col">Ki<\/th><th scope="col">Mit<\/th>/);
  assert.match(html, /<td data-label="Ki"><strong>GitHub<\/strong><\/td><td data-label="Mit">IP-cím \(1\) f\)<\/td>/);
  assert.match(html, /<td data-label="Mit"><\/td>/);
});

test('md: firstHeading, placeholders, BOM és CRLF', () => {
  assert.equal(firstHeading('﻿# **Impresszum**\r\nszöveg'), 'Impresszum');
  assert.equal(renderMarkdown('﻿# A\r\n\r\nb'), '<h1>A</h1>\n<p>b</p>');
  assert.deepEqual(placeholders('Üzemeltető: [NÉV], [link](https://x.hu), [E-MAIL]'), ['[NÉV]', '[E-MAIL]']);
});

// ---------- tartalom ----------

for (const p of PAGES) {
  test(`jogi tartalom: ${p.md} megvan, # ${p.title} címmel`, () => {
    assert.ok(existsSync(join(root, p.md)), `hiányzik: ${p.md}`);
    assert.equal(firstHeading(read(p.md)), p.title);
  });

  test(`jogi tartalom: ${p.md} – nincs kitöltetlen [szögletes zárójeles] rész`, () => {
    assert.deepEqual(placeholders(read(p.md)), [], 'kitöltendő rész maradt a szövegben');
  });

  test(`jogi tartalom: ${p.md} – minden link biztonságos, és megjelenik`, () => {
    const md = read(p.md);
    for (const m of md.matchAll(/\]\(([^)\s]+)\)/g)) assert.ok(safeHref(m[1]), `nem engedélyezett link: ${m[1]}`);
    const html = renderMarkdown(md);
    assert.doesNotMatch(html, /<script|on\w+=/i);
  });

  test(`jogi tartalom: ${p.md} – van hatálybalépési dátum`, () => {
    assert.match(read(p.md), /Hatályos: \d{4}\. [a-zőúöüóéáí]+ \d{1,2}/, 'hiányzik a „Hatályos: ÉÉÉÉ. hónap N” sor');
  });

  test(`jogi oldal: ${p.dir}/index.html a ${p.md} fájlt tölti be, és visszavisz az appba`, () => {
    const html = read(`${p.dir}/index.html`);
    assert.match(html, new RegExp(`data-src="\\.\\./${p.md.replace('.', '\\.')}"`));
    assert.match(html, /<a class="jogi-back" href="\.\.\/">/);
    assert.match(html, /src="\.\.\/js\/jogi\.js"/);
    assert.match(html, /aria-current="page"/);
  });
}

test('jogi tartalom: a felhasználási feltételek az impresszum alatt vannak', () => {
  assert.match(read('jogi/impresszum.md'), /^## Felhasználási feltételek$/m);
});

// docs/lists-json-specifikacio.md 7a, 8.: az app futás közben nem fordul a Google-höz (e2e/no-google.mjs),
// ezért a tájékoztatóban a Google nem címzett; a címzettek száma a táblázat soraival egyezik.
test('adatkezelési tájékoztató: a Google nem szerepel; két szolgáltató (GitHub, Umami)', () => {
  const md = read('jogi/adatkezeles.md');
  assert.doesNotMatch(md, /google/i);
  assert.match(md, /két szolgáltatóhoz fordul/);
  const rows = md.split('\n').filter((l) => /^\| (?!Szolgáltató|---)/.test(l));
  assert.deepEqual(rows.map((r) => r.split('|')[1].trim()), ['GitHub, Inc. (GitHub Pages), USA', 'Umami Software, Inc. (Umami Cloud), USA']);
});
