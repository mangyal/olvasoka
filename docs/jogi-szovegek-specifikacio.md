# Olvasóka: impresszum és adatkezelési tájékoztató

Verzió: 1.0 · 2026. november 29.

## 1. Cél

Az impresszum (benne a felhasználási feltételek) és az adatkezelési tájékoztató elérhető az appból, a szövegük
pedig kódmódosítás nélkül frissíthető. Elhelyezés: a UX terv „A” változata (egy sor a görgetés végén).

## 2. Döntések

| # | Döntés |
|---|---|
| J-1 | A szöveg a repóban, Markdownban: `jogi/impresszum.md`, `jogi/adatkezeles.md`. Szerkesztés GitHubon, mint a `lists.txt`; a dev → éles jóváhagyás érvényes rá. |
| J-2 | A szöveg forrása a „Olvasóka – jogi szövegek” dokumentum, változtatás nélkül (egyes szám 2. személy). A bevezető és az „Élesítés előtt” rész nem kerül ki. |
| J-3 | A felhasználási feltételek az impresszum oldalon, külön szakaszként (`## Felhasználási feltételek`). Saját oldal és link nincs. |
| J-4 | Két statikus oldal: `/impresszum/` és `/adatkezeles/` (dev: `/dev/impresszum/` …). Az oldal megnyitáskor tölti be és jeleníti meg a Markdownt (`js/jogi.js`, `js/core/markdown.js`), build lépés nincs. |
| J-5 | A Markdown-értelmező csak a szükséges részhalmazt tudja (4. pont). Minden szöveg escape-elve jelenik meg, link csak https/http/mailto vagy relatív lehet. |
| J-6 | Telefonon (≤ 640 px) a táblázat soronként kártya, a cella fölött a fejléc szövegével; vízszintes görgetés nincs. |
| J-7 | Fejléc: „Vissza az Olvasókához” (`../`), mert telepített, teljes képernyős módban nincs böngészős vissza gomb. Lábléc: „Impresszum · Adatkezelés”, az aktuális oldal nem link. |
| J-8 | Offline: az oldalak, a Markdown-fájlok és a szkriptek a service worker tárolólistáján vannak. |
| J-9 | Betöltési hiba esetén hibaüzenet és „próbáld újra” gomb; a cím (h1) ilyenkor is látszik. |
| J-10 | A jogi oldalak megnyitása névtelen oldalmegtekintésként a statisztikába kerül (Umami, esemény nélkül). |
| J-11 | Az impresszumban a weboldal: olvasoka.hu (www nélkül). |

## 3. Linkek az appban („A” változat)

Egy sor: „Impresszum · Adatkezelés”, kis, halvány szöveggel; a fejléc nem változik, állandó helyet sehol nem foglal.

| Nézet | Hely |
|---|---|
| Asztali (≥ 900 px) | a bal oszlop (Kártyacsomagok) alján, rögzítve; a csomaglista fölötte görget |
| Tablet, telefon álló (< 900 px) | a görgetés legvégén, a rögzített Indítás-sáv fölött (nem takarja) |
| Telefon fekvő (≤ 500 px magas) | a bal oszlop alján |
| Súgó ablak | az „Adatvédelem” rész alatt: „Adatkezelési tájékoztató”, „Impresszum” |

Érintési cél legalább 44 px magas.

## 4. Markdown

`#`/`##`/`###` címsor, bekezdés, `- ` felsorolás és `1. ` számozott lista (két szóközös behúzással beágyazva),
`| … |` táblázat, `**félkövér**`, `*dőlt*`, `` `kód` ``, `[szöveg](cím)`, `<https://…>`, `<nev@domain.hu>`.
Fájlonként egy `#` cím; ez lesz az oldal címe is.

## 5. Ellenőrzés

- `test/jogi.test.js`: értelmező (elemek, escape, tiltott linkek); tartalom (cím, „Hatályos:” sor, nincs kitöltetlen `[…]`, biztonságos linkek); az oldalak a saját fájljukat töltik be.
- `test/pwa.test.js`: az új fájlok a tárolólistán.
- `e2e/layout.mjs`: a linkek helye és láthatósága a 3. pont nézeteiben; a jogi oldalak telefonon vízszintes túlcsordulás nélkül.
- `e2e/smoke.mjs` (kiadás után): `/dev/impresszum/`, `/dev/adatkezeles/` és az éles megfelelőjük betölt, a szöveg megjelenik.
