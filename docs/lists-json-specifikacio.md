# Olvasóka: kártyacsomagok JSON adatmodellje

**Állapot:** elfogadva (2026-12-08)
**Hatókör:** adatmodell, Google Sheet szerkezet, import/élesítés/visszaállítás workflow-k, a deploy átállítása, az app betöltőjének átállítása (csomag-azonosító alapú belső azonosság), az Adatkezelési tájékoztató frissítése. **Látható UI-változás:** csak a csomagok sorrendje (a sheet oszlopsorrendje) és a tartalék-jelzés (F-L13) megszűnése. Az új mezők megjelenítése későbbi feladat.

## 1. Háttér és cél

A mai működés (a `dev` ág kódja alapján):
- Az app **futás közben** tölti le a Google Sheet CSV-jét (`js/core/source.js`), tartalékként a repó `lists.txt`-jét. Build-time snapshot nincs (az 1. decemberi terv nem valósult meg).
- Két sheet van (dev, prod), a címek repository variable-ökből jönnek (`PROD_SHEET_*`, `DEV_SHEET_*`).
- Az alapból kijelölt csomagot a 2. sor TRUE/FALSE cellája jelöli.
- Az app a csomagokat **névsorba rendezi** (`lists.js`, `byName`), a sheet oszlopsorrendje nem számít.
- A csomagok azonossága az appban a név (`nameKey`): kijelölés, alapból kijelölt, utoljára kijelölt, haladási listaazonosság.

Cél:
- egyetlen Google Sheet mindkét környezethez, csomagonkénti `stage` mezővel,
- verziózott JSON snapshot, a kódtól külön ágon (`lists-data`), a deploy illeszti be,
- prodra csak a devben tesztelt snapshot kerülhet, emberi jóváhagyással,
- egy lépésben visszaállítható prod,
- az app futás közben semmit nem kér le a Google-től,
- a csomagok sorrendje = a sheet oszlopsorrendje,
- a csomagok azonossága az appban a csomag-azonosító (`id`), a név nem egyedi.

## 2. Google Sheet szerkezet

Egy sheet, két fül.

### 2.1 Kártyák fül (csomagonként egy oszlop)

| Sor | Tartalom |
|---|---|
| 1. sor | **csomag-azonosító** (pl. `l12`), nem a csomag neve |
| 2. sortól | kártyák, cellánként egy kártya |

- Az oszlopok sorrendje = a csomagok sorrendje az appban. Az app nem rendez.
- Egy cella = egy kártya; a vessző a kártya része lehet (`{k}a-ti, hív a pa-pa.`).
- Az ismétlődő kártyák megmaradnak (súlyozás).
- Az oszlop végi üres cellák nem számítanak.
- A 2. sori TRUE/FALSE jelölő megszűnik (utódja a `packs` fül `default` oszlopa).

### 2.2 `packs` fül (csomagonként egy sor)

| Oszlop | Kötelező | Formátum | Jelentés |
|---|---|---|---|
| `id` | igen | `[a-z0-9-]+`, egyedi | egyezik a kártyák fül 1. sorával; **soha nem változik**, ez a csomag azonossága |
| `name` | igen | szöveg, **nem kell egyedinek lennie** | a csomag megjelenő neve |
| `stage` | igen | `draft` \| `dev` \| `prod` | hova kerül ki (lásd 2.3) |
| `default` | nem | `TRUE` / üres | alapból kijelölt csomag |
| `newLetters` | nem | szóközzel elválasztott betűk, pl. `m a sz` | a csomag új betűi; a többjegyű betű egy elem |
| `description` | nem | szöveg | rövid, szülőknek szóló leírás; hosszkorlát egyelőre nincs |

A `packs` fül sorrendje nem számít, a sorrendet a kártyák fül oszlopsorrendje adja.

Egy csomag átnevezése: a `name` változik, az `id` nem. Egy `id` megváltoztatása az appnak új csomagot jelent.

### 2.3 Stage szemantika

| `stage` | dev snapshot | prod snapshot |
|---|---|---|
| `draft` | nem | nem |
| `dev` | igen | nem |
| `prod` | igen | igen |

A prod mindig a dev részhalmaza.

## 3. JSON séma

```json
{
  "schemaVersion": 1,
  "environment": "dev",
  "generatedAt": "2026-12-07T20:00:00Z",
  "sourceGeneratedAt": null,
  "packs": [
    {
      "id": "l12",
      "name": "…",
      "stage": "prod",
      "default": true,
      "newLetters": ["m", "sz"],
      "description": "…",
      "cards": ["{m}a-ma", "ma", "ma", "a ló húz."]
    }
  ]
}
```

- `environment`: `dev` vagy `prod`.
- `sourceGeneratedAt`: devben `null`; prodban annak a dev snapshotnak a `generatedAt` értéke, amelyből élesítettük.
- `packs`: a kártyák fül oszlopsorrendjében.
- `default`: mindig boolean. `newLetters`: mindig tömb (lehet üres). `description`: string vagy `null`.
- `cards`: a kártya szövege a jelölésekkel együtt (`-`, `{x}`), **ugyanazzal a tisztítással, amit az app ma is végez** (`cleanItem`: NFC, trim, belső szóközök egyre vonva). Így a JSON-ban álló szöveg pontosan az, amit az app kulcsként lát. A jelöléseket továbbra is az app értelmezi (`parseMarks`). A haladási adatok kulcsa nem változik.
- `schemaVersion`: egész szám. Az app csak az általa ismert verziót tölti be (`SUPPORTED_SCHEMAS = [1]`).
- `stage`: az appnak nem kell. A dev snapshotban azért szerepel, mert az élesítés ebből (és nem a sheetből) választja ki a prod csomagokat. A prod snapshotban mindig `prod`; azért marad, hogy a két fájlnak egy sémája, egy olvasója és egy validátora legyen.

### 3.1 Karakterkódolás és emojik

- A CSV letöltés, a validátor és a JSON írás végig UTF-8. Az emojik (ZWJ-szekvenciák, bőrszín-módosítók, variációs szelektorok, zászlók) veszteség nélkül kerülnek a JSON-ba. Az NFC normalizálás az emojikat nem változtatja meg.
- `name` és `description` mezőben emoji megengedett.
- Kártyákban az emoji megengedett, bárhol a szövegben, és változatlanul kerül a JSON-ba. Az app emoji-kezelése (megjelenítés és kártya-logika) nem része ennek a feladatnak.
- A csomag `id` mezőjében emoji nem lehet (a formátum kizárja).
- A `{}` jelölés szabálya a mai `parseMarks` szabálya: a zárójelben pontosan egy **magyar betű** áll (a többjegyű betű egy betű: `{sz}ó` jó, `{s}zó` hibás), kisbetűvel, szó elején. Ezt nem graféma-alapon kell számolni.
- Teszt fixture: legalább egy emojit tartalmazó csomagnév, leírás és kártya, köztük egy ZWJ-szekvencia (pl. 👨‍👩‍👧).

### 3.2 Hosszkorlát

- Mondat (több szóból álló kártya): legfeljebb **80** graféma-klaszter.
- Minden más kártya (betű, szótag, szó): legfeljebb **20** graféma-klaszter.
- A számolás graféma-klaszterekben történik (`Intl.Segmenter`), egyetlen közös függvénnyel, amelyet a validátor és az app is használ (a mai `maxLenOf` és `[...item].length` helyett). Így amit az import elfogad, azt az app sem dobja el.

## 4. Validáció (fail hard)

Bármely hiba esetén **nem íródik snapshot**, a workflow sikertelen, és a logban **az összes hiba** listázva van, cella-hivatkozással (fül, oszlop, sor).

A hibák strukturált objektumok (`{ code, tab, col, row, message }`); a tesztek a `code`-ot ellenőrzik, nem az üzenet szövegét.

Hibák:
1. Kártyák fül oszlopa, amelyhez nincs `packs` sor.
2. `packs` sor, amelyhez nincs oszlop.
3. Ismétlődő `id` (bármelyik fülön). Az ismétlődő `name` **nem** hiba.
4. Érvénytelen `id` formátum, hiányzó `name`, érvénytelen `stage`, érvénytelen `default` érték.
5. `newLetters` olyan elemet tartalmaz, amely nincs a repó betűkészletében (`hangok.json`, illetve a beépített osztályozás).
6. Üres csomag (nincs kártyája), a `draft` csomagokat is beleértve.
7. Hibás jelölés egy kártyában (a `parseMarks` szerint): le nem zárt vagy egymásba ágyazott `{}`, `{}` nem szó elején (pl. `mi-{k}i`), a zárójelben nem egy magyar betű vagy nagybetű; továbbá sortörés a cellában, üres cella két kártya között (lyuk az oszlopban).
8. Túl hosszú kártya (3.2).
9. A dev kimenetben nincs `default` csomag.
10. A prod kimenetben van csomag, de nincs köztük `default`. (Az import a prod részhalmazt is felépíti és ellenőrzi, így a hiba már importkor kiderül, nem élesítéskor.)

A validátor és a JSON-generátor egy önálló, tiszta modul a `js/core` alatt (Node-ban és böngészőben is fut), és a kártyák tisztítására, jelölésére és hosszára az app saját függvényeit használja. Ugyanezt használja az import és az élesítés.

## 5. Adattárolás és workflow-k

### 5.1 A `lists-data` ág

A snapshotok nem a `dev` és `main` ágon vannak, hanem egy külön, kódot nem tartalmazó ágon:

```
lists-data/
  dev.json          a dev snapshot
  prod.json         az aktuális prod snapshot
  prod.prev.json    az előző prod snapshot (visszaállításhoz)
```

Miért: így a listák kiadása független a kód kiadásától (nincs verzióléptetés, release-check, dev szinkron, ruleset-ütközés), és a release PR (`dev` → `main`) nem írhatja felül a prod snapshotot.

- A `lists-data` ágra csak a három workflow ír. Ruleset: törlés és force push tiltva.
- A három workflow közös concurrency csoportban fut (`lists`), egyszerre csak egy.
- Mindhárom a commit után elindítja a Kiadás (GitHub Pages) workflow-t (`gh workflow run deploy.yml`).
- Mindhárom kézi indítású, és a `main` ágon kell lenniük (`workflow_dispatch`).

### 5.2 Listák importálása (dev)

1. Letölti a két fület (CSV export, `LISTS_SHEET_CARDS_CSV_URL`, `LISTS_SHEET_PACKS_CSV_URL`).
2. Validál (4. pont), a dev és a prod részhalmazra is.
3. Felépíti a dev snapshotot (`dev` és `prod` stage-ű csomagok).
4. **Adat-füstteszt** (Playwright, kb. 1 perc): az appot az új snapshottal betölti, és ellenőrzi, hogy minden csomag a helyes kártyaszámmal megjelenik, nincs betöltési hiba, és egy Felolvasás kör elindul az alapból kijelölt csomagokkal. Hibánál nincs commit.
5. A job summary-ban különbség az előző dev snapshothoz képest: új, törölt, átnevezett csomagok, stage-változások, kártyaszám-változások csomagonként.
6. Commit a `lists-data` ágra (`dev.json`), majd deploy.

Megjegyzés: a Google a közzétett CSV-t kb. 5 percig cache-eli, és a két fül külön töltődik le. Közvetlenül szerkesztés után az import régi tartalmat kaphat, vagy a két fül eltérése miatt hibát jelezhet. Ilyenkor néhány perc múlva újra kell futtatni. A különbség-összesítőből látszik, mi került be.

### 5.3 Listák élesítése (prod)

1. **Nem olvassa a sheetet.** Forrás: `lists-data/dev.json`.
2. Újravalidálja a dev snapshotot.
3. Megtartja a `prod` stage-ű csomagokat; `environment: "prod"`, `sourceGeneratedAt` = a dev `generatedAt`.
4. Hiba, ha nincs prod csomag, vagy nincs köztük `default`.
5. A job summary-ban különbség a jelenlegi prod snapshothoz képest.
6. A jelenlegi `prod.json`-t átmásolja `prod.prev.json`-ba, majd megírja az újat. Első élesítéskor a másolás kimarad, ez nem hiba.
7. Commit, majd deploy.

A kézi indítás maga a jóváhagyás; prodra semmi nem kerül automatikusan.

### 5.4 Listák visszaállítása (prod)

- Felcseréli a `prod.json` és `prod.prev.json` tartalmát (egy lépés vissza; ismételt futtatás = újra előre), majd deploy.
- Hiba, ha nincs `prod.prev.json`.

### 5.5 Deploy

A Kiadás workflow (`deploy.yml`) a build során:
1. Kiveszi a `lists-data` ágat.
2. Az a kódfa, amely már a JSON-betöltőt tartalmazza, megkapja a saját snapshotját: `dev.json` → `site/dev/lists.json`, `prod.json` → `site/lists.json`. A még régi (lists.txt-s) kódfa nem kap semmit.
3. Ellenőrzi, hogy a snapshot `schemaVersion`-je szerepel-e az adott kódfa `SUPPORTED_SCHEMAS` listájában. Ha nem, vagy a snapshot hiányzik, a deploy megáll.
4. A Keresd meg! kalibrálás (`calibrate.mjs`) a beillesztett `lists.json`-ból dolgozik, nem a sheetből.

A `deploy.yml` módosítása a meglévő szabály szerint `infra/*` ágon, közvetlenül a `main`-re megy, utána `main` → `dev` szinkron.

### 5.6 Konfiguráció

- Új repository variable-ök: `LISTS_SHEET_CARDS_CSV_URL`, `LISTS_SHEET_PACKS_CSV_URL`. A workflow ellenőrzi, hogy Google táblázat CSV címek-e, és hogy **ugyanannak a fájlnak** a két fülére mutatnak (azonos fájlazonosító a `/d/e/<azonosító>/pub` részben). Ha nem, letöltés előtt hibával áll meg.
- Beállítás: egy Google fájl, két fül. Fájl → Megosztás → Közzététel az interneten → fülenként CSV, „Automatikus újraközzététel módosításkor” bekapcsolva. A két cím csak a `gid` paraméterben tér el. A `gid` a fül átnevezését és átrendezését túléli, a fül törlését és újralétrehozását nem: ilyenkor a változót frissíteni kell.
- A régi `PROD_SHEET_*` és `DEV_SHEET_*` változók a takarításig (PR6) maradnak, mert egy app-revert esetén a régi app ezekből olvas.

## 6. App változások

### 6.1 Betöltés

- A betöltő a `lists.json`-t olvassa (`js/core/snapshot.js`), a sheet és a `lists.txt` helyett. Nincs fallback a sheetre vagy a `lists.txt`-re.
- Az alfabetikus rendezés megszűnik: a csomagok a snapshot sorrendjében jelennek meg.
- `newLetters` és `description` betöltődik, de a UI nem jeleníti meg. A csomagnevek egyelőre változatlanok.
- Ismeretlen `schemaVersion` vagy hibás JSON: a mai betöltési hiba-kezelés szerinti üzenet.
- Offline: a mai módon a legutóbb letöltött példány jelenik meg (F-L9).
- A letöltött snapshot új mezőben tárolódik (pl. `listsCache: { schemaVersion, generatedAt, text }`). A régi `cache` mezőt az új verzió nem írja és nem olvassa: így egy app-revert után a régi verzió nem próbál JSON-t `lists.txt`-ként értelmezni. A `generatedAt` változásakor az új snapshot lép a régi helyére.
- A service worker a `lists.json`-t ugyanúgy nem kezeli, mint ma a `lists.txt`-t.
- A tartalék-jelzés (F-L13, „a csomagok a tartalék lists.txt-ből jöttek”) megszűnik.
- A kártya-hosszkorlát a 3.2 szerinti közös függvényt használja.

### 6.2 Csomag-azonosság

A belső azonosság a név helyett a csomag `id`. **Haladási adat nem veszhet el.**

- A kijelölés, az alapból kijelölt és az utoljára kijelölt csomagok `id` szerint tárolódnak. Az első betöltéskor a tárolt nevek egyszer `id`-re alakulnak (név szerinti egyezés), így a szülő legutóbbi kijelölése megmarad.
- A kártyaszintű haladás a kártya szövegéhez kötődik; ez a változás nem érinti.
- A haladási napló listarekordjai új mezőt kapnak: `packId`. A kódolt formátumban (`progress-codec.js`, pozíciós tömb) a 6. elem, így a meglévő mezők nem változnak.
  - Első betöltéskor a rekordok a mai módon, név szerint párosodnak, és megkapják a `packId`-t.
  - Utána a párosítás először `packId` szerint történik, a mai név- és átfedés-alapú párosítás csak tartalék.
  - Rekord nem törlődik (a már nem látható csomagok rekordjai megmaradnak, mint ma).
- Visszalépés: a régi verzió a rekordokat olvassa, a `packId`-t figyelmen kívül hagyja, mentéskor elhagyja. Az új verzió következő betöltéskor név szerint újra párosít. Csak az a ritka eset veszíthet listaszintű történetet, ha a visszalépés idején két azonos nevű csomag van.

### 6.3 A listákat használó egyéb részek

- `calibrate.mjs`: `lists.json`-ból olvas (5.5).
- E2E és layout tesztek, `haladas-seed.mjs`: a `lists.txt` helyett egy fixture snapshotból dolgoznak, amelyet a tesztszerver `lists.json`-ként szolgál ki.
- `README.md` és `docs/specifikacio.md` (3.1a, 3.2, F-L1d, F-L13): frissítendő.

## 7. Migráció (egyszeri)

**Tartalomfagyasztás:** a migráció kezdetétől (1. lépés) a sikeres prod-ellenőrzésig (10.4) a régi dev és prod sheet nem szerkeszthető. A régi sheetek a takarításig (PR6) közzétéve, érintetlenül megmaradnak.

A migráció kézi (döntés 2026-12-08); migrációs szkript nincs.

1. Miklós kézzel elkészíti az egyesített sheetet a két mai sheetből (2. pont szerkezete):
   - kártyák fül: a dev sheet oszlopsorrendjében; a csak prodban létező csomagok a végére kerülnek; a 2. sori TRUE/FALSE jelölő kimarad,
   - `packs` fül: `id` (a névből, ékezet nélkül, ütközésnél sorszámmal), `name` = mai oszlopcím, `stage` = `prod`, ha a prod sheetben is szerepel, különben `dev`, `default` = a mai 2. sori jelölő alapján.
2. Ha egy csomag (név szerint) mindkét sheetben szerepel, de a kártyái eltérnek, Miklós dönti el, melyik változat kerül át. A `default` értékeket Miklós kézzel állítja be.
3. **Ellenőrzés:** az új sheet a régiekkel összevetve környezetenként: csomagnevek, kártyák (ismétlésekkel), alapból kijelölt csomagok. A sorrendet nem kell összevetni (az szándékosan változik). Várt különbség: a csak prodban létező csomag a devben is megjelenik (a prod a dev része).
4. Miklós beállítja az új változókat.
5. Dev import, teszt devben, élesítés, release.
6. Takarítás (PR6).

## 7a. Adatkezelési tájékoztató frissítése

Az app futás közben már nem kér le semmit a Google-től: a listák a saját tárhelyről jönnek, a Google Sheetet csak a GitHub Actions olvassa. A látogató IP-címe nem jut el a Google-höz.

1. **Előfeltétel:** az app (dev és prod) futás közben semmilyen Google-domainre nem küld kérést (`*.google.com`, `docs.google.com`, `*.googleapis.com`, `*.gstatic.com`, `*.googleusercontent.com`). A mai kód alapján az egyetlen ilyen kérés a sheet letöltése; a betűtípus (Arimo) már saját tárhelyről jön, az Umami nem Google.
2. Módosítások a `jogi/adatkezeles.md`-ben:
   - a „Google Ireland Ltd. (Google Táblázatok)” sor törlése a táblázatból,
   - „a böngésződ három szolgáltatóhoz fordul” → „két szolgáltatóhoz”,
   - „A GitHub és a Google részt vesz…” → csak a GitHub,
   - a „Hatályos:” dátum frissítése.
3. A többi címzett (GitHub Pages, Umami) változatlan.
4. Szövegezés: magyar, közérthető, ne hangozzon AI-generáltnak. Miklós jóváhagyja, mielőtt prodra kerül.
5. Időzítés: a JSON-ra átállással együtt kerül devre, és vele együtt élesedik.

## 8. Elfogadási feltételek

- [ ] Validátor unit tesztek fixture-ökkel a 4. pont minden hibakódjára, plusz egy érvényes eset ismétlődő kártyával, vesszős mondattal, emojival (ZWJ-szekvenciával) és azonos nevű csomagokkal.
- [ ] Golden teszt: rögzített CSV bemenetből a generátor bájtra azonos JSON-t ad.
- [ ] Hibás sheet esetén az import nem ír snapshotot és minden hibát listáz.
- [ ] `draft` csomag sehol, `dev` csak devben, `prod` mindkettőben jelenik meg.
- [ ] Az élesítés nem olvassa a sheetet; a sheet módosítása a dev import után nem jut prodra.
- [ ] Élesítés után a `prod.prev.json` az előző prod snapshot; a visszaállítás egy futtatással helyreállítja.
- [ ] A deploy megáll, ha a snapshot hiányzik vagy a `schemaVersion`-t a kódfa nem ismeri.
- [ ] Az app devben és prodban a JSON-ból tölt; a csomagok sorrendje = a sheet oszlopsorrendje; az alapból kijelölt csomagok és a kártyák megegyeznek a migráció előttivel (7./3. ellenőrzés).
- [ ] Haladási adat: régi formátumú fixture a frissítés után változatlan (kártyaszámok, körök, csomag-hivatkozások); ugyanez két azonos nevű csomaggal; frissítés → mentés a régi kóddal → újra frissítés: semmi nem vész el.
- [ ] A szülő legutóbbi kijelölése a frissítés után megmarad.
- [ ] Egy 80 grafémás mondat és egy 20 grafémás szó átmegy, egy 81-es és 21-es hibát ad; az app ugyanígy számol.
- [ ] A meglévő post-deploy tesztek (dev badge, verziócímke, dev ≥ prod verzió) zöldek.
- [ ] Playwright teszt: első betöltés üres cache-sel és egy teljes kör alatt nincs kérés Google-domainre (dev és prod).
- [ ] Nincs `lists.txt` a repóban és nincs rá hivatkozás a kódban (PR6 után).
- [ ] Az Adatkezelési tájékoztatóban nem szerepel a Google, és Miklós jóváhagyta az új szöveget.

## 9. Nyitott kérdések (most nem részei a feladatnak)

- `newLetters` és `description` megjelenítése a UI-ban (és a csomagnevekből az új betűk kivétele).
- `description` hosszkorlátja.
- Emojik kezelése az appban (megjelenítés, szótagolás, színezés, Keresd meg!, haladásmérés).
- Hosszú (80 grafémás) mondatok megjelenítése telefonon, álló helyzetben (sortörés, 2. fázis). Az első ilyen mondat használata előtt telefonon ellenőrizni kell.

## 10. Rollout terv

Alapelv: amíg a release nem ér prodra, a prod app a mai módon (Google Sheet, tartalékként `lists.txt`) fut. Az új út párhuzamosan épül, bármelyik lépés előtt meg lehet állni. Minden PR alapból a `dev` ágra megy; prodra csak Miklós jóváhagyásával kerül bármi.

### 10.1 Fejlesztés

| # | PR | Tartalom | Cél | Hatás a futó appra |
|---|---|---|---|---|
| PR1 | Validátor, generátor, snapshot-olvasó | 3., 4. pont, közös hosszfüggvény, unit és golden tesztek | `dev` | nincs |
| ~~PR2~~ | ~~Migrációs szkript~~ | elmarad: a migráció kézi (7. pont, döntés 2026-12-08) | – | – |
| PR3 / D1 | Workflow-k és deploy | 5. pont: import (adat-füstteszttel), élesítés, visszaállítás, deploy-beillesztés és schema-ellenőrzés, új változók | `infra/*` → `main`, utána `main` → `dev` szinkron | nincs (a régi kódfa nem kap snapshotot) |
| PR4 | App betöltő és azonosság | 6. pont | `dev` | dev appon igen |
| PR5 | Google-mentesítés és tájékoztató | 7a. pont, Playwright Google-kérés teszt | `dev` | dev appon igen |
| PR6 | Takarítás | `lists.txt`, `parseSheetCsv`/`parseListsText`, `source.js`, `SHEETS` konfiguráció, régi változók, régi dokumentáció | `dev` → `main` | nincs |

Kézi lépések:
- PR1 után: Miklós kézzel elkészíti az egyesített sheetet (7. pont), és beállítja az új változókat. Innentől él a tartalomfagyasztás. **Kész (2026-12-08):** az egyesített sheet („Olvasóka - master sheet”, fülek: `Lists` = kártyák, `Metadata` = packs) a PR1 validátorával hibátlan (25 csomag, ebből 21 prod; default: 11–18), a régi dev és prod sheettel összevetve csak a szándékos eltérések maradtak (a 2–5. csomag a dev változata, a default értékek). A `LISTS_SHEET_CARDS_CSV_URL` és `LISTS_SHEET_PACKS_CSV_URL` változó beállítva. A tartalomfagyasztás él.
- PR5 merge előtt: Miklós jóváhagyja a tájékoztató szövegét.

A workflow-k a `main` kódjával futnak, és a PR1 validátorát használják. Ezért a D1 `infra/*` ága a PR1 moduljait is tartalmazza (a PR1 merge-elt állapotából). Ezek az appot nem érintik, így a `main`-en sem változik a futó prod app. A `dev` a D1 utáni szinkronnal kapja meg ugyanezt.

Sorrend és kiadási ablak:
- Sorrend: PR1 → kézi migráció → PR3 → **D1** (a workflow-k csak a `main`-ről indíthatók, ezért a D1 a dev teszt előfeltétele) → PR4 → PR5 → D2 → teszt → D4 → D5.
- A PR4 `dev`-be kerülése után minden prod kiadás a JSON-átállást is viszi. A PR4 és a D5 között ezért csak `hotfix/*` mehet prodra. Az ablak rövid legyen: a PR4 és PR5 közvetlenül a D2 előtt kerüljön a `dev`-be.
- A PR6 a stabil prod után, külön kiadásként megy; addig draft PR. Ha a release-szel együtt menne, egy revert után a régi app nem találna friss adatot.

### 10.2 Dev élesítés és teszt

- **D2:** import workflow → `lists-data/dev.json`, deploy. A PR4 és PR5 ekkor már a `dev`-ben van (az adat-füstteszt csak JSON-betöltős dev kódfán futhat, 12. pont).
- **D3:** PR4 és PR5 merge után a `/dev` a JSON-ból tölt.
- Teszt a `/dev`-en:
  - a csomagok a sheet oszlopsorrendjében, az alapból kijelöltek és a kártyák a 7./3. ellenőrzés szerint,
  - meglévő haladási adatok és a legutóbbi kijelölés megjelennek,
  - nincs Google-kérés,
  - post-deploy tesztek zöldek,
  - egy szándékosan hibás sheet-sorral az import elbukik, snapshot nem íródik (utána a hiba visszajavítva).

### 10.3 Prod release

- **D4:** élesítés workflow → `lists-data/prod.json`. A prod app ekkor még a régi kód, nem kap snapshotot, nincs látható hatás. (Első élesítés: nincs `prod.prev.json`.)
- **D5:** release (`dev` → `main`, PR4 + PR5). Ez a jóváhagyási kapu. Merge után a deploy a prod kódfába is beilleszti a `prod.json`-t; a prod a JSON-ból tölt, és él az új tájékoztató.
- Ellenőrzés prodon: ugyanaz, mint a 10.2 tesztlistája (a hibás sheet-sor teszt nélkül).
- A tartalomfagyasztás a sikeres prod-ellenőrzés után feloldva.

Visszalépés:
- App-hiba: a release revertje. A régi app a régi prod sheetből olvas (ezért marad közzétéve a takarításig). A fagyasztás feloldása után a régi sheet tartalma már elavult lehet; ezt elfogadjuk.
- Lista-hiba: visszaállítás workflow (5.4); a második élesítéstől érhető el.

### 10.4 Takarítás (kb. 1 hét stabil prod után)

- **PR6 / D6** (`dev` → `main`): lásd 10.1; a régi két sheet archiválása (Miklós). Ezzel teljesül a „nincs `lists.txt`” feltétel.

### 10.5 Összesítés

- 5 PR (4 fejlesztési + 1 takarítás; a PR2 elmaradt); a PR3 `infra/*` ágon közvetlenül a `main`-re.
- `main`-t érintő lépések: D1 (workflow-k, deploy), D5 release, D6 takarítás. A listák élesítése (D4 és később) nem érinti a `main`-t.
- Jóváhagyási pontok: D1, tájékoztató szövege, D5, D6, és minden élesítés-futtatás.
## 11. Pontosítások (2026-12-08, PR1, Miklós jóváhagyásával)

- `packs` fül `default` oszlop: `TRUE`, `FALSE` vagy üres (a Google jelölőnégyzete a jelöletlen cellát `FALSE`-ként exportálja). Más érték: `INVALID_DEFAULT`.
- `packs` fül fejléce: az oszlopok név szerint (`id`, `name`, `stage`, `default`, `newLetters`, `description`), bármilyen sorrendben. Hiányzó kötelező oszlop (`id`, `name`, `stage`): új hibakód, `MISSING_COLUMN`. Az ismeretlen oszlop nem számít.
- A kártyák fül teljesen üres oszlopa (azonosító és kártya nélkül) és a `packs` fül teljesen üres sora csendben kimarad. Az azonosító nélküli, de kártyát tartalmazó oszlop továbbra is 1. hiba.
- Migráció (7.): kézi, migrációs szkript (PR2) nincs. A `default` értékeket Miklós kézzel állította be. A PR-ok számozása nem változik.

## 12. Pontosítások (2026-12-08, PR3 / D1, Miklós jóváhagyásával)

- **Adat-füstteszt PR4 előtt:** az import a `dev` kódfa saját `e2e/lists-data.mjs` szkriptjét futtatja. Ha a `dev` kódfa még nem JSON-betöltős, az import hibával áll meg, nincs commit. Ezért a D2 a PR4 és PR5 `dev`-be kerülése után jön (10.1 sorrendje; a 10.2 D2-megjegyzése ehhez igazítva).
- **A füstteszt helye:** a workflow lépése a PR3-ban, maga a szkript (`e2e/lists-data.mjs`) a PR4-ben készül, mert csak a JSON-betöltővel ellenőrizhető. A workflow a dev snapshotot a dev kódfa gyökerébe másolja `lists.json`-ként, és a kódfában `node --test e2e/lists-data.mjs`-t futtat; a szkript ezt a fájlt szolgálja ki és ellenőrzi.
- **JSON-betöltős kódfa jele (5.5):** a kódfa `js/core/snapshot.js`-e exportálja a `LISTS_JSON` konstanst (`'lists.json'`, a betöltő ezt tölti le). A PR4 adja hozzá. Enélkül a kódfa régi, nem kap snapshotot.
- **Workflow-szintű hibakódok** (a PR1 kódjaihoz hasonlóan, a tesztek ezeket nézik): `NOT_CSV` (a letöltés nem CSV, pl. bejelentkező oldal), `NO_DEV_SNAPSHOT`, `NO_PREV_SNAPSHOT`, `NO_SNAPSHOT`, `UNSUPPORTED_SCHEMA`.
- **A `lists-data` ruleset** (törlés és force push tiltva) kézi beállítás (Settings → Rules → Rulesets, cél: `refs/heads/lists-data`).

## 13. Pontosítások (2026-12-08, PR5, Miklós jóváhagyásával)

- **A tájékoztató szövege jóváhagyva** (7a/2.): „két szolgáltatóhoz fordul. Mindkettő látja…”, a Google-sor törölve, „A GitHub részt vesz az EU–USA adatvédelmi keretrendszerben.” Más szövegváltozás nincs.
- **A „Hatályos:” dátum** a D5 release PR-jában frissül, a release napjára (addig a régi dátum marad), hogy a prodra kerülés napjával egyezzen.
- **Google-kérés teszt (8.):** helyben az `e2e/no-google.mjs` (dev: `localhost`, prod: `127.0.0.2`; első betöltés üres tárolóval, egy teljes Felolvasás kör a jutalomig, Keresd meg!, Haladás, jogi oldalak), a CI-ban minden PR-nél. Az élő oldalakon a deploy utáni füstteszt (`e2e/smoke.mjs`) ellenőrzi az első betöltést; az a környezet, amely még nem szolgál ki `lists.json`-t (régi kód, pl. a prod a D5 előtt), kimarad.
