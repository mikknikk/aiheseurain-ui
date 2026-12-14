# aiheseurain-lukija

Staattinen, selaimessa toimiva käyttöliittymä Aiheseuraimen julkaisujen lukemiseen.

## Toiminta

- Lukija hakee julkaisuluettelon osoitteesta `../feeds/index.json`.
- Syötteet ladataan indeksissä ilmoitetuista poluista.
- RSS-julkaisut näytetään uusimmasta vanhimpaan.
- Aiheita voi suodattaa, julkaisuja hakea ja avata lukijan sisällä.
- Sisältönä käytetään ensisijaisesti RSS:n `content:encoded`-kenttää ja sen puuttuessa `description`-kenttää.
- RSS:n HTML-sisältö puhdistetaan ennen näyttämistä.

Sovellus ei tarvitse palvelinpuolen ohjelmaa, tietokantaa, JavaScript-kirjastoja eikä build-vaihetta.

## Julkaisu palvelimelle

GitHub Actions -workflow `.github/workflows/deploy.yml` synkronoi lukijan tiedostot palvelimelle jokaisella `main`-haaran päivityksellä.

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
