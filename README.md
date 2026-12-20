# Aiheseurain UI

Aiheseuraimen käyttöliittymärepo sisältää kaksi erillistä sovellusta:

- `lukija/`: `lukija/` julkaistujen raporttien lukemiseen ja `lukija/screenings/` näytösdatan selaamiseen.
- `valvomo/`: `valvomo/` arkiston tehtävien seurantaan ja `valvomo/notifications/` ilmoitussääntöjen hallintaan.

Repositorion juuren `index.html` on yhteinen etusivu. Sovellusten JavaScript pysyy erillisenä. Tyylit sijaitsevat yhteisessä `css/`-hakemistossa: `common.css` sisältää etusivun tyylit ja sovelluskohtaiset tyylit ovat omissa tiedostoissaan.

## Palvelinpolut

GitHub Actions käyttää `REMOTE_PATH`-salaisuutta arvolla `/home/aiheseurain/aiheseurain`. Käyttöliittymät julkaistaan sen alle `public/`-hakemistoon.

Valvomon `public/valvomo/data/` tuotetaan arkistorepon prosessista. UI-deploy ei synkronoi eikä poista tätä hakemistoa.

## Deploy-turvallisuus

Deploy synkronoi vain UI:n omistamat kohteet. Poistava synkronointi rajataan sovellushakemistoihin ja CSS-hakemistoon; Valvomon `data/` jätetään aina ulkopuolelle. Muita palvelimen repositorioiden hakemistoja ei käsitellä.

Saavutettavuustestit suoritetaan sekä Lukijalle että Valvomolle ennen deployta.

## Kirjautuminen ja API

Kirjautumisen, käyttäjäroolien, lukutilan synkronoinnin ja API:n arkkitehtuurisuunnitelma on dokumentissa [docs/authentication-and-api.md](docs/authentication-and-api.md). PHP API:n lähdekoodi ja käyttöönotto-ohjeet ovat hakemistossa [api/](api/).

Palvelimella API:n yksityinen lähdekoodi ja asetukset ovat hakemistossa `/home/aiheseurain/aiheseurain/api/`. Julkinen sisääntulopiste julkaistaan hakemistoon `/home/aiheseurain/aiheseurain/public/api/`, ja SQLite-tietokanta sijoitetaan yksityiseen hakemistoon `/home/aiheseurain/aiheseurain/data/`. API:n käyttöönotto edellyttää, että yksityinen `api/config.local.php` luodaan palvelimelle. Kun tiedosto on olemassa, seuraava onnistunut UI-deploy julkaisee myös API:n lähdekoodin ja julkisen sisääntulopisteen. Katso tarkat vaiheet [API:n käyttöönotto-ohjeesta](api/README.md).
