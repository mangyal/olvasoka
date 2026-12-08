// Listaazonosság betöltéskor (docs/haladas-specifikacio.md, 6.; docs/lists-json-specifikacio.md 6.2). Tiszta modul.
//
// A tételtörténet a tételkulcshoz tartozik, ezért a csomagok változása azt nem érinti. A listaszintű adat
// (melyik körben melyik csomag volt) a listarekord azonosítójához kötődik:
//   azonos packId (a csomag azonosítója a snapshotban)  → ugyanaz a rekord (akkor is, ha a név és a tartalom más)
//   tartalékként, packId nélkül (első betöltés, vagy a régi kód mentése után, amely a packId-t elhagyja):
//     azonos név (nameKey)                                → ugyanaz a rekord; több azonos nevű szabad rekord vagy
//                                                           csomag közül a legnagyobb tételátfedésű pár
//     eltérő név, a régi tételeinek legalább 60%-a megvan  → átnevezett csomag (a régi azonosító marad)
//     egyébként                                            → új rekord
// A párosított rekord megkapja a csomag packId-jét. A már nem látható csomagok rekordjai megmaradnak
// (a régi körök hivatkoznak rájuk).

import { nameKey, itemKey } from './items.js';
import { listHash } from './exposures.js';

export const RENAME_OVERLAP = 0.6;

/** A régi lista tételeinek hányad része van meg az újban. */
export function overlap(oldItems, newItems) {
  if (!oldItems.length) return 0;
  const now = new Set(newItems);
  return oldItems.filter((x) => now.has(x)).length / oldItems.length;
}

/**
 * @param {Record<string, { names: string[], items: string[], hash: string, firstSeen: number, lastSeen: number, packId?: string }>} stored
 * @param {{ id?: string, name: string, items: string[] }[]} current  a most betöltött csomagok
 * @param {{ now: number, newId: () => string }} o
 * @returns {{ lists: object, idOf: Map<string, string> }}  idOf: a csomag id-je (id nélkül a nameKey-e) → rekordazonosító
 */
export function reconcileLists(stored, current, { now, newId }) {
  const lists = Object.fromEntries(Object.entries(stored || {}).map(([id, l]) => [id, { ...l, names: [...l.names] }]));
  const keyOf = (c) => c.id ?? nameKey(c.name);
  const itemsOf = (c) => [...new Set(c.items.map(itemKey))];
  const idOf = new Map();
  const taken = new Set();
  const take = (c, id) => { taken.add(id); idOf.set(keyOf(c), id); };

  // 1. packId szerint
  const byPack = new Map(Object.entries(lists).filter(([, l]) => l.packId).map(([id, l]) => [l.packId, id]));
  let pending = [];
  for (const c of current) {
    const id = c.id !== undefined ? byPack.get(c.id) : undefined;
    if (id && !taken.has(id)) take(c, id); else pending.push(c);
  }

  // 2. név szerint (tartalék); több jelöltnél a legnagyobb átfedés, egyenlőségnél a sorrend
  const free = () => Object.keys(lists).filter((id) => !taken.has(id));
  const rest = [];
  const pairs = [];
  for (const c of pending) {
    for (const id of free()) {
      if (nameKey(lists[id].names.at(-1)) === nameKey(c.name)) pairs.push({ c, id, score: overlap(lists[id].items, itemsOf(c)) });
    }
  }
  pairs.sort((a, b) => b.score - a.score);       // stabil: egyenlőségnél a csomagok és a rekordok sorrendje
  const matched = new Set();
  for (const p of pairs) {
    if (matched.has(p.c) || taken.has(p.id)) continue;
    matched.add(p.c); take(p.c, p.id);
  }
  for (const c of pending) if (!matched.has(c)) rest.push(c);
  pending = rest;

  // 3. átnevezés: ha egy szabad régi rekord tételeinek nagy része megvan (a jelenlegi nevek rekordjai kimaradnak)
  const currentNames = new Set(current.map((c) => nameKey(c.name)));
  for (const c of pending) {
    const items = itemsOf(c);
    let best = null, bestScore = 0;
    for (const id of free()) {
      const l = lists[id];
      if (currentNames.has(nameKey(l.names.at(-1)))) continue;
      const s = overlap(l.items, items);
      if (s >= RENAME_OVERLAP && s > bestScore) { best = id; bestScore = s; }
    }
    const id = best || newId();
    if (!best) lists[id] = { names: [c.name], items: [], hash: '', firstSeen: now, lastSeen: now };
    else lists[id].names.push(c.name);
    take(c, id);
  }

  for (const c of current) {
    const l = lists[idOf.get(keyOf(c))];
    const items = itemsOf(c);
    if (l.names.at(-1) !== c.name) l.names.push(c.name);   // átnevezés, vagy csak kis-/nagybetű, szóköz változott
    Object.assign(l, { items, hash: listHash(items), lastSeen: now });
    if (c.id !== undefined) l.packId = c.id;
  }
  return { lists, idOf };
}
