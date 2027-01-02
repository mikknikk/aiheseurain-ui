Aiheseuraimen kirjautuminen ja käyttöoikeudet

1. Tarkoitus

Aiheseuraimen kirjautumisominaisuuden ensisijainen tarkoitus on mahdollistaa julkaisujen lukutilan tallentaminen ja synkronointi käyttäjän eri laitteiden välillä.

Lisäksi toteutuksessa varaudutaan myöhempiin toimintoihin, kuten Valvomon työjonon muokkaamiseen ja muihin käyttöoikeuksia edellyttäviin hallintatoimintoihin.

2. Käyttäjät ja käyttöoikeudet

Järjestelmä on alkuvaiheessa tarkoitettu yhden käyttäjän käyttöön. Käyttöoikeusmallissa on kuitenkin varauduttu useampiin käyttäjiin ja erillisiin käyttöoikeustasoihin.

Suunnitellut toiminnalliset tarpeet:

* Julkaisujen lukutilan tallentaminen käyttäjäkohtaisesti.
* Lukutilan synkronointi saman käyttäjän laitteiden välillä.
* Käyttäjärooleihin perustuvat käyttöoikeudet.
* Valvomon tulevien muokkaustoimintojen rajaaminen niitä käyttäville käyttäjille.

3. Järjestelmän rakenne

Palvelinympäristön hakemistot:

Komponentti	Sijainti
Julkinen verkkopalvelu	/home/aiheseurain/aiheseurain/public
API:n palvelinlogiikka	/home/aiheseurain/aiheseurain/api
Pysyvä sovellusdata	/home/aiheseurain/aiheseurain/data
Julkinen API-reititys	/home/aiheseurain/aiheseurain/public/api

Taustajärjestelmä käyttää PHP:tä ja SQLite-tietokantaa.

4. Toteutuksen ominaisuudet

Toteutuksen aiemman kuvauksen perusteella järjestelmään kuuluvat:

* Kirjautuminen ja uloskirjautuminen.
* Istuntojen hallinta.
* Käyttäjäroolit ja käyttöoikeudet.
* Käyttäjäkohtaisen lukutilan tallentaminen.
* Tapahtumien lokitus.
* API-rajapinta käyttöliittymän ja palvelinlogiikan väliseen viestintään.

Toteutuksen nykytila on varmennettu lähdekoodista: kirjautuminen, istunnot, roolit ja käyttöoikeudet, käyttäjäkohtainen lukutila, kirjanmerkit, kirjautumisyritysten rajoitus, CSRF-suojaus sekä audit-loki ovat toteutettuja. Täydellinen rajapintaluettelo ja asetuksista riippuva sivujen kirjautumiskäytäntö löytyvät [API-dokumentaatiosta](../api/README.md).

5. Tietoturva-arvioinnin lähtöaineisto

Riippumatonta tietoturva-arviointia varten voidaan koota seuraavat aineistot:

* Kirjautumisen toiminnallinen määrittely.
* Käyttäjäroolien ja käyttöoikeuksien kuvaus.
* API:n rajapintadokumentaatio.
* Tietokannan rakenne.
* Palvelinympäristön kuvaus.
* Automaattisten testien tulokset.
* Käyttöönoton ja ylläpidon dokumentaatio.

6. Tietoturvan arvioinnin tila

Kirjautumisen tietoturvallisuutta tai alan standardien mukaisuutta ei ole tässä dokumentissa varmennettu.

Onnistunut käyttöönotto ja läpäistyt toiminnalliset testit eivät yksin osoita järjestelmän tietoturvallisuutta.

Järjestelmän riippumaton tietoturva-arviointi on suositeltavaa ennen kuin Valvomoon lisätään pysyviä tietoja muuttavia toimintoja tai järjestelmän käyttöä laajennetaan.

7. Dokumentin rajaus

Tämä dokumentti kuvaa kirjautumisominaisuuden tarkoitusta, järjestelmän rakennetta ja toiminnallisia tarpeita.

Se ei ole tietoturva-auditointi, vaatimustenmukaisuuslausunto eikä vahvistus siitä, että toteutus täyttää tietyn tietoturvastandardin vaatimukset.