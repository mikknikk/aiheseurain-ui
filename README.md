# aiheseurain-lukija

Staattinen, selaimessa toimiva käyttöliittymä Aiheseuraimen julkaisujen lukemiseen.

## Toiminta

- Lukija hakee julkaisuluettelon osoitteesta `../feeds/index.json`.
- Syötteet ladataan indeksissä ilmoitetuista poluista.
- RSS-julkaisut näytetään uusimmasta vanhimpaan.
- Aiheita voi suodattaa, julkaisuja hakea ja avata lukijan sisällä.
- Aiheiden näyttönimet määritellään `topics.json`-tiedostossa. Näin erisnimien ja suomenkielisten aiheotsikoiden kirjoitusasu säilyy oikeana; puuttuville nimille käytetään automaattista virkkeenomaista muotoilua.
- Sisältönä käytetään ensisijaisesti RSS:n `content:encoded`-kenttää ja sen puuttuessa `description`-kenttää.
- RSS:n HTML-sisältö puhdistetaan ennen näyttämistä.
- Käyttöliittymä on rakennettu näppäimistöä, ruudunlukijoita, suurennusta, pientä näyttöä ja vähennetyn liikkeen asetusta ajatellen.

Sovellus ei tarvitse palvelinpuolen ohjelmaa, tietokantaa, JavaScript-kirjastoja eikä build-vaihetta.

## Saavutettavuuden automaattiset testit

GitHub Actions ajaa Playwright- ja axe-core-testit Chromiumilla. Testit tarkastavat sivun WCAG 2.2 AA -sääntöjen mukaisesti sekä perustoimintoja näppäimistöllä. Testit eivät korvaa manuaalista ruudunlukija- tai käyttäjätestausta.

## Julkaisu palvelimelle

GitHub Actions -workflow `.github/workflows/deploy-all-files.yml` synkronoi repositorion tiedostot palvelimelle jokaisella `main`-haaran päivityksellä.

Aseta repositorion Actions-secrets:

- `SSH_PRIVATE_KEY`
- `SSH_KNOWN_HOSTS`
- `REMOTE_HOST`
- `REMOTE_PORT`
- `REMOTE_USER`
- `REMOTE_PATH`

Aseta `REMOTE_PATH` arvoon:

```text
/home/aiheseurain/aiheseurain/public/lukija
```

Syötteiden oletettu palvelinpolku on `/home/aiheseurain/aiheseurain/public/feeds`.

## Jatkettavuus

Syötteiden lukeminen on erotettu parserirekisteriin (`parserRegistry`). Uudet tiedostomuodot voidaan lisätä omalla parserilla ja indeksin tiedostomuototiedolla. Nykyinen versio lukee RSS/XML-syötteitä.
