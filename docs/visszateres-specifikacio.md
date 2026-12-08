# Olvasóka: visszatérés mérése (`practice-day` esemény)

Verzió: 1.0 · 2026. december 8.
Felelős: Miklos
Hatókör: csak az éles statisztika (Umami, olvasoka.hu). Felületi változás nincs.

## 1. Cél

Lássuk, visszatérnek-e a családok gyakorolni, készülékenként, úgy, hogy semmilyen azonosító nem hagyja el a készüléket.

Az Umami beépített Retention riportja erre nem jó: a látogató azonosítása (IP + böngésző + forgó só) hálózat- vagy eszközváltáskor megszakad, és a kohorszai a visszatérőket újnak számolják. Helyette a program néhány számlálót tart a localStorage-ban, és ezekből csak sávos értékeket küld egyetlen új esemény adataiként.

Erre kell választ adnia:

- Hány készüléken gyakorolnak egy adott héten, és ezek közül hány visszatérő (nem az első napja)?
- Egy kohorsz (az X. héten kezdő készülékek) hányad része gyakorol még 7, 14 és 28+ nappal később?
- Mi a szokásos szünet két gyakorlónap között (naponta, hetente néhányszor, hetente)?
- Melyik készülék tűnik iskolai használatnak (sok kör egy nap)?

## 2. Fogalmak

- **Gyakorlónap**: helyi naptári nap (a készülék időzónája, éjféli határ), amelyen a készüléken legalább egy kör végigment, bármelyik játékban (Felolvasás vagy Keresd meg!). Az elindított, de félbehagyott kör nem számít.
- **Végigment kör**: a meglévő `round-end` esemény `completed: true` értékkel (`js/ui/practice.js`). A `round-end` `completed: false` értékkel is elmegy, ha a kör közben kilépnek (Esc, ✕); ez nem számít. A nap a kör végének helyi dátuma.
- **Első gyakorlónap**: a készülék legkorábbi ismert gyakorlónapja (pótlás: 5.).
- **Készülék**: egy böngészőprofil localStorage-a. A tároló törlése, a privát ablak vagy egy másik böngésző új készüléknek számít. Ez elfogadott.

## 3. Esemény: `practice-day`

Készülékenként és helyi naptári naponként **legfeljebb egyszer** megy el, a nap első `completed: true` értékű `round-end`-jénél, közvetlenül az előtt (és a jutalomválasztás előtt). Csatlakozási pont: az `onRoundEnd` visszahívás a `js/main.js`-ben.

Minden érték szöveg, hogy az Umami Properties nézete bontani tudjon velük.

| Adat | Értékek | Jelentés |
|---|---|---|
| `cohort_week` | az első gyakorlónap ISO 8601 hete, pl. `2026-W48`; `unknown`, ha nem állapítható meg | Melyik indulási hullámba tartozik a készülék |
| `day_n` | `1`, `2`, `3`, `4`, `5`, `6-10`, `11-20`, `21+` | Ez a készülék hányadik gyakorlónapja (a mai is számít) |
| `days_since_first` | `0`, `1`, `2-6`, `7-13`, `14-27`, `28+`, `unknown` | Naptári napok az első gyakorlónap óta |
| `gap` | `first`, `1`, `2-3`, `4-7`, `8-14`, `15+`, `unknown` | Naptári napok az előző gyakorlónap óta (`first`, ha `day_n` = 1; `unknown`: 5., 2. eset) |
| `prev_day_rounds` | `none`, `1`, `2-3`, `4-10`, `11+`, `unknown` | Végigment körök az előző gyakorlónapon (`none`, ha `day_n` = 1; `unknown`: 5., 2. eset) |
| `game` | `read`, `find` | Az eseményt kiváltó kör játéka (ugyanazok az értékek, mint a `round-start` / `round-end` eseményben) |
| `origin` | `new`, `backfilled`, `unknown` | Honnan ismert a készülék előzménye (5.) |

Megjegyzések:

- A `prev_day_rounds` azért az előző napé és nem a mai, mert a mai körök száma az esemény pillanatában még nem ismert. Ez az iskolai és az otthoni használat közti különbség jele.
- Pontos dátum, időpont, sávhatár fölötti darabszám és azonosító nem megy ki. A `cohort_week` a legfinomabb időadat.

## 4. Helyi állapot

Új localStorage kulcs: `` `${ENV.storageKey}_gyakorlonapok` `` (éles `olvasoka_gyakorlonapok`, dev `olvasoka-dev_gyakorlonapok`), a meglévő `olvasoka_elsokor` / `olvasoka_tour` mintájára:

```json
{
  "v": 1,
  "origin": "new | backfilled | unknown",
  "firstDay": "2026-11-23",
  "lastDay": "2026-12-07",
  "dayCount": 9,
  "lastDayRounds": 6
}
```

Frissítés minden `completed: true` értékű `round-end`-nél:

1. `today` = a helyi dátum, `YYYY-MM-DD`.
2. Ha `today === lastDay`: csak `lastDayRounds += 1`, esemény nincs.
3. Ha `today < lastDay` (az óra visszaállt, lásd lent): esemény nincs, `lastDay = today`, `lastDayRounds = 1`, a `dayCount` nem változik.
4. Egyébként (új gyakorlónap):
   - `gap = dayDiff(lastDay, today)`, vagy `first` (ismeretlen előzménynél `unknown`), ha még nincs `lastDay`,
   - `prev_day_rounds = bucket(lastDayRounds)`, vagy `none` (ismeretlen előzménynél `unknown`),
   - `dayCount += 1`; `firstDay ??= today`, **kivéve** `origin = unknown` esetén: ott a `firstDay` mindig `null` marad,
   - `practice-day` elküldése a fenti adatokkal,
   - `lastDay = today`, `lastDayRounds = 1`.

A `round-start` és a `completed: false` értékű `round-end` nem érinti ezt az állapotot.

Az állapotot az esemény elküldése **előtt** kell menteni, hogy egy újratöltés ne okozzon második `practice-day`-t ugyanazon a napon. Ha a mentés nem sikerül, nincs küldés (ugyanaz a szabály, mint a `trackFirstRound`-nál a `js/main.js`-ben). Az állapotot minden végigment körnél frissen kell olvasni a tárolóból (nem memóriából), hogy két nyitott lap se küldjön kétszer. A dátum- és sávlogika tiszta modulban van (`js/core/practice-days.js`, mint a `first-round.js`), a tárolás és a küldés a `main.js`-ben.

**Visszaállt óra.** Ha a készülék dátuma korábbi, mint a tárolt `lastDay` (kézzel átállított óra, lemerült tablet, amely régi dátummal indul, nyugat felé utazás éjfél körül), esemény nincs, és a mai nap lesz az utolsó. Így ha az óra előbb a jövőbe ugrott, majd kijavították, a mérés másnaptól újra rendben megy, nem hallgat el a jövőbeli dátumig. Ára: ha az óra oda-vissza ugrál, egy nap kétszer is számolódhat. Elfogadott, ritka eset.

**Időzóna.** A nap határa a készülék időzónája a kör végének pillanatában. Az utazás miatti eltérést nem kezeljük.

## 5. Pótlás (az első betöltéskor a kiadás után)

Forrás: a haladásnapló (`ENV.progressKey`, éles `olvasoka.haladas`), a `createProgressLog`-on át olvasva (`js/data/progress-log.js`), amely minden tárolt verziót dekódol. A kör-rekordok (`root.rounds`) véglegesen megmaradnak (csak a nyers események törlődnek 30 kör / 30 nap után), és mindegyikben van `t0` (kezdés, ms) és `completed` (igaz, ha a kör a végéig ért).

Ha az `olvasoka_gyakorlonapok` még nem létezik (vagy sérült), az oldal betöltésekor, a haladásnapló betöltése után:

1. **A naplóban van legalább egy `completed: true` kör** → `origin = backfilled`.
   - Gyakorlónapok = a végigment körök különböző `dayOf(t0)` napjai (`js/core/exposures.js`, helyi dátum) → `firstDay` = a legkorábbi, `lastDay` = a legkésőbbi, `dayCount` = a különböző napok száma.
   - `lastDayRounds` = a `lastDay` napon végigment körök száma.
   - A nap a kör kezdési idejéből jön, mert a befejezés ideje nincs tárolva. Az éjfélen átnyúló kör a kezdés napjára esik; elfogadott.
2. **Nincs végigment kör a naplóban, de a `first-round` jelző (`olvasoka_elsokor`) `sent: true`** → `origin = unknown`.
   - A készüléken használták már a programot, de a gyakorlás előzménye nincs a naplóban: csak Keresd meg! használat, elveszett előzmény (pl. a mangyal.github.io → olvasoka.hu költözés), vagy a `first-round` előtti felhasználó (akinek a jelzője esemény nélkül `sent: true` értékkel zárult).
   - `firstDay = null` → `cohort_week = unknown`, `days_since_first = unknown`, és ez így is marad (a `firstDay` később sem kap értéket); `dayCount = 0`, `lastDay = null`.
   - Az első mért nap: `gap = unknown`, `prev_day_rounds = unknown`, mert az előző gyakorlónap nem ismert.
   - A `day_n` ettől a kiadástól számol. Ezeket a készülékeket külön kell elemezni.
   - Az `elsokor.seen` nem használható első napként: a `first-round` előtti felhasználóknál ez a jelző létrehozásának napja, nem az első gyakorlásé.
3. **Egyébként** → `origin = new`. Az állapot ilyenkor is **azonnal létrejön** (`dayCount = 0`, `firstDay` és `lastDay` `null`), nem csak az első végigment körnél. Különben egy új készüléken a félbehagyott első kör után (a `first-round` már `sent: true`) egy újratöltés a 2. esetbe sorolná, és tévesen `unknown` lenne.

A pótlás így készülékenként egyszer fut. Ha a haladásnapló az adott betöltéskor nem olvasható (pl. ismeretlen adatverzió egy régebbi változatra való visszaállás után), a pótlás kimarad, és a következő betöltéskor újra próbálkozik. Tárolás nélkül nincs állapot és nincs esemény.

A pótlás soha nem küld eseményt múltbeli napokra, és nem módosítja a haladásnaplót.

Ismert korlát: a Keresd meg! körök nem kerülnek a haladásnaplóba (a `beginRound` csak a Felolvasást naplózza), így a pótolt előzmény csak a Felolvasást fedi. Elfogadott; a kiadástól kezdve mindkét játék végigment köre számít.

## 6. Sávok

```
day_n:            1,2,3,4,5 | 6-10 | 11-20 | 21+
days_since_first: 0 | 1 | 2-6 | 7-13 | 14-27 | 28+
gap:              1 | 2-3 | 4-7 | 8-14 | 15+
prev_day_rounds:  1 | 2-3 | 4-10 | 11+
```

A napok különbsége naptári dátumokból számolódik, nem 24 órás szakaszokból (23:50 → 00:10 `gap` = `1`). Az óraátállítás nem befolyásolja.

## 7. Nem része

- Nincs névtelen azonosító, nincs `umami.identify()`.
- Nincs felület, nem változik a Haladás nézet és a haladás besorolása.
- A meglévő események (`round-start`, `first-round` stb.) nem változnak.
- Dev környezet: mint eddig (a /dev-en nincs Umami). Az állapot ott is frissül (`olvasoka-dev_gyakorlonapok`), csak esemény nem megy ki.

## 8. Adatvédelem

Az Adatkezelési tájékoztató (`jogi/adatkezeles.md`) kiegészül. Jogi ellenőrzés nem történt:

> A program az eszközödön tárolja, hány napon és mikor gyakoroltatok. A névtelen statisztikába ebből csak csoportosított értékek kerülnek (például „2–3 nap”), azonosító és pontos dátum nem.

## 9. Elfogadási feltételek

| # | Eset | Elvárt |
|---|---|---|
| 1 | Új készülék, első végigment kör | `practice-day`: `day_n=1`, `days_since_first=0`, `gap=first`, `prev_day_rounds=none`, `origin=new`, `cohort_week` = az aktuális ISO hét |
| 1a | Új készülék, a kört közben kilépve hagyják abba (`round-end`, `completed: false`) | Nincs `practice-day`, az állapot nem változik |
| 1b | Új készülék, félbehagyott első kör, újratöltés, majd végigment kör | `origin=new` (nem `unknown`) |
| 2 | Ugyanaz a készülék, még 5 végigment kör ugyanazon a napon, közben újratöltésekkel | Nincs újabb `practice-day`; `lastDayRounds = 6` |
| 3 | Ugyanaz a készülék, másnap az első végigment kör | `day_n=2`, `days_since_first=1`, `gap=1`, `prev_day_rounds=4-10` |
| 4 | A következő gyakorlás 9 nappal később | `gap=8-14`, a `days_since_first` a naptári különbségnek felel meg |
| 5 | Meglévő készülék, a naplóban 4 különböző napon végigment körök (az utolsó nem ma), a kiadás utáni első végigment kör | `origin=backfilled`, `day_n=5`, `cohort_week` a legkorábbi végigment körből, `prev_day_rounds` az utolsó naplózott napból |
| 5a | A naplóban más napokon félbehagyott körök is vannak | Azok a napok nem számítanak |
| 6 | Meglévő készülék, végigment körök csak mára | A pótlás `lastDay=today`; ma nem megy `practice-day` |
| 7 | `olvasoka_elsokor.sent = true`, nincs végigment kör a naplóban (pl. csak Keresd meg! használat) | `origin=unknown`, `cohort_week=unknown`, `day_n=1`, `gap=unknown`, `prev_day_rounds=unknown`; később is `cohort_week=unknown`, `days_since_first=unknown` |
| 7a | A haladásnapló régebbi tárolt verzióban (1–3) | A `createProgressLog`-on át olvasva a pótlás ugyanúgy működik |
| 8 | Végigment körök 23:59-kor és 00:01-kor | Két gyakorlónap, `gap=1` |
| 8a | 23:58-kor indult, 00:02-kor véget ért kör | Csak az új napra számít |
| 9 | A készülék órája egy nappal visszaállítva | Nincs `practice-day`, nincs hiba; az óra kijavítása után a következő naptól újra megy |
| 10 | A localStorage nem elérhető vagy hibát dob | A program rendesen működik, `practice-day` nem megy ki |
| 11 | A nap első végigment köre Keresd meg! | `practice-day` megy, `game=find` |
| 12 | Egységtesztek | ISO hét az évhatáron (pl. 2026-12-31 → `2026-W53`, 2027-01-04 → `2027-W01`), minden sávhatár |

Tesztek: `test/gyakorlonapok.test.js` (egységtesztek), `e2e/app.mjs` „gyakorlónap” (a tárolt állapot a böngészőben).

## 10. Olvasás az Umamiban

- **Heti aktív készülékek**: a `practice-day` események száma egy hétre (készülékenként naponta egy esemény, tehát ez készüléknapokat számol; a `day_n` bontása választja szét az újakat és a visszatérőket).
- **Heti visszatérő mag**: ugyanez, `day_n` ≠ `1` szűréssel.
- **Kohorsz-megtartás**: szűrés `cohort_week = 2026-W48`-ra, bontás `days_since_first` szerint. Összevetés a kohorsz `day_n=1` számával.
- **Gyakorlási ritmus**: bontás `gap` szerint.
- **Iskolai készülékek**: szűrés `prev_day_rounds = 11+`-ra.
- **Adatminőség**: bontás `origin` szerint; az `unknown` külön elemzendő.

## 11. 2. fázis (nem most): `week-summary`

Egy új ISO hét első `practice-day`-jénél összegzés a készülék előző aktív hetéről: `practice_days` (1–7), végigment `rounds` (sávosan), `games` (`read`, `find`, `both`). Ebből közvetlenül látszik, az aktív készülékek hányad része gyakorol hetente legalább 2 napon.

## 12. Eldöntött kérdések

1. A Keresd meg! nem ír a haladásnaplóba. A pótlás csak a Felolvasást fedi (5.).
2. A `first-round` böngészőprofilonként a localStorage-ban van, `olvasoka_elsokor` kulcs alatt (`{ seen, sent }`), devben `olvasoka-dev_elsokor`.
3. A haladásnapló megkülönbözteti a végigment és a félbehagyott kört: minden kör-rekordban van `completed`, és a kör-rekordok sosem törlődnek.
4. Az állapot új készüléken is az első betöltéskor jön létre, így a pótlás egyszer fut (2026. december 8.).
5. `origin = unknown` esetén a `firstDay` sosem kap értéket: a `cohort_week` és a `days_since_first` mindig `unknown` (2026. december 8.).
6. Ismeretlen előzménynél az első mért nap `gap` és `prev_day_rounds` értéke `unknown` (2026. december 8.).
7. Visszaállt óránál nincs esemény, a mai nap lesz az utolsó gyakorlónap (4.).
