# Aiheseurain UI

Aiheseuraimen käyttöliittymärepo sisältää kaksi erillistä sovellusta:

- `lukija/`: julkaistujen raporttien selaaminen ja lukeminen.
- `valvomo/`: arkiston tehtävien ja tilatietojen seuranta.

Repositorion juuren `index.html` on yhteinen etusivu. Sovellusten JavaScript pysyy erillisenä. Tyylit sijaitsevat yhteisessä `css/`-hakemistossa: `common.css` sisältää etusivun tyylit ja sovelluskohtaiset tyylit ovat omissa tiedostoissaan.

## Palvelinpolut

GitHub Actions käyttää `REMOTE_PATH`-salaisuutta arvolla `/home/aiheseurain/aiheseurain`. Käyttöliittymät julkaistaan sen alle `public/`-hakemistoon.

Valvomon `public/valvomo/data/` tuotetaan arkistorepon prosessista. UI-deploy ei synkronoi eikä poista tätä hakemistoa.

## Deploy-turvallisuus

Deploy synkronoi vain UI:n omistamat kohteet. Poistava synkronointi rajataan sovellushakemistoihin ja CSS-hakemistoon; Valvomon `data/` jätetään aina ulkopuolelle. Muita palvelimen repositorioiden hakemistoja ei käsitellä.

Saavutettavuustestit suoritetaan sekä Lukijalle että Valvomolle ennen deployta.

## Kirjautuminen ja API

Kirjautumisen, käyttäjäroolien, lukutilan synkronoinnin ja API:n arkkitehtuurisuunnitelma on dokumentissa [docs/authentication-and-api.md](docs/authentication-and-api.md). PHP API:n lähdekoodi ja käyttöönotto-ohjeet ovat hakemistossa [api/](api/). API:n käyttöönotto edellyttää vielä Opalstackin yksityisen tietokantapolun, PHP-FPM-ympäristömuuttujien ja Nginx-reitityksen määrittämistä; nykyinen UI-deploy ei ota API:a automaattisesti käyttöön.
