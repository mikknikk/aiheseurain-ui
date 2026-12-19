# Yhteisen käyttäjätilin käyttöliittymän kytkentä

Tässä muutoksessa Etusivun ja Valvomon käyttäjätilin paikat on valmisteltu
yhteistä käyttöliittymää varten. Lukijan nykyistä kirjautumistoimintoa ei ole
muutettu.

## 1. Asetus, jota muutetaan

Tiedosto: `js/account-ui-config.js`

Oletusarvo:

```js
AUTH_UI_MODE: "placeholder"
```

Kun alla kuvattu sovitin on toteutettu ja testattu, tämän voi vaihtaa arvoon:

```js
AUTH_UI_MODE: "connected"
```

Älä vaihda asetusta ennen sovittimen kytkemistä. Muuten sivu näyttää edelleen
kytkennän puuttumisen eikä kirjautuminen aktivoidu.

## 2. Mihin kirjautumisen kytkentäkoodi tulee?

Tiedosto: `js/account-adapter.js` (luodaan vasta, kun olemassa olevan
kirjautumisratkaisun tekninen kytkentä voidaan tehdä ja tarkistaa).

Tiedoston tulee julkaista seuraava rajapinta:

```js
window.AiheseurainAccount = {
  // Palauta null, jos käyttäjä ei ole kirjautunut.
  // Muussa tapauksessa palauta vähintään { displayName: "Näytettävä nimi" }.
  async getCurrentUser() {
    // TODO: kytke olemassa olevaan kirjautumistilan tarkistukseen.
  },

  // Avaa olemassa oleva kirjautumisnäkymä.
  openLogin() {
    // TODO: kutsu olemassa olevaa kirjautumisnäkymää.
  },

  // Käytä olemassa olevaa uloskirjautumistoimintoa.
  async logout() {
    // TODO: kutsu olemassa olevaa uloskirjautumistoimintoa.
  }
};
```

Kommentit ovat täyttöohjeita, eivät toimivaa kirjautumiskoodia. Älä lisää
salasanojen käsittelyä, istuntojen hallintaa tai käyttöoikeustarkistuksia
käyttöliittymäkerrokseen. Sovittimen on käytettävä Aiheseuraimen jo olemassa
olevia toimintoja.

## 3. Skriptien latausjärjestys

Etusivulla ja Valvomossa järjestyksen tulee olla:

1. `js/account-ui-config.js`
2. olemassa olevaan kirjautumisratkaisuun kytketty `js/account-adapter.js`
3. `js/account-ui.js`

Sovitin ladataan ennen käyttöliittymäkerrosta, jotta
`window.AiheseurainAccount` on käytettävissä. Kun sovitinta ei ole, sivu
näyttää selkeän paikkamerkin.

## 4. Käyttöliittymän vastuut

- `js/account-ui.js`: näyttää kirjautumistilan ja välittää painallukset
  sovittimelle.
- `js/account-ui-config.js`: sisältää yhden käyttöönoton kytkimen.
- `js/account-adapter.js`: rajapinta olemassa olevaan kirjautumisratkaisuun.
- Lukijan nykyinen kirjautumiskoodi: säilyy erillisenä, kunnes yhteinen
  sovitin voidaan liittää siihen turvallisesti.

## 5. Tarkistuslista ennen kytkimen vaihtamista

- [ ] Sovitin käyttää olemassa olevaa kirjautumisratkaisua; uutta rinnakkaista
      istunto- tai kirjautumistoteutusta ei ole tehty.
- [ ] Kirjautumattoman käyttäjän tila näkyy kaikilla kolmella sivulla.
- [ ] Kirjautuneen käyttäjän nimi näkyy kaikilla kolmella sivulla.
- [ ] Kirjautuminen avaa saman kirjautumisnäkymän kaikilta sivuilta.
- [ ] Uloskirjautuminen päivittää tilan kaikilla sivuilla.
- [ ] Käyttöliittymän näyttämä tila ei korvaa palvelimen käyttöoikeustarkistuksia.

**Nykytila:** käyttöliittymän rajapinta ja ohjeistus ovat valmiit, mutta
sovitin puuttuu. Siksi asetuksen tulee pysyä arvossa `placeholder`.
