# Olvasóka: Nyitóoldal és belépési útvonal specifikáció

Verzió: 1.1 · 2026. december 9. (1.1: a fejlesztés előtti döntések, 14.)
Képernyőterv: „Olvasóka nyitóoldal” vászon (asztali, telefon álló és fekvő). A vászon szövegei és színei az irányadók, az útvonalakra és a működésre ez a dokumentum.

## 1. Cél

Az új szülő először a nyitóoldalt látja, ami elmondja, mi az Olvasóka. Onnan egy gombbal jut be az appba, ahol rögtön a bemutató indul. A visszatérő szülő a nyitóoldalt nem látja, egyenesen az appba érkezik.

A nyitóoldal kiváltja az üdvözlő ablakot (docs/bemutato-specifikacio.md, 10.). Az üdvözlő ablak megszűnik.

Alapelvek:
- Az app címe nem változik: `/` (devben `/dev/`). A régi linkek, a telepített app és a könyvjelzők ugyanúgy működnek.
- Átirányítás csak ott történik, ahol ma az üdvözlő ablak megjelenne. Ahol ma nem jelenne meg, ott most sincs átirányítás.
- Ha a böngésző nem tud adatot tárolni, nincs átirányítás. Inkább az app nyíljon meg, mint hogy a szülő körbe járjon.

## 2. Címek

| Oldal | Éles | Dev |
|---|---|---|
| App | `/` | `/dev/` |
| Nyitóoldal | `/bemutatkozas/` | `/dev/bemutatkozas/` |

A nyitóoldal minden linkje relatív (`../`, `../impresszum/`, `../adatkezeles/`), így devben is a dev appra mutat.

A nyitóoldal statikus oldal (`bemutatkozas/index.html`, `css/bemutatkozas.css`, a színekhez a `css/tokens.css`). Az app JavaScriptjét nem tölti be, csak a statisztikához szükséges modulokat (`js/bemutatkozas.js`, 7.).

A nyitóoldal az app manifestjére hivatkozik (`../manifest.webmanifest`): a „Főképernyőhöz adás” innen is az appot telepíti, nem a nyitóoldalt (döntés 2026-12-09, 14.).

## 3. Átirányítás az appból a nyitóoldalra

### 3.1 Mikor

Az app betöltésekor, még a felület megjelenése előtt, a program eldönti, hogy átirányít-e. Átirányít, ha **mind** igaz:

1. A címben nincs `?keresés` és `#hash` rész. Az útvonal nem számít: a szkript csak az app `index.html`-jében van, és az átirányítás relatív, így a `/`, a `/dev/` és a régi `/olvasoka/` cím is ugyanígy működik (döntés 2026-12-09, 14.).
2. A böngésző tud adatot tárolni: a `localStorage` olvasható és írható.
3. Ezen a böngészőn a szülő még nem járt az appban. Ez akkor teljesül, ha **egyik sincs** meg:
   - a nyitóoldal jelzője (`<storageKey>_nyitooldal`, 3.3),
   - az app tárolt állapota (`<storageKey>` kulcs: beállítás, csomagkijelölés, bemutató),
   - a munkamenetben tárolt bemutató (`<storageKey>_tour` a `sessionStorage`-ban),
   - a haladás naplója.

Így minden mai felhasználó, aki legalább egyszer használta az appot ezen a böngészőn, sosem látja az átirányítást.

Nincs átirányítás:
- `#haladas…` mély linknél (1. pont),
- a telepített appnál, mert a manifest `start_url` értéke `./?indulas=app` (1. pont),
- a nyitóoldal gombjáról érkezve (`?indulas=bemutato`, 1. pont),
- ha a böngésző tiltja a tárolást, pl. letiltott webhelyadatoknál vagy egyes beépített böngészőkben (2. pont),
- ha az app telepítve fut (`display-mode: standalone` vagy `fullscreen`, iOS-en `navigator.standalone`). Az iPhone főképernyőjére tett app saját, üres tárolóval indul, és nem mindig a `start_url` címet nyitja meg (döntés 2026-12-09, 14.).

Privát (inkognitó) ablakban a tárolás működik, csak üresen indul, és az ablak bezárásakor törlődik. Ezért minden új privát munkamenet az első `/` megnyitáskor a nyitóoldalra kerül. A Kipróbálom után az ablak bezárásáig nincs több átirányítás. Ez megfelel a mai működésnek, ahol az üdvözlő ablak minden új privát munkamenetben megjelenik.

### 3.2 Hogyan

- A döntés egy kicsi, szinkron szkriptben fut a `<head>` elején (`js/nyito.js`, nem modul), a `js/main.js` előtt. Így az app felülete nem villan fel.
- Az átirányítás `location.replace('bemutatkozas/')`, hogy a Vissza gomb ne vigyen újra átirányító oldalra.
- Átirányítás előtt a szkript a `sessionStorage`-ba írja: `<storageKey>_nyito = { redirected: true }`. A nyitóoldal ebből tudja a statisztikához, hogy átirányítással érkezett-e (7.).
- A munkamenet-jelző teljes alakja `{ redirected, at, cta }` (`js/core/nyitooldal.js`): `redirected` az átirányítás (a nyitóoldal olvassa és törli, így az újratöltés már nem átirányítás), `at` a nyitóoldal legutóbbi betöltésének ideje, `cta` hogy ebben a munkamenetben a Kipróbálom gombbal érkezett az appba.
- Átirányításkor az app modulja nem fut tovább: nem ír tárolt adatot, nem tölti be a statisztikát (nem számít oldalmegtekintésnek), és nem regisztrálja a service workert.
- A döntést egy tiszta függvény hozza (bemenet: cím, tárolt kulcsok megléte, tárolhatóság), hogy Node-ban tesztelhető legyen.

### 3.3 Visszatérés kattintás nélkül

Ha a szülő a nyitóoldalt elolvassa, de nem kattint a Kipróbálom gombra, a jelző nem jön létre. Legközelebb a `/` címen ismét a nyitóoldalt látja (döntés 2026-12-09). A jelző csak a nyitóoldal gombjával érkezve íródik (4.).

## 4. A nyitóoldalról az appba

Minden „Kipróbálom” gomb (fejléc, nyitó blokk, záró blokk) ide mutat: `../?indulas=bemutato`.

Az app ilyenkor:
1. Elmenti a nyitóoldal jelzőjét: `<storageKey>_nyitooldal = { v: 1, at: <idő> }`. Ez **azonnal** történik, nem a bemutató végén. Aki a bemutató közben bezárja a lapot, legközelebb nem kerül vissza a nyitóoldalra.
2. Eltávolítja a címből a paramétert (`history.replaceState`), hogy a frissítés és a könyvjelző tiszta címet kapjon.
3. Elindítja a bemutatót az 1. lépéstől, üdvözlő ablak nélkül, **ha még nem látta** (a docs/bemutato-specifikacio.md 4.1 feltételei szerint: nincs tárolt bemutató, a súgó nincs kikapcsolva). A betöltési és ablakméret-feltételek (listák betöltődtek vagy 3 mp, legalább 320×256) változatlanok. A bemutatóból a meglévő `Kihagyom` gombbal lehet kilépni.
4. Ha a bemutatót már látta (befejezte vagy kihagyta), csak megnyitja az appot.

A `?indulas=app` (telepített app) csak a 2. lépést végzi el.

Bemutató automatikusan csak a nyitóoldal gombjáról érkezve indul. Az a szülő, aki az appban már járt, de a bemutatót nem látta, a Súgó „Bemutató újra” gombjával indíthatja.

## 5. Az appból a nyitóoldalra

A Súgó ablakban új link jelenik meg: **Mi az Olvasóka?** → `bemutatkozas/`, ugyanabban a lapon. Teljes képernyős telepített appban az új lap kényelmetlen. A nyitóoldal gombja visszaviszi a szülőt az appba, és mivel a bemutatót már látta, nem indul újra.

Más helyen (fejléc, oldalsó jogi linkek) nincs link a nyitóoldalra.

## 6. Offline működés és service worker

- A nyitóoldal és a fájljai bekerülnek a service worker tárolójába (`sw.js`, ASSETS). Így offline is megnyílik, és a `navigate` kérés nem az app `index.html`-jét kapja helyette.
- A `404.html` nem változik: a `bemutatkozas/` létező mappa, a perjel nélküli címet a GitHub Pages átirányítja.

## 7. Statisztika (Umami)

A nyitóoldal betölti a `js/core/config.js`, `js/core/env.js` és `js/data/analytics.js` modult. A webhely-azonosító ugyanaz, mint az appé, devben üres (nincs küldés).

Az Umami szkript betöltése előtt küldött események sorba kerülnek, és a betöltéskor mennek ki (`js/data/analytics.js`, legfeljebb 20 esemény). Enélkül a `landing-view` szinte mindig elveszne. Ez az appra is érvényes: a korábban elveszett korai események (pl. `progress-open` egy `#haladas` linknél) mostantól megérkeznek (döntés 2026-12-09, 14.). A `landing-cta` a kattintáskor megy ki; az Umami `keepalive` kéréssel küld, így a navigáció nem vágja el.

Új események (docs/analitika-specifikacio.md bővítése, `test/analytics.test.js` engedélyezett nevei közé):

| Esemény | Mikor | Adatok |
|---|---|---|
| `landing-view` | a nyitóoldal betöltésekor | `redirected` (igaz: az appból irányítottuk át) |
| `landing-cta` | Kipróbálom kattintás | `place` (`header` / `hero` / `footer`) |

Változik:
- A `welcome-choice` esemény megszűnik (nincs üdvözlő ablak).
- `first-round` (docs/kartyacsomagok-specifikacio.md, 7.): a `welcome` mező helyett `entry` (`landing`: a nyitóoldal gombjával érkezett ebben a munkamenetben; `direct`: másként). A `sec` a nyitóoldal betöltésétől számít, ha ugyanebben a munkamenetben onnan érkezett (a nyitóoldal a `sessionStorage`-ba írja a betöltés idejét, `Date.now()`), különben az app betöltésétől, mint eddig.
- Egy új látogató mostantól két oldalmegtekintést ad (nyitóoldal és app).

Elemzés: a kiadás napját fel kell jegyezni, mert az idő az első körig ettől kezdve nem vethető össze a korábbi értékekkel.

## 8. Előnézet és kereső

- A nyitóoldal saját `og:` címkéket kap, `og:url` = `https://olvasoka.hu/bemutatkozas/`, és `<link rel="canonical">` is erre mutat.
- A Facebook és a Messenger előnézete nem futtat szkriptet, ezért az `olvasoka.hu` link előnézete továbbra is az app `index.html` címkéiből készül. Ezek szövegét a nyitóoldaléhoz kell igazítani.
- A szövegek (döntés 2026-12-09, 14.): `og:title` = „Gyakoroljátok együtt az olvasást!”, `og:description` = a nyitó blokk bekezdése, a lap címe „Olvasóka · Olvasásgyakorlás elsősöknek”. Az `og:url` és az `og:image` mindkét oldalon `olvasoka.hu` cím (az app `index.html`-jében eddig `mangyal.github.io` volt).
- Megosztáskor a `olvasoka.hu` és a `olvasoka.hu/bemutatkozas/` cím is jó: az új szülő mindkettőről a nyitóoldalra jut.

## 9. A képernyőterv módosításai

- A három „Kipróbálom” gomb `href` értéke `/app` helyett `../?indulas=bemutato`.
- A jogi linkek relatívak: `../impresszum/`, `../adatkezeles/`.
- Elírás a Tanítóknak blokkban: „kárytákat” → „kártyákat”.
- A Tanítóknak blokk „Hangszínezés” címe helyett „Betűk színezése” kell, az app elnevezése szerint. A kép felirata ugyanígy: „Betűk színezése bekapcsolva”.
- Az Adatvédelem blokk „Adatkezelési tájékoztató” linkje is relatív.
- Devben a nyitóoldal is kapja meg a DEV jelzést, mint az app.
- Az animációk a terv részei, és videó helyett ezek maradnak: a nyitó blokk Felolvasás-animációja (15 mp-es CSS-ciklus) a vászon szerint készül. Nem helyőrzők. Ha a böngészőben be van kapcsolva a csökkentett mozgás (`prefers-reduced-motion`), az animáció áll, és egy állókép látszik.

## 10. Érintett meglévő részek

| Hely | Változás |
|---|---|
| `index.html` | `#dlgWelcome` törlése; `<head>`: `js/nyito.js`; Súgó: „Mi az Olvasóka?” link; `og:` szövegek |
| `js/main.js` | üdvözlő ablak kódja törlődik; `?indulas=` kezelése (4.); `autoStartTour` csak a nyitóoldal gombjáról indul |
| `js/core/first-round.js` | `welcome` → `entry`, a kezdőidő forrása (7.) |
| `manifest.webmanifest` | `start_url`: `./?indulas=app`; `id`: `./` (az app azonosítója ne változzon a `start_url` miatt, a meglévő telepítések megmaradnak) |
| `sw.js` | a nyitóoldal fájljai az ASSETS-be |
| `css/tour.css`, `js/ui/tour.js` | az üdvözlő ablak stílusa és a `skippedHint` (csak az üdvözlő ablak használta) törlődik |
| `eslint.config.js` | a `js/nyito.js` nem modul (`sourceType: 'script'`) |
| `e2e/app.mjs`, `e2e/layout.mjs`, `e2e/no-google.mjs` | a bemutató a `?indulas=bemutato` címmel indul; friss böngészőben a jogi oldal vissza linkje is a nyitóoldalra visz |
| `e2e/smoke.mjs` | az élő füstteszt friss böngészővel a `/` címen átirányítást kapna: a teszt `/?indulas=app` címet nyisson, és külön ellenőrizze az átirányítást |
| docs/bemutato-specifikacio.md | a 10. pont elavult, hivatkozás erre a dokumentumra |
| docs/kartyacsomagok-specifikacio.md | 7.: a mérés kezdőpontja (7. itt) |
| docs/analitika-specifikacio.md | új és megszűnt események |

## 11. Tesztek

Egységteszt (a 3.2 tiszta függvénye):
- üres tárolás, gyökércím → átirányít;
- bármelyik jelző vagy tárolt állapot megvan → nem irányít át;
- `#haladas`, `?indulas=bemutato`, `?indulas=app`, bármilyen `?` → nem irányít át;
- a tárolás nem írható → nem irányít át;
- dev gyökércím → `bemutatkozas/` relatív cím (devben `/dev/bemutatkozas/`).

E2E (friss böngészőprofil):
- `/` → `/bemutatkozas/`; a Vissza gomb nem vezet újra átirányításba;
- Kipróbálom → app, a bemutató 1. lépése látszik, a cím `/`;
- újratöltés → app, nincs bemutató, nincs átirányítás;
- a bemutató közben bezárt lap, majd `/` → app, nincs átirányítás;
- a nyitóoldalt elhagyja kattintás nélkül, majd `/` → újra a nyitóoldal;
- meglévő app-állapottal → `/` rögtön az app;
- Súgó → Mi az Olvasóka? → nyitóoldal → Kipróbálom → app, bemutató nélkül;
- ugyanez `/dev/` alatt;
- offline (a service worker már települt): `/bemutatkozas/` megnyílik.

## 12. Nem része

- A nyitóoldal tartalmának változtatása (a vászon szerint).
- Videó: a nyitóoldalon nincs és nem is lesz videó.
- Társadalmi bizonyíték, vélemények.
- A régi `mangyal.github.io` címről érkezők külön kezelése.

## 13. Döntések (2026-12-09)

- A nyitóoldal videó helyett CSS-animációkat használ.
- Az app a `/` címen marad, a nyitóoldal új címet kap: `/bemutatkozas/`.
- Az üdvözlő ablak helyett átirányítás a nyitóoldalra, ugyanazzal a feltétellel (ahol ma az ablak megjelenne).
- Visszatérő böngészőn nincs átirányítás, egyenesen az app nyílik.
- Kattintás nélkül távozó szülő legközelebb is a nyitóoldalt látja; a jelző csak a Kipróbálom gombbal jön létre.
- A Kipróbálom gomb azonnal indítja a bemutatót, de csak akkor, ha még nem látta. A bemutatóból a Kihagyom gombbal lehet kilépni.
- Az appból a nyitóoldal csak a Súgóból érhető el.
- Kattintásszám: a szülő ma az üdvözlő ablakban kattint egyet, mostantól a nyitóoldalon. Új eszközön és privát ablakban sem lesz több kattintás.
## 14. Döntések a fejlesztés előtt (2026-12-09, második kör)

- Telepítve futó appnál nincs átirányítás (3.1).
- Az átirányítás feltétele az útvonaltól független: csak a `?` és a `#` számít (3.1, 1. pont).
- Az Umami előtti események sorba kerülnek, az appban is (7.).
- Az `og:` szövegek és címek a 8. pont szerint, mindkét oldalon `olvasoka.hu` címmel.
- A nyitóoldal az app manifestjét linkeli: a telepítés az appot adja (2.).
- A megvalósítás két PR-ban: előbb a nyitóoldal (még semmi nem vezet rá), utána az átirányítás és a belépési útvonal. Élesbe a kettő együtt megy.
- A `<storageKey>_elsokor` és a gyakorlónapok kulcsa nem számít az appban járásnak (3.1, 3. pont): ezeket az app minden betöltéskor létrehozza.
