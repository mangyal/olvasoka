// Kis Markdown-értelmező a jogi oldalakhoz (docs/jogi-szovegek-specifikacio.md). Tiszta modul: szövegből
// HTML-szöveget ad, DOM nélkül, így Node alatt is tesztelhető.
//
// Csak annyit tud, amennyi a jogi szövegekhez kell:
//   # / ## / ### címsor, bekezdés, felsorolás (- vagy *) és számozott lista (1.), két szóközös behúzással
//   egymásba ágyazva, táblázat (| a | b | + elválasztó sor), **félkövér**, *dőlt*, `kód`,
//   [szöveg](cím), <https://…> és <név@domain> automatikus link.
// Biztonság: minden szöveg HTML-escape-elve kerül ki; link csak https:, http:, mailto: vagy relatív cím
// lehet (javascript: és társai sima szövegként jelennek meg). Nyers HTML nem megy át.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** @param {string} s */
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

/** Engedélyezett link-cél? (https/http/mailto, vagy relatív: ./ ../ / # vagy séma nélküli útvonal) */
export function safeHref(href) {
  const h = String(href || '').trim();
  if (!h) return false;
  if (/^(https?:|mailto:)/i.test(h)) return true;
  // séma (pl. javascript:, data:) nem lehet benne az első / ? # előtt
  return !/^[^/?#]*:/.test(h);
}

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/**
 * Soron belüli jelölések. A szöveget darabokra bontja (kód, link, automatikus link), a többit escape-eli,
 * és csak utána alkalmazza a félkövért és a dőltet, így a jelölők nem törhetnek ki a HTML-ből.
 * @param {string} text
 * @returns {string}
 */
export function inline(text) {
  let out = '';
  let rest = String(text);
  const TOKEN = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|<((?:https?:\/\/|mailto:)[^>\s]+|[^>\s@]+@[^>\s@]+\.[^>\s@]+)>/;
  for (;;) {
    const m = TOKEN.exec(rest);
    if (!m) { out += emphasis(escapeHtml(rest)); break; }
    out += emphasis(escapeHtml(rest.slice(0, m.index)));
    if (m[1] !== undefined) out += `<code>${escapeHtml(m[1])}</code>`;
    else if (m[2] !== undefined) out += link(m[3], emphasis(escapeHtml(m[2])), m[0]);
    else {
      const target = m[4];
      const href = EMAIL.test(target) ? `mailto:${target}` : target;
      out += link(href, escapeHtml(target.replace(/^mailto:/i, '')), m[0]);
    }
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

/** @param {string} href @param {string} html a link (már escape-elt) szövege @param {string} raw */
function link(href, html, raw) {
  if (!safeHref(href)) return escapeHtml(raw);
  const ext = /^https?:/i.test(href);
  return `<a href="${escapeHtml(href)}"${ext ? ' rel="noopener"' : ''}>${html}</a>`;
}

/** **félkövér** és *dőlt* (az escape-elt szövegen; a * nem escape-elődik). */
function emphasis(s) {
  return s
    .replace(/\*\*(?=\S)([^*]+?)(?<=\S)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?=\S)([^*]+?)(?<=\S)\*(?![*\w])/g, '$1<em>$2</em>');
}

const HEADING = /^(#{1,3})\s+(.+?)\s*#*\s*$/;
const ITEM = /^(\s*)([-*]|\d+[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const isTableRow = (l) => /^\s*\|.*\|\s*$/.test(l);
const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

/**
 * Markdown → HTML. A címsorok szintjét a `headingShift` tolja el (pl. 1: # → h2), legfeljebb h6-ig.
 * @param {string} md
 * @param {{ headingShift?: number }} [o]
 * @returns {string}
 */
export function renderMarkdown(md, { headingShift = 0 } = {}) {
  const lines = String(md || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const h = HEADING.exec(line);
    if (h) {
      const lvl = Math.min(6, h[1].length + headingShift);
      html.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`);
      i++; continue;
    }

    if (isTableRow(line) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && isTableRow(lines[i])) rows.push(cells(lines[i++]));
      html.push(table(head, rows));
      continue;
    }

    if (ITEM.test(line)) {
      const block = [];
      while (i < lines.length && lines[i].trim() && (ITEM.test(lines[i]) || /^\s+\S/.test(lines[i]))) block.push(lines[i++]);
      html.push(list(block));
      continue;
    }

    const para = [];
    while (i < lines.length && lines[i].trim() && !HEADING.test(lines[i]) && !ITEM.test(lines[i])
      && !(isTableRow(lines[i]) && TABLE_SEP.test(lines[i + 1] || ''))) para.push(lines[i++].trim());
    html.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return html.join('\n');
}

/** A táblázat celláinak data-label-je a fejléc szövege: keskeny képernyőn a CSS kártyaként mutatja. */
function table(head, rows) {
  const th = head.map((c) => `<th scope="col">${inline(c)}</th>`).join('');
  const label = head.map((c) => escapeHtml(c.replace(/[*`]/g, '')));
  const tr = rows.map((r) => `<tr>${head.map((_, k) => `<td data-label="${label[k]}">${inline(r[k] ?? '')}</td>`).join('')}</tr>`).join('\n');
  return `<div class="md-table"><table>\n<thead><tr>${th}</tr></thead>\n<tbody>\n${tr}\n</tbody>\n</table></div>`;
}

/** Lista (behúzással egymásba ágyazva). A folytatósor (behúzott, nem listaelem) az előző elemhez fűződik. */
function list(block) {
  /** @type {{ indent: number, ordered: boolean, text: string, children: string[] }[]} */
  const items = [];
  const base = ITEM.exec(block[0])[1].length;
  for (const l of block) {
    const m = ITEM.exec(l);
    const indent = m ? m[1].length : Infinity;
    if (m && indent <= base + 1) items.push({ indent, ordered: /\d/.test(m[2]), text: m[3], children: [] });
    else if (items.length) {
      if (m) items[items.length - 1].children.push(l);
      else if (items[items.length - 1].children.length) items[items.length - 1].children.push(l);
      else items[items.length - 1].text += ' ' + l.trim();
    }
  }
  const tag = items[0]?.ordered ? 'ol' : 'ul';
  const lis = items.map((it) => `<li>${inline(it.text)}${it.children.length ? '\n' + list(it.children) : ''}</li>`);
  return `<${tag}>\n${lis.join('\n')}\n</${tag}>`;
}

/** Az első # címsor szövege (az oldal címéhez), jelölések nélkül. */
export function firstHeading(md) {
  const m = /^#\s+(.+?)\s*#*\s*$/m.exec(String(md || '').replace(/^﻿/, '').replace(/\r/g, ''));
  return m ? m[1].replace(/\*\*|\*|`/g, '').trim() : '';
}

/**
 * A kitöltetlen helyek: [szögletes zárójeles] szöveg, ami nem link. A tartalomellenőrző teszt használja.
 * @param {string} md
 * @returns {string[]}
 */
export function placeholders(md) {
  const out = [];
  for (const m of String(md || '').matchAll(/\[([^\]\n]+)\](?!\()/g)) out.push(m[0]);
  return out;
}
