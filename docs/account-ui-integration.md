# Yhteisen käyttäjätilin käyttöönotto

Yhteisen käyttäjätilin käyttöliittymässä on feature flag. Se on oletuksena
pois päältä. Lukijan nykyinen kirjautumistoteutus säilyy ennallaan.

## 1. Feature flag

Tiedosto: `js/account-ui-config.js`

Oletusarvo (pois päältä):

```js
window.AIHESEURAIN_CONFIG = Object.freeze({
  // false = ominaisuus pois käytöstä
  // true  = ottaa yhteisen käyttäjätilan käyttöliittymän käyttöön,
  //         kun account-adapter.js on myös toteutettu ja ladattu.
  ENABLE_SHARED_ACCOUNT_UI: false
});
```

Kun sovitin on toteutettu ja testattu, ominaisuuden voi ottaa käyttöön
vaihtamalla vain tämän arvon:

```js
ENABLE_SHARED_ACCOUNT_UI: true
```

Kun arvo on `false`, Etusivu ja Valvomo eivät näytä käyttäjätilin
käyttöliittymää eivätkä yritä alustaa sitä.

**Huomaa:** feature flag ei itsessään luo kirjautumista. Jos arvo on `true`
mutta sovitin puuttuu, sivu näyttää ilmoituksen siitä, ettei kytkentä ole
valmis. Kirjautumistoiminnot eivät tällöin aktivoidu.

## 2. Sovitin olemassa olevaan kirjautumiseen

Tiedosto: `js/account-adapter.js` (lisätään, kun yhteys olemassa olevaan
kirjautumisratkaisuun toteutetaan).

Sovittimen on julkaistava seuraava rajapinta:

```js
window.AiheseurainAccount = {
  // Palauta null, jos käyttäjä ei ole kirjautunut.
  // Muussa tapauksessa palauta vähintään { displayName: "Näytettävä nimi" }.
  async getCurrentUser() {
    // TODO: käytä olemassa olevaa kirjautumistilan tarkistusta.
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

Tämä on rajapintamalli, ei valmis toteutus. Älä toteuta tässä käyttöliittymässä
uutta istuntojen, salasanojen, evästeiden, CSRF-suojauksen tai käyttöoikeuksien
hallintaa. Sovittimen tulee käyttää olemassa olevia toimintoja.

## 3. Skriptien latausjärjestys

Etusivulla ja Valvomossa järjestyksen tulee olla:

1. `js/account-ui-config.js`
2. `js/account-adapter.js` (kun se on olemassa)
3. `js/account-ui.js`

Sovitin ladataan ennen käyttöliittymäkerrosta.

## 4. Käyttäytyminen

- Feature flag `false`: yhteisen käyttäjätilan käyttöliittymä on piilossa.
- Feature flag `true` + sovitin puuttuu: näytetään kytkennän puuttumisesta
  kertova ilmoitus, eikä kirjautumispainikkeita näytetä.
- Feature flag `true` + sovitin käytettävissä: näytetään kirjautumis- tai
  uloskirjautumisnäkymä sovittimen palauttaman tilan mukaan.

## 5. Ennen käyttöönottoa

- [ ] Sovitin käyttää olemassa olevaa kirjautumisratkaisua.
- [ ] Kirjautumattoman ja kirjautuneen käyttäjän tila on testattu.
- [ ] Kirjautuminen ja uloskirjautuminen toimivat kaikilta sovellussivuilta.
- [ ] Palvelin tarkistaa käyttöoikeudet riippumatta käyttöliittymän tilasta.

Nykyinen asetusarvo on `false`. Ominaisuus pysyy siten pois käytöstä.
