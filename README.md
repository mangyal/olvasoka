# Olvasóka

Meixner-féle olvasásgyakorló elsősöknek. Betűk, szótagok és szavak, regisztráció nélkül. A szülő kiválaszt
egy vagy több kártyacsomagot (a táblázatban és a kódban: lista), a program
egyesével felvillantja a tételeket, a gyerek hangosan kimondja őket, a kör végén a gyerek jutalomjátékot választ: lufipukkasztás vagy panda-ugrálás.
Nincs hang, nincs pontozás; a kiejtést a mellette ülő szülő figyeli.

**Élő oldal:** https://mangyal.github.io/olvasoka/
**Fejlesztői változat:** https://mangyal.github.io/olvasoka/dev/ (piros „DEV” címke a fejlécben; a
`+N` utótag a még ki nem adott commitok száma, pl. `DEV · v1.0.1+5`)

## Listák szerkesztése

A kártyacsomagok az „Olvasóka - master sheet” Google táblázatban vannak, két fülön
([docs/lists-json-specifikacio.md](docs/lists-json-specifikacio.md)):

- **Kártyák** (`Lists`): oszloponként egy csomag. Az első sorban a csomag **azonosítója** (pl. `jatekhaz-p59-62`),
  alatta cellánként egy kártya. Az oszlopok sorrendje = a csomagok sorrendje az appban.
- **packs** (`Metadata`): csomagonként egy sor: `id`, `name` (a megjelenő név, nem kell egyedinek lennie),
  `stage` (`draft`, `dev` vagy `prod`), `default` (alapból kijelölt), `newLetters`, `description`.

Az app a táblázatot nem olvassa: a változás az **import** után kerül a dev oldalra, és az **élesítés** után
élesbe (lásd lent: *Kártyacsomagok: import, élesítés, visszaállítás*). Az import minden hibát cellával listáz,
és hiba esetén semmit nem ír.

A kártyák szabályai:

- A kártyák pontosan úgy jelennek meg, ahogy le vannak írva (kis- és nagybetű is).
- Nagybetű jelölése: a szó első betűje kapcsos zárójelbe kerül, kisbetűvel: `{m}i-ki`, `{sz}é-ke`,
  mondatban több is: `{l}a-li {m}a-mi.`. A program ettől nem írja nagybetűvel, csak a Megjelenés beállítása
  szerint körvonalasan mutatja; a `{m}i-ki` és a `mi-ki` ugyanaz a kártya. Szó közepén (`mi-{k}i`) és
  nagybetűvel (`{M}i-ki`) nem jelölhető: az import hibát jelez.
- Egy kártya legfeljebb 20 betű (graféma), mondat 80. Egy cella egy kártya: a vessző nem választ el, a kártya
  része. Az `a, á, e` ezért egy kártya; három kártyához három cella kell. Két kártya között nem lehet üres cella.
- Ami több szóból áll, az mondat (`a ló húz.`). A mondatban lehet vessző (`{k}a-ti, hív a pa-pa.`). A mondatok a
  szavak után, külön jönnek; takarásnál szavanként takarhatók; a Keresd meg!-ben nem szerepelnek.
- Ha egy kártya többször szerepel (pl. egy oldal végi ismétlő sor), a program a Felolvasásban annyiszor
  nagyobb eséllyel hozza, ahányszor le van írva. A felületen és a Keresd meg! kártyáin egyszer látszik.

A régi [`lists.txt`](lists.txt) és a régi két táblázat a takarításig (PR6) megmarad, de az app már nem használja.

A teszt néhány konkrét tételt is keres a listákban (`test/core.test.js`, `SAMPLES`). Ha egy listát
szándékosan átnevezel vagy kiveszel belőle egy ilyen tételt, ott is írd át.

## Jogi szövegek szerkesztése

Az impresszum (a felhasználási feltételekkel) és az adatkezelési tájékoztató szövege nem a kódban van, hanem
két Markdown-fájlban: [`jogi/impresszum.md`](jogi/impresszum.md) és [`jogi/adatkezeles.md`](jogi/adatkezeles.md).
Az oldalak (`/impresszum/`, `/adatkezeles/`) megnyitáskor ezeket töltik be. A szöveg módosításához csak a
`.md` fájlt kell szerkeszteni (GitHubon a ceruza ikonnal), kódot nem. Mint minden változás, ez is a dev-en
keresztül kerül élesbe.

- `#` az oldal címe (egy fájlban egy), `##` szakasz, `###` alszakasz.
- `- ` felsorolás (két szóköz behúzással egymásba ágyazható), `1. ` számozott lista.
- `**félkövér**`, `*dőlt*`, link: `[szöveg](https://…)`, vagy `<https://…>` és `<nev@domain.hu>`.
- Táblázat: `| a | b |` sorok, a fejléc alatt `| --- | --- |`. Telefonon soronként kártyaként jelenik meg.
- Nyers HTML nem megy át (szövegként jelenik meg).
- Módosításkor a „Hatályos: …” dátumot is írd át.

A teszt (`test/jogi.test.js`) ellenőrzi, hogy megvan a cím és a „Hatályos:” sor, és nem maradt kitöltetlen
`[szögletes zárójeles]` rész. Ha valami nem stimmel, a GitHub *Actions* fülén piros ✕ jelenik meg.

## Használat

| Billentyű | Gyakorlás közben |
|---|---|
| `Space` | következő tétel (az utolsón: jutalom) |
| `←` / `→` | előző / következő tétel |
| `↓` | szótag-takarás léptetése (kötőjeles tételnél; mondatban szavanként) |
| `P` | szünet / folytatás |
| `←` / `→`, `Space` | a kör végén: jutalom kiemelése, majd indítása (`Enter` és `↑` is indít) |
| `Esc` | vissza a szülői felületre |
| `Ctrl`+`Enter` | kör indítása a szülői felületen |

Első indításkor egy 4 lépéses bemutató (Első lépések) mutatja meg a listákat, a játékokat, a Haladást és az Indítás gombot: kis buborék a valódi kezelőelem mellett. Bármikor kihagyható (`Kihagyom` vagy `Esc`), és a böngésző megjegyzi; a Súgó **Bemutató újra** gombja újraindítja. Részletek: [`docs/bemutato-specifikacio.md`](docs/bemutato-specifikacio.md).

A beállítások a szülői felület jobb oldali paneljén vannak (tableten és telefonon a listák alatt), az
Indítás gomb mindig látszik. A gyakorlás billentyűit a panel **Így játsszátok** gombja mutatja.
A **Keresd meg!** fülön a program 4, 6 vagy 8 kártyát mutat a kijelölt listákból (telefonon legfeljebb 6).
Te kimondod az egyiket, a gyerek rábök; a program csak megjelöli, amire bökött, nem értékel. A nehézség
1–5 (1 = nagyon eltérő, 5 = nagyon hasonló elemek), alapból 1, utána a legutóbbi marad.
Billentyűk: `Space`/`→` következő feladat, `←` előző, kattintás jelöl, `Esc` kilépés. Érintőképernyőn (pl. fekvő iPad) az
oldalsávban koppintással több lista is kijelölhető; telefonon a listák egy lenyíló sorból nyíló lapon
választhatók.

A Felolvasás köre csoportonként jön, ebben a sorrendben: magánhangzók, mássalhangzók, VC szótagok (`ók`),
CV szótagok (`fa`), egyéb szótagok, a szavak szótagszám szerint, végül a mondatok szószám szerint. A **Kevert sorrend** jelölőnégyzettel
a betűk, szótagok és szavak összekeverve jönnek. Ugyanaz a tétel sosem jön kétszer egymás után.
A Keresd meg! egy feladata mindig csak egy csoport tételeiből áll.

A **Megjelenés** sorban (a „Kártyák” cím alatt, minden nézetben összecsukva; kattintásra nyílik) a betűk
Meixner-féle színezése (magánhangzó kék, zöngés mássalhangzó piros, zöngétlen zöld; a besorolás a
`hangok.json`-ban) és a listában `{m}i-ki` alakban jelölt nagybetűk körvonalas jelölése kapcsolható be.
Mindkét játékra és az előnézetre érvényes, és megmarad. Hogy éppen mit mutat, azt a Minta sor
mutatja a kijelölt csomagok tételeivel.

A „Kártyák” oszlop **Betűk · Szótagok · Szavak · Mondatok** gombjaival (a ▾ alatt magánhangzók /
mássalhangzók, illetve CV, VC és egyéb szótagok) kiválasztható, mely tételtípusok jöhetnek elő a kijelölt
csomagokból. Csak a csomagokban meglévő típusok gombja látszik. A szűrő mindkét játékra érvényes, megmarad, és
a felület minden száma (csomagok, előnézet, számláló) a szűrés utáni tételeket számolja.

A felvillanási idő 0–25 mp; **0 = kézi léptetés**, a tétel addig látszik, amíg nem lépsz tovább. A tételek közti szünet 0, 0,5, 1, 2 vagy 3 mp.
Kötőjellel tagolt tételnél (`ka-ta`) a szótagok egyenként letakarhatók: kattints vagy koppints a
szótagra, vagy nyomd a `↓`-t (egész → csak az 1. szótag → … → csak az utolsó → egész). Az első takarás
megállítja az időt; a következő tételnél minden szótag újra látszik.

A beállítások az adott böngészőben maradnak meg.

**Haladás** (fejléc): négy csoport (Megy, Még bizonytalan, Még gyakorolni kell, Kevés adat), mindegyik egy
mondattal elmagyarázva; csoportonként az összes tétel, és tételenként a fő ok. Csak a meglévő mozdulatokból
számol (lapozás, visszalépés, takarás, megállítás és ezek ideje), a tempót a gyerek saját tempójához méri; a
helyességet nem tudja, azt a szülő hallja. Az adatok csak az adott eszközön vannak, fiók nélkül. A küszöbök a
[`haladas.json`](haladas.json)-ban (a szülő nem látja); teszteléshez a `DEV_PROGRESS_SKIP_DAY_RULES` változó
kikapcsolja a napszámon alapuló szabályt (`min_nap`, lásd lent). Részletek: [`docs/haladas-specifikacio.md`](docs/haladas-specifikacio.md).

## Felépítés

Statikus oldal, build lépés és függőségek nélkül; natív ES modulok.

```
index.html          markup
impresszum/, adatkezeles/  a jogi oldalak (a szöveg a jogi/*.md-ből, docs/jogi-szovegek-specifikacio.md)
bemutatkozas/       a nyitóoldal, statikus oldal saját CSS-sel (docs/nyitooldal-specifikacio.md)
jogi/               a jogi szövegek Markdownban (README: Jogi szövegek szerkesztése)
lists.txt           a régi listák (az app nem használja; takarítás: PR6)
parok.json          Keresd meg!: hasonló betűpárok, költségek, nehézségi görbe (docs/keresd-meg-heurisztika.md)
hangok.json         betűszínezés: magánhangzók, zöngés és zöngétlen mássalhangzók (docs/megjelenes-specifikacio.md SZ-3)
haladas.json        Haladás: a szűrés és a csoportok küszöbei (docs/haladas-specifikacio.md, 7.)
css/                tokens · szülői felület · gyakorló és jutalom nézet · Haladás · bemutató
js/version.js       a program verziója (fejlécben látszik, kiadáskor léptetni)
js/core/            tiszta, DOM-mentes logika (Node-ban tesztelve)
  groups.js           tételcsoportok (magánhangzó, mássalhangzó, VC, CV, egyéb szótag, szó szótagszám szerint)
  sequence.js         a Felolvasás köre: súlyozott húzás, csoportonkénti sorrend, szomszédsági szabály
  round.js            a gyakorlókör állapotgépe (időzítés, szünet, navigáció)
  items.js            tételek tisztítása
  snapshot.js         a lists.json olvasása és csomagjai (sorrend, azonosság, jelölés, hosszkorlát)
  lists-json.js       a táblázat validálása és a snapshot generálása (import, élesítés)
  lists.js            a régi lists.txt és táblázat értelmezése (PR6-ig)
  marks.js            nagybetű-jelölés a listában ({m}i-ki): leválasztás és ellenőrzés
  hangok.js           betűszínezés: a hangok.json ellenőrzése, betűk és megjelenítési darabok
  look.js             Megjelenés: a Minta tételei és a telefonos összegzés
  type-filter.js      tételszűrő: típusok, chipek állapota, szűrés
  csv.js              CSV-olvasó
  markdown.js         a jogi oldalak kis Markdown-értelmezője (biztonságos HTML)
  source.js           régi forrás: táblázat, tartalékként lists.txt (az app nem használja; PR6-ig)
  tour.js             Első lépések: megjelenítési feltétel, célelem, szövegek, a buborék helye
  selection.js        listák kijelölése
  drift.js            a jutalom lufijainak mozgása
  hop.js              a panda-ugrálás pályája és mozgása
  choose.js           a jutalomválasztó lépés-logikája (a gyerek választ)
  rewards.js          a jutalomjátékok; ?jutalom=lufi|panda rögzít, a választó kimarad
  cover.js            szótag-takarás
  settings.js         beállítások és a helyi tárolás sémája
  progress.js         a gyakorlás haladásjelzője (pöttysor / sáv)
  grid.js             Keresd meg!: rácsösszeállító heurisztika és kalibrálás
  find.js             Keresd meg!: feladatok és a kör lépés-logikája
  env.js              éles/dev környezet, tárolási nevek
  config.js           a táblázat címei és a Haladás napszabály-kapcsolója környezetenként (kiadáskor repository variable-ökből)
  practice-log.js     Haladás: a Felolvasás kör naplóeseményei a reducer átmeneteiből
  exposures.js        Haladás: mellényomás-szűrés, megjelenések, napi tételösszesítők
  list-identity.js    Haladás: listaazonosság (átnevezett lista felismerése)
  mastery.js          Haladás: csoportok és okok, szokásos tempó, a nézetek adatai
  haladas-texts.js    Haladás: a felület szövegei egy helyen
  haladas-config.js   Haladás: a haladas.json ellenőrzése és alapértékei
js/data/            localStorage, a Haladás naplója (progress-log.js), a listák letöltése, anonim statisztika (analytics.js)
js/ui/              szülői felület, gyakorlás, Keresd meg!, Haladás nézet, jutalomválasztó, jutalmak (lufi, panda, konfetti), bemutató
js/jogi.js          a jogi oldalak betöltője
js/font.js          betűtípus-kapu (Arial, ha nincs: Arimo)
js/main.js          indítás
test/               node --test
```

## Specifikáció

A követelmények, döntések és elfogadási kritériumok: [`docs/specifikacio.md`](docs/specifikacio.md).
A Haladás nézet: [`docs/haladas-specifikacio.md`](docs/haladas-specifikacio.md).
A jogi oldalak: [`docs/jogi-szovegek-specifikacio.md`](docs/jogi-szovegek-specifikacio.md).

## Fejlesztés

```sh
npm ci                      # a fejlesztői eszközök a package-lock.json-ban rögzített verzióval (Node 22+)
node --test                 # tesztek
npm run lint                # ESLint (eslint.config.js)
npm run typecheck           # típusellenőrzés: új típushiba nem kerülhet be (tsconfig.json, typecheck-baseline.json)
npx playwright install chromium   # egyszer, az e2e tesztek böngészője
npm run layout              # elrendezés-teszt headless Chrome-mal (e2e/layout.mjs)
cp test/fixtures/lists-json/app.json lists.json   # egyszer: a csomagok helyi mintája (nincs a repóban)
python3 -m http.server      # helyi futtatás: http://localhost:8000
```

**Eszközök és verziók.** A fejlesztői eszközök (ESLint, TypeScript, Playwright) pontos verziója a
`package.json`-ban és a `package-lock.json`-ban rögzített; a CI `npm ci`-vel ugyanezt telepíti. Frissítés
külön PR-ban: `npm i -D -E playwright@<verzió>`, és a tesztek zöldek legyenek.

**Típusellenőrzés.** Egyelőre csak a `js/core`, laza módban. A meglévő hibák számát fájlonként a
`typecheck-baseline.json` rögzíti: több nem lehet, kevesebb igen. Ha javítottál, rögzítsd:
`npm run typecheck -- --update`.

Az oldal csak HTTP-n keresztül fut: fájlként (dupla kattintással) megnyitva a böngésző nem tölti be
a modulokat. A csomagok a `lists.json`-ból jönnek, ami nincs a repóban (a kiadás illeszti be): helyi
futtatáshoz másold a tesztek mintáját: `cp test/fixtures/lists-json/app.json lists.json` (a `.gitignore`
miatt nem kerül commitba). A tesztek minden pushnál GitHub Actionsben is lefutnak.

## Környezetek és kiadás

| Ág | Cím | Szerep |
|---|---|---|
| `main` | https://mangyal.github.io/olvasoka/ | éles, ezt használják |
| `dev` | https://mangyal.github.io/olvasoka/dev/ | fejlesztői, itt kell kipróbálni |

1. **Fejlesztés:** új ág a `dev`-ből (`feat/…`, `fix/…`), PR a `dev`-be. Összevonás után kb. 1 perc
   múlva a dev oldalon látszik.
2. **Kipróbálás** a dev oldalon, tableten/telefonon is. A dev telepítve „Olvasóka DEV” néven, sötét
   ikonnal jelenik meg, a beállításai az élestől függetlenek.
3. **Kiadás (egy gombnyomás):** Actions → *Kiadás egy gombnyomással* → *Run workflow* (ág: `main`),
   lépés: `patch` (javítás), `minor` (új funkció) vagy `major`. A workflow:
   - **Verzió-PR** (`release/vX.Y.Z` → `dev`): lépteti a verziót, megvárja a *Tesztek*-et, összevonja,
   - **Kiadási PR** (`dev` → `main`, „Kiadás vX.Y.Z”): ha **minden** kötelező ellenőrzés zöld (`test`,
     `layout`, `e2e`, `check`), **merge committal** összevonja,
   - megvárja a *Kiadás (GitHub Pages)* futást (kiadás, füstteszt, `vX.Y.Z` tag).

   Megáll, ha a `main`-en olyan változás van, ami a `dev`-ből hiányzik (előbb a *Dev szinkron* PR), ha
   nincs mit kiadni, vagy ha bármelyik ellenőrzés piros. Hiba után újrafuttatható.

   Kell hozzá a `RELEASE_TOKEN` secret: fine-grained personal access token csak erre a repóra
   (*Contents*, *Pull requests*, *Workflows*: Read and write). A GITHUB_TOKEN-nel nyitott PR és
   összevonás nem indít workflow-t, így a kötelező ellenőrzések sem futnának le.
4. **Visszavonás:** a `main`-en a kiadás merge commitjának *Revert*-je; kb. 1 perc múlva a régi változat fut.
5. **Sürgős javítás:** `hotfix/…` ág a `main`-ből, PR a `main`-be (verzióléptetéssel).

**Dev szinkron:** a *Dev szinkron (main → dev)* workflow figyeli, hogy a `main` változásai (hotfix,
infra) bekerültek-e a `dev`-be. Ha nem, issue-t nyit egy linkkel a `main` → `dev` PR-hoz; azt megnyitod
és összevonod, az issue pedig magától lezárul. Sima kiadás után nincs teendő.

**Füstteszt kiadás után:** minden kiadás után az *Kiadás (GitHub Pages)* workflow `smoke` lépése headless
Chrome-mal megnyitja az élő oldalt (`e2e/smoke.mjs`), és ellenőrzi: a `/` éles (nincs DEV címke), a
`/dev` és a `/dev/` a dev oldalra visz (DEV címke, telepített éles service workerrel is), mindkettőn
van verziószám, és a dev verziója ≥ az élesé. Ha piros: a GitHub e-mailt küld; ha a dev régebbi,
nézd meg a *Dev szinkron* issue-t. Helyben: `npm ci && npx playwright install chromium && npm run smoke`.

**Mi kerül ki az oldalra:** csak a futáshoz kellő fájlok. A `docs/`, a `test/`, az `e2e/`, a README és a
fejlesztői beállítások (`package.json` stb.) kimaradnak (`deploy.yml`, *Csak a futáshoz kellő fájlok* lépés). Új, csak a
fejlesztéshez kellő mappát vagy fájlt ott is fel kell venni. A `jogi/*.md` kell az Impresszumhoz és az Adatkezeléshez.

A main-be csak `dev`, `hotfix/*` vagy `infra/*` ágból mehet PR (`.github/workflows/release-check.yml`).
Az `infra/*` a workflow-k és a kiadási eszközök módosítására való: mivel egy push a saját ágának
`deploy.yml`-jét futtatja, ezek a változtatások közvetlenül a `main`-be menjenek (a `dev`-be a
*Dev szinkron* issue linkjével kerül át).

**A listák táblázata környezetenként** GitHub repository variable-ökből jön: Settings → Secrets and
variables → Actions → *Variables* fül → *New repository variable*.

| Változó | Mire való | Ha nincs beállítva |
|---|---|---|
| `PROD_SHEET_CSV_URL` | az éles táblázat „Közzététel az interneten” CSV címe (`…/pub?output=csv`) | a `js/core/config.js` alapértéke |
| `PROD_SHEET_EDIT_URL` | az éles táblázat szerkesztő címe (a felületen már nincs rá link, 2026-11-18) | a `js/core/config.js` alapértéke |
| `DEV_SHEET_CSV_URL` | a dev táblázat CSV címe | az éles cím |
| `DEV_SHEET_EDIT_URL` | a dev táblázat szerkesztő címe | az éles cím |
| `DEV_PROGRESS_SKIP_DAY_RULES` | `true`: a Haladás nézet napszabálya (`min_nap`) kimarad (teszteléshez: napvárás nélkül besorol, de a `min_alkalom` alkalomszám ilyenkor is kell) | kikapcsolva |
| `PROD_PROGRESS_SKIP_DAY_RULES` | ugyanez élesben; ha `true`, a kiadás figyelmeztetést ír | kikapcsolva |
| `PROD_UMAMI_WEBSITE_ID` | az éles Umami webhely azonosítója (anonim statisztika, [docs/analitika-specifikacio.md](docs/analitika-specifikacio.md)) | a `js/core/config.js` alapértéke |
| `DEV_UMAMI_WEBSITE_ID` | a dev külön Umami webhelyének azonosítója; nem lehet azonos az élessel | a dev nem küld statisztikát |

A változó módosítása magától nem ad ki új változatot: utána Actions → *Kiadás (GitHub Pages)* →
*Run workflow* (ág: `main`). A futás naplójában az *A táblázat címei* lépés kiírja, melyik cím honnan
jött. A címek nem titkosak (a böngészőben úgyis látszanak), ezért változó, nem secret. Helyi
futtatáskor és a tesztekben a `js/core/config.js` alapértékei érvényesek.

### Kártyacsomagok: import, élesítés, visszaállítás

A listák JSON snapshotként jutnak az appba ([docs/lists-json-specifikacio.md](docs/lists-json-specifikacio.md)).
Egy Google táblázat van mindkét környezethez (kártyák fül + `packs` fül, csomagonként `stage`: `draft`,
`dev` vagy `prod`). A snapshotok a kódot nem tartalmazó `lists-data` ágon vannak (`dev.json`,
`prod.json`, `prod.prev.json`); a *Kiadás (GitHub Pages)* workflow illeszti be őket `lists.json`-ként
abba a kódfába, amely már a JSON-ból tölt. A régi (lists.txt-s) kódfa nem kap semmit.

Mindhárom workflow kézi: Actions → … → *Run workflow* (ág: `main`). Egyszerre csak egy fut, a végén
mindegyik elindítja a *Kiadás (GitHub Pages)* workflow-t.

| Workflow | Mit csinál |
|---|---|
| *Listák importálása (dev)* | letölti a táblázatot, validál (hiba esetén mindet listázza, cellával), a dev kódfán adat-füstteszt, a különbség az összesítőben, majd `dev.json`. Hibánál semmi nem íródik. |
| *Listák élesítése (prod)* | a táblázatot nem olvassa: a tesztelt `dev.json` prod csomagjaiból `prod.json`, az előző `prod.json` → `prod.prev.json`. A futtatás maga a jóváhagyás. |
| *Listák visszaállítása (prod)* | felcseréli a `prod.json`-t és a `prod.prev.json`-t (újrafuttatva vissza). A második élesítéstől érhető el. |

| Változó | Mire való |
|---|---|
| `LISTS_SHEET_CARDS_CSV_URL` | a kártyák fül közzétett CSV címe (`…/pub?gid=…&single=true&output=csv`) |
| `LISTS_SHEET_PACKS_CSV_URL` | a `packs` fül CSV címe; ugyanannak a fájlnak kell lennie, csak a `gid` tér el |

Beállítás: Fájl → Megosztás → Közzététel az interneten → fülenként CSV, „Automatikus újraközzététel
módosításkor” bekapcsolva. Fül törlése és újralétrehozása után a `gid` megváltozik, a változót frissíteni
kell. A Google a CSV-t kb. 5 percig gyorsítótárazza: szerkesztés után néhány percet érdemes várni az importtal.

Helyi próba (hálózat nélkül): `node .github/scripts/lists.mjs import --data <mappa> --cards-file k.csv --packs-file p.csv`.

### GitHub beállítások

- Settings → Pages → *Build and deployment* → Source: **GitHub Actions**.
- Settings → Branches (vagy Rules → Rulesets) a `main`-re: PR kötelező, a *Kiadás ellenőrzése* és a
  *Tesztek* ellenőrzésnek zöldnek kell lennie, közvetlen push tiltva.
- Rules → Rulesets → `lists-data` (cél: `refs/heads/lists-data`): törlés és force push tiltva. Erre az ágra
  csak a három listák-workflow ír.
