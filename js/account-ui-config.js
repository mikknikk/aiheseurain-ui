/**
 * Aiheseuraimen yhteisen käyttäjätilin käyttöliittymän asetukset.
 *
 * TÄRKEÄÄ:
 * "connected" ottaa käyttöliittymän käyttöön vain, jos sivulle on lisäksi
 * liitetty toimiva AiheseurainAccount-sovitin. Tätä arvoa ei pidä vaihtaa
 * ennen kuin sovitin on toteutettu ja testattu nykyisen kirjautumisratkaisun
 * kanssa. Pelkkä tämän asetuksen vaihtaminen ei toteuta kirjautumista.
 */
window.AIHESEURAIN_CONFIG = Object.freeze({
  // VAIHDA "placeholder" -> "connected" vasta kun account-adapter.js on
  // toteutettu ja liitetty kaikkiin sovelluksiin. Oletusarvo on turvallinen.
  AUTH_UI_MODE: "placeholder"
});
