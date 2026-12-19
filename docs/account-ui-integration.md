# Yhteinen käyttäjätili

Etusivu, Lukija ja Valvomo käyttävät samaa käyttäjätilipalvelua. Kirjautuminen
ei ole sivukohtainen: palvelimen istunto ja käyttäjän tila ovat yhteiset kaikilla
sivuilla samalla verkkotunnuksella.

## Käyttömalli

- Kaikki kolme sivua ja niiden julkinen sisältö ovat käytettävissä ilman kirjautumista.
- Yläpalkin käyttäjätilipainike ja kirjautumisdialogi ovat kaikilla sivuilla samat.
- Kirjautuminen ja uloskirjautuminen tehdään yhteisen API-rajapinnan kautta.
- Käyttäjätilan muutokset välitetään avoinna oleville Aiheseurain-välilehdille.
- Lukija käyttää samaa käyttäjätilaa lukutilan synkronointiin.
- Käyttäjän roolit ja käyttöoikeudet saadaan yhteisestä `/v1/auth/me`-vastauksesta.
  Palvelin vastaa käyttöoikeuksien tarkistamisesta suojatuissa toiminnoissa.
- Julkisten julkaisujen lukeminen ei edellytä käyttäjätiliä.

## Tiedostot

- `js/account-core.js`: yhteinen API-asiakas, kirjautuminen, uloskirjautuminen,
  istunnon tarkistus ja välilehtien välinen tilapäivitys.
- `js/account-ui.js`: yhteisen käyttäjätilan näyttäminen yläpalkissa.
- `lukija/app.js`: Lukijan lukutilan käsittely; kirjautumis- ja istuntotoiminnot
  tulevat yhteisestä palvelusta.
- `api/public/index.php`: palvelimen kirjautumis-, istunto-, käyttäjä- ja
  lukutilarajapinnat.

## Käyttöönotto

Yhteinen käyttäjätilikäyttöliittymä on aina käytössä kaikilla kolmella sivulla. Erillistä feature flag -asetusta ei ole. Julkisten sivujen käyttö ei edellytä kirjautumista.

## Skriptien latausjärjestys

Kaikilla sivuilla ladataan tässä järjestyksessä:

1. `account-core.js`
2. `account-ui.js`
3. Sivun oma sovelluskoodi

Yhteinen kirjautumisdialogi luodaan `account-core.js-tiedostossa, joten
sivukohtaisia kirjautumislomakkeita ei pidä lisätä.

## Käyttöoikeudet

Käyttöliittymä voi lukea kirjautuneen käyttäjän roolit ja oikeudet
`AiheseurainAccount.getCurrentUser()`-rajapinnasta. Käyttöliittymän piilotus tai
näyttäminen ei kuitenkaan ole käyttöoikeustarkistus: kaikki suojatut API-toiminnot
tarkistavat oikeuden palvelimella.

## Testattavat tilanteet

- [ ] Etusivu, Lukija ja Valvomo avautuvat kirjautumatta.
- [ ] Kirjautuminen onnistuu miltä tahansa kolmesta sivusta.
- [ ] Siirtyminen sivulta toiselle säilyttää kirjautumistilan.
- [ ] Uloskirjautuminen yhdeltä sivulta päivittää myös muut avoimet välilehdet.
- [ ] Lukijan lukutilan synkronointi toimii kirjautuneella käyttäjällä.
- [ ] Lukijan paikallinen lukutila säilyy uloskirjautumisen jälkeen.
- [ ] Käyttöoikeudet tarkistetaan palvelimella, ei pelkästään käyttöliittymässä.

Automaattista tai selaimessa tehtävää käyttötestausta ei ole tämän muutoksen
yhteydessä vielä vahvistettu.
