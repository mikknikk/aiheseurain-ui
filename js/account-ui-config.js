/**
 * Aiheseuraimen yhteisen käyttäjätilin feature flag.
 *
 * KÄYTTÖÖNOTTO:
 * - false = yhteisen käyttäjätilin käyttöliittymä on pois käytöstä.
 * - true  = käyttöliittymä yrittää käyttää account-adapter.js-sovitinta.
 *
 * Huomaa: true ei yksin toteuta kirjautumista. Ennen päälle kytkemistä
 * account-adapter.js:n täytyy olla toteutettu ja kytketty olemassa olevaan
 * kirjautumisratkaisuun. Puuttuva sovitin jätetään pois päältä -tilaan
 * (fail closed), eikä käyttöliittymä tarjoa toimimattomia kirjautumispainikkeita.
 */
window.AIHESEURAIN_CONFIG = Object.freeze({
  // VAIHDA false -> true vasta, kun account-adapter.js on valmis ja testattu.
  ENABLE_SHARED_ACCOUNT_UI: false
});
