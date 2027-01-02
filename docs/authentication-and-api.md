# Aiheseuraimen kirjautuminen, käyttäjät ja synkronointi

Tämä dokumentti määrittelee Aiheseuraimen yhteisen kirjautumis- ja käyttäjähallintaratkaisun sekä sen vaiheittaisen toteutuksen. Tavoitteena on pitää ylläpidettävien osien määrä pienenä ja säilyttää nykyinen raporttien tuotantoketju ennallaan.

## 1. Vahvistetut päätökset

- API:n julkinen osoite on `https://aiheseurain.mikko.click/api/`. Opalstackin hallitussa Nginxissä käytetään front controllerin `r`-kyselyparametria, koska hallittuun Nginx-konfiguraatioon ei voi lisätä omia rewrite-sääntöjä.
- Palvelimen hakemistorakenne erottaa yksityisen lähdekoodin, julkisen sisääntulopisteen ja yksityisen datan:
  - API:n yksityinen lähdekoodi ja asetukset: `/home/aiheseurain/aiheseurain/api/`
  - API:n julkinen front controller: `/home/aiheseurain/aiheseurain/public/api/index.php`
  - Yksityinen datahakemisto: `/home/aiheseurain/aiheseurain/data/`
  - SQLite-tietokanta: `/home/aiheseurain/aiheseurain/data/database.sqlite3`
  - Web-palvelimen julkinen juurihakemisto: `/home/aiheseurain/aiheseurain/public/`
- Nykyinen Opalstack-sovellus säilyy Nginx/PHP-FPM-tyyppisenä; PHP-versio on 8.3.
- Palvelinpuolen toteutus tehdään PHP:llä. Erillistä Python/Flask-palvelua ei lisätä.
- Tietokanta on aluksi SQLite. PHP käyttää sitä PDO SQLite -ajurin kautta.
- Palvelimella havaittu SQLite-versio on 3.7.17. SQL:n on oltava tämän version kanssa yhteensopivaa.
- Tietokantatiedosto ja salaisuudet sijoitetaan julkisen `public/`-hakemiston ulkopuolelle. PHP-FPM:n asetukset luetaan palvelimella olevasta Gitin ulkopuolisesta `api/config.local.php`-tiedostosta. API:n reititys käyttää `r`-kyselyparametria, jotta hallitun Nginxin rewrite-sääntöjä ei tarvita.
- Tietokantakerros erotetaan sovelluslogiikasta niin, että PostgreSQL:ään siirtyminen on myöhemmin mahdollista ilman käyttöliittymien tai liiketoimintalogiikan uudelleenkirjoittamista.
- Julkista rekisteröitymistä ei ole. Ensimmäinen ylläpitäjä luodaan palvelimen komentoriviltä; myöhemmät käyttäjät lisää ylläpitäjä.
- Lukija säilyy julkisena. Kirjautuminen tarvitaan henkilökohtaiseen lukutilaan ja muihin käyttäjäkohtaisiin toimintoihin.
- Valvomo ja sen nykyiset tietojen katselutoiminnot ovat julkisia eivätkä edellytä kirjautumista. Vain erikseen määriteltävät tulevat muokkaus- ja hallintatoiminnot suojataan kirjautumisella ja tehtäväkohtaisilla oikeuksilla.
- Lukutila synkronoidaan käyttäjän laitteiden välillä. Paikallinen lukutila säilyy käytettävissä myös API:n tilapäisen häiriön aikana.
- Nykyinen GitHub-pohjainen raporttien tuotanto, arkistointi ja julkaisusyötteiden muodostaminen eivät riipu käyttäjätietokannasta.

## 2. Teknologiat ja ylläpidon rajaus

| Osa | Valinta |
|---|---|
| Web-palvelin | Nykyinen Nginx |
| PHP | Nykyinen PHP-FPM, PHP 8.3 |
| API | Kevyt oma PHP 8.3 -toteutus |
| Tietokanta | SQLite, PDO |
| Tietokannan käsittely | Oma pieni PDO-tietokantakerros; ei ORM:ää |
| Istunnot | Satunnaiset palvelinpuolen istuntotunnisteet, joiden tiiviste tallennetaan tietokantaan |
| Tunnistautuminen | PHP:n salasanatiivistefunktiot |
| Rajapinta | Versionoitu REST/JSON: `/api/v1/` |
| Myöhempi tietokantavaihtoehto | PostgreSQL |

Ei lisätä Redis-palvelinta, Dockeria, erillistä sovelluspalvelinta eikä ORM-riippuvuutta. Tietokantariippuvuus pidetään PDO:n ja pienen sovelluskohtaisen tietokantarajapinnan takana.

### SQLite 3.7.17 -yhteensopivuus

- Ei käytetä UPSERT-, RETURNING-, STRICT- tai muita tätä versiota uudempia SQL-ominaisuuksia.
- Käytetään parametrisoituja PDO-kyselyitä, transaktioita ja vierasavainten tarkistusta.
- WAL-tila otetaan käyttöön vain, jos palvelimen SQLite-versio ja käyttöympäristö sen sallivat; käyttöönotto testataan.
- Tietokantatiedosto sijoitetaan hakemistoon `/home/aiheseurain/aiheseurain/data/`, joka on web-juuren ulkopuolella.
- Varmuuskopiointi tehdään SQLite-yhteensopivalla tavalla; aktiivista tietokantatiedostoa ei kopioida sokkona kesken kirjoitusten.

## 3. Arkkitehtuuri ja vastuut

Selain (Lukija tai Valvomo) kutsuu yhteistä API:a HTTPS:n yli. Julkiset näkymät hakevat nykyiset raportti- ja arkistotiedot nykyisistä julkisista tietolähteistä. API tarkistaa istunnon ja täsmällisen käyttöoikeuden vain niissä toiminnoissa, jotka on määritelty suojatuiksi. API käyttää tietokantaa vain tietokantakerroksen kautta.

Tietokanta sisältää käyttäjäkohtaiset tiedot ja myöhemmin Valvomon hallintatietoja. Se ei korvaa nykyisiä GitHub-repositorioita raporttien, tehtävien, arkiston tai julkaisujen ensisijaisina tietolähteinä.

Valvomon tulevat työjonon ja tehtävien muokkaustoiminnot toteutetaan API:n kautta. Selain ei saa kirjoittaa GitHubiin eikä käsitellä palvelimen tiedostoja suoraan.

## 4. Tietomalli

Ensimmäisen tietokantaversion taulut:

### `users`
- `id`: sisäinen yksilöllinen tunniste
- `username`: yksilöllinen kirjautumistunnus
- `email`: valinnainen sähköpostiosoite
- `password_hash`: PHP:n tuottama salasanatiiviste
- `display_name`: käyttöliittymässä näytettävä nimi
- `is_active`: tilin aktiivisuus
- `created_at`, `updated_at`, `last_login_at`: UTC-aikaleimat

### `roles`, `permissions`, `user_roles`, `role_permissions`
Roolit ja oikeudet ovat erillisiä. Alustavat roolit:
- `user`: henkilökohtaiset Lukijan ominaisuudet
- `operator`: Valvomon katselu ja myöhemmät rajatut ylläpitotoiminnot
- `admin`: käyttäjähallinta ja kaikki hallintatoiminnot

Alustavat oikeustunnisteet:
- `reader.read`
- `reader.sync`
- `valvomo.view`
- `tasks.view`
- `tasks.edit`
- `users.manage`
- `system.manage`

Oikeudet tarkistetaan aina palvelimella jokaisessa suojatussa API-toiminnossa.

### `sessions`
Sisältää käyttäjän istunnot, istuntotunnisteen tiivisteen, luonti- ja käyttöajat, vanhenemisajan, mitätöintiajan sekä CSRF-tunnisteen tiivisteen. Alkuperäistä istuntotunnistetta ei tallenneta tietokantaan.

### `article_states`
Nykyinen lukutila, yksilöivä yhdistelmä `user_id + article_guid`, `is_read` ja `updated_at`.

### `article_state_changes`
Kasvavalla muutostunnisteella varustettu muutosloki. Sen avulla laitteet voivat hakea vain edellisen synkronointinsa jälkeiset muutokset. Jokainen käyttäjän tekemä tilamuutos kirjataan.

### `audit_log`
Hallintatoimintojen tapahtumat: tekijä, toiminto, kohde, turvallinen muutoksen yhteenveto ja UTC-aika. Salaisuuksia tai istuntotunnisteita ei kirjata.

### `schema_migrations`
Tietokantarakenteen suoritetut versiot.

Tarvittaessa kirjautumisyritysten rajoittamiseen lisätään erillinen taulu tai muu palvelinpuolen rajoitus. Salasanoja, istuntotunnisteita tai CSRF-salaisuuksia ei koskaan kirjata lokiin.

## 5. Kirjautuminen ja istunnot

- Kirjautuminen tapahtuu käyttäjätunnuksella ja salasanalla.
- Salasanat tallennetaan `password_hash()`-funktiolla (Argon2id, jos käytettävissä; muuten PHP:n turvallinen oletusalgoritmi).
- Istuntotunniste luodaan kryptografisesti turvallisella satunnaislukugeneraattorilla.
- Selaimeen asetetaan vain istuntotunniste turvallisena evästeenä: `Secure`, `HttpOnly`, sopiva `SameSite`, rajattu `Path`.
- Tietokantaan tallennetaan vain istuntotunnisteen tiiviste.
- Istunnoilla on vanhenemisaika, viimeisen käytön aika ja yksittäinen tai kaikkien istuntojen mitätöinti.
- Kirjautumisen jälkeen istuntotunniste vaihdetaan (session fixation -suojaus).
- Tilaa muuttavat pyynnöt suojataan CSRF-tokenilla. Tokenin tiiviste tallennetaan istuntoon.
- Kirjautumisyrityksiä rajoitetaan. Virhevastaukset eivät paljasta, oliko käyttäjätunnus vai salasana väärä.
- Julkista rekisteröitymisreittiä ei toteuteta.

## 6. API:n alustava reittiluettelo

Kaikki reitit ovat loogisesti `/v1/`-alkuisia ja palauttavat JSONia. Hallitun Nginxin vuoksi reitti annetaan `r`-kyselyparametrissa, esimerkiksi `/api/?r=%2Fv1%2Fauth%2Flogin`.

### Tunnistautuminen
- `POST /auth/login`: kirjautuminen
- `POST /auth/logout`: nykyisen istunnon sulkeminen
- `POST /auth/logout-all`: käyttäjän kaikkien istuntojen sulkeminen
- `GET /auth/me`: nykyisen käyttäjän ja roolien tiedot
- `GET /auth/sessions`: omien istuntojen luettelo
- `DELETE /auth/sessions/{id}`: yksittäisen istunnon sulkeminen

### Käyttäjähallinta (edellyttää `users.manage`)
- `GET /users`: käyttäjäluettelo
- `POST /users`: käyttäjän luominen
- `GET /users/{id}`: käyttäjän tiedot
- `PATCH /users/{id}`: käyttäjän tietojen tai roolien muuttaminen
- `DELETE /users/{id}`: tilin poistaminen käytöstä, ei historian fyysistä poistamista

### Lukutila (edellyttää kirjautumista ja `reader.sync`)
- `GET /reader/states`: käyttäjän lukutilan alkulataus
- `PUT /reader/states/{guid}`: yhden julkaisun lukutilan muuttaminen
- `GET /reader/changes?after={cursor}`: muutokset annetun synkronointikursorin jälkeen

Synkronointi käyttää kasvavaa muutostunnistetta, ei pelkkää kellonaikaa. Näin samalla sekunnilla tapahtuvat muutokset eivät jää välistä. API palauttaa uuden kursorin vasta palautettujen muutosten jälkeen.

### Tulevat Valvomon hallintareitit
Työjonon ja tehtävien muokkausreitit määritellään vasta, kun niiden tietomallit ja nykyiset GitHub-työnkulut on tarkastettu. Kaikki kirjoitukset kulkevat API:n kautta, tarkistavat erillisen oikeuden ja tuottavat auditointitapahtuman.

## 7. Lukijan paikallinen toiminta ja synkronointi

- Lukija säilyy ilman kirjautumista käytettävänä.
- Kirjautuneen käyttäjän lukutila, synkronointikursori ja lähettämättömien muutosten jono tallennetaan palvelimelle sekä paikallisesti selaimen `localStorage`-tallennukseen käyttäjäkohtaisilla avaimilla.
- Paikalliset muutokset eivät katoa API:n ollessa poissa käytöstä.
- Ensimmäisellä kirjautumiskerralla synkronointi hakee palvelimen lukutilan kokonaiskuvan. Sen jälkeen se hakee vain muutostunnisteen jälkeiset muutokset `/reader/changes`-reitiltä ja lähettää paikallisen jonon muutokset palvelimelle.
- Ristiriitojen ratkaisu määritellään eksplisiittisesti. Käyttäjän viimeisin palvelimelle hyväksytty tilamuutos ratkaisee saman artikkelin tilan; muutosten järjestys perustuu palvelimen antamaan muutostunnisteeseen.
- Julkaisun pysyvä GUID on synkronoinnin avain. Sama julkaisu ei saa saada uutta GUID:tä uudelleenjulkaisussa, jos sen halutaan säilyttävän lukutilansa.

## 8. Tietoturva ja tietojen säilytys

- Kaikki suojatut API-reitit tarkistavat istunnon ja oikeudet palvelimella.
- PDO-kyselyt parametrisoidaan.
- CSRF-suojaus, evästeiden suojaus, kirjautumisyritysten rajoitus ja salasanatiivisteet ovat pakollisia.
- Tietokanta ja salaisuudet sijaitsevat web-juuren ulkopuolella.
- API ei palauta sisäisiä virheilmoituksia tai tietokantapoikkeuksia asiakkaalle.
- Audit-loki ei sisällä salasanoja, token-arvoja tai muita salaisuuksia.
- Tietokannasta tehdään säännölliset, palautettaviksi testatut varmuuskopiot.
- Käyttäjätilin poistaminen tarkoittaa ensisijaisesti deaktivointia; henkilötietojen poistamisen käytäntö määritellään erikseen.

## 9. Tietokannan vaihtaminen

Sovelluslogiikka ei muodosta tietokantakohtaisia SQL-lauseita suoraan. PDO-yhteys, kyselyiden suoritus ja tietokantakohtaiset erot keskitetään pieneen tietokantakerrokseen.

SQLite- ja mahdollinen PostgreSQL-toteutus saavat omat skeema-/migraatiotiedostonsa. Yhteiset kyselyt pidetään SQL-standardin yhteensopivina aina kun se on järkevää. Tunnisteiden luonti, boolean-arvot, päivämäärät ja transaktiot käsitellään tietokantakerroksessa.

Tietokannan vaihto edellyttää tietojen vientiä, tuontia, eheystarkistuksia ja asetuksen vaihtamista. Pelkkä ajurin asetuksen muuttaminen ei yksin riitä.

## 10. Toteutusvaiheet

1. **Perusta:** API:n hakemistorakenne, yksityinen tietokantapolku, PDO-yhteys, skeema, migraatiot, varmuuskopiointi ja testit.
2. **Tunnistautuminen:** ensimmäisen ylläpitäjän komentorivityökalu, kirjautuminen, istunnot, CSRF, uloskirjautuminen ja roolit.
3. **Lukutilan synkronointi:** API, käyttäjäkohtainen paikallinen tallennus, muutosten jonotus, alkusynkronointi ja kursoripohjainen päivityssynkronointi Lukijassa.
4. **Valvomon käyttöoikeusperusta:** nykyinen Valvomo pysyy julkisena. Roolien oikeudet testataan, ja myöhemmin lisättävät suojatut toiminnot tarkistavat käyttöoikeuden erikseen API:ssa. Nykyiseen näkymään ei lisätä kirjautumispakkoa.
5. **Valvomon muokkaustoiminnot:** erikseen määriteltävät työjonon ja tehtävien kirjoitusrajapinnat auditointilokeineen.

Jokainen vaihe testataan erikseen. Käyttöönottoa ei tehdä ennen kuin palvelimen yksityinen tietokantapolku, PHP-FPM:n kirjoitusoikeudet, varmuuskopiointi ja API:n reititys on varmistettu.

## 11. Rajaukset

Ensimmäiseen versioon ei toteuteta:
- julkista rekisteröitymistä
- sosiaalisen median kirjautumista tai ulkoista identiteetintarjoajaa
- sähköpostitse tehtävää salasanan palautusta ennen kuin lähetyspalvelu on päätetty
- monimutkaista organisaatio- tai ryhmäkohtaista käyttöoikeusmallia
- Valvomon työjonon kirjoitustoimintoja ennen kuin nykyiset tehtävä- ja GitHub-työnkulut on tarkastettu
- raporttien tai arkiston siirtämistä SQLite-tietokantaan

Nämä voidaan lisätä myöhemmin todellisen tarpeen perusteella.


## Monitor-rekisterin hallinta

Monitorien ensisijainen tietolähde on `aiheseurain/tasks/monitors.json` GitHub-repositoriossa. Valvomon selain ei kirjoita GitHubiin eikä palvelimen tiedostoihin suoraan, vaan käyttää API:a.

API-reitit:
- `GET /v1/monitors`: palauttaa rekisterin seurannat.
- `POST /v1/monitors`: luo uuden seurannan. `monitor_id` on pysyvä eikä sitä voi käyttää uudelleen.
- `PUT /v1/monitors/{monitor_id}`: muuttaa näyttönimeä ja profiililistaa; tunniste, aihe ja tehtävätyyppi pysyvät muuttumattomina.
- `PATCH /v1/monitors/{monitor_id}`: muuttaa `active`-tilaa. Deaktivointi ei keskeytä jo käynnissä olevaa tehtävää.
- Fyysistä DELETE-toimintoa ei ole: seurannan historia ja tunniste säilytetään.

Kirjoitusreitit edellyttävät kirjautunutta käyttäjää, `tasks.edit`-oikeutta ja CSRF-tokenia. Jokainen muutos kirjataan audit-lokiin. API lukee rekisterin GitHub Contents API:sta ja tallentaa muutoksen uutena commitina `main`-haaraan. Näin GitHub Actions ja palvelin käyttävät samaa lähdettä, eikä seuraava käyttöönotto ylikirjoita käyttöliittymästä tehtyjä muutoksia.

Palvelimen Gitin ulkopuoliseen `api/config.local.php`-tiedostoon lisätään `github_repository` ja `github_token`. Tokenille annetaan vain kyseisen repositorion Contents-luku- ja kirjoitusoikeus (fine-grained token). Tokenia ei toimiteta selaimelle eikä kirjata lokeihin. Ilman tokenia monitorien hallinta palauttaa `monitor_repository_unavailable` eikä tee paikallista, GitHubista poikkeavaa muutosta.


## 12. Nykyisen toteutuksen tila (2.1.2027)

Tämä dokumentti alkoi arkkitehtuurisuunnitelmana. Seuraava yhteenveto erottaa nykyisen lähdekoodin mukaisen toteutuksen alkuperäisistä suunnitelmista.

### Toteutettu
- PHP 8.3 -API, PDO/SQLite-tietokantakerros ja versionoidut migraatiot (001–010).
- Käyttäjät, roolit, oikeudet, istunnot, kirjautumisyritysten rajoitus, CSRF-suojaus ja audit-loki.
- Ylläpitäjän luonti komentoriviltä; julkista rekisteröitymisreittiä ei ole.
- Lukijan lukutilan ja kirjanmerkkien tilannekuvat sekä kursoripohjaiset muutosrajapinnat.
- Monitorirekisterin luku ja muokkaus GitHubin kautta, monitorin RSS-syötteen alustaminen sekä jonotoiminnot.
- Aiheiden, tehtävätyyppien ja profiilien Markdown-ohjeiden luku/muokkaus sekä niiden näyttönimien hallinta.
- Näytös-, TV-esitys- ja bingorekisterien luku.
- Valvomon ilmoitussäännöt, webhook-kohteiden listaus, viestipohjat, jono, lähetettyjen viestien tarkastelu ja uudelleenyritys.
- Yhteinen käyttäjätilikäyttöliittymä etusivulla, Lukijassa ja Valvomossa.

### Toteutuksen rajat ja asetuksista riippuva toiminta
- Sivujen kirjautumisvaatimus määräytyy palvelimen yksityisestä `config/access.php`-tiedostosta. Deploy luo sen oletuksella `require_login => true`; puuttuva tai virheellinen tiedosto tulkitaan myös kirjautumista vaativaksi.
- Julkisen sivutilan voi ottaa käyttöön asettamalla `require_login => false`. Tämä ei poista kirjautumis- ja käyttöoikeusvaatimuksia kirjoittavilta API-reiteiltä.
- Valvomon tehtäväjonon hallinta käyttää GitHub-repositorion nykyisiä tehtävä- ja jonotiedostoja. API:n tietokantaan ei ole toteutettu erillistä tehtäväjonon tietomallia.
- Tietokannan migraatiot suoritetaan API:n käynnistyksessä; migraatioita ei ole siirretty erilliseksi ylläpitokomentovaiheeksi.
- PostgreSQL-tukea ei ole toteutettu. Tietokantakerros on toistaiseksi SQLite/PDO.
- Sähköpostin salasanan palautusta, julkista rekisteröitymistä ja selainpuolen suoraa GitHub-kirjoitusta ei ole toteutettu.

### Lähdekoodin mukaiset lisärajapinnat
Tarkka ja ylläpidettävä reittiluettelo on [API:n käyttöönotto- ja reittidokumentaatiossa](../api/README.md). Siellä kuvataan myös monitorien, ilmoitusten, näyttönimien, ohjetiedostojen, TV-esitysten ja bingorekisterien reitit. Tämä suunnitelmadokumentti ei ole yksinään täydellinen API-referenssi.

