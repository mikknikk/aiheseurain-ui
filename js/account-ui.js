/**
 * Yhteisen käyttäjätilan esityskerros Etusivulle ja Valvomoon.
 *
 * Tämä tiedosto EI käsittele salasanoja, evästeitä, istuntoja, CSRF-tunnisteita
 * eikä käyttöoikeuksia. Ne kuuluvat olemassa olevaan kirjautumisratkaisuun.
 *
 * Kun kirjautumisratkaisun yhteensopiva sovitin on olemassa, sen tulee tarjota:
 *   window.AiheseurainAccount.getCurrentUser() -> Promise<null | { displayName: string }>
 *   window.AiheseurainAccount.openLogin()      -> avaa olemassa olevan kirjautumisnäkymän
 *   window.AiheseurainAccount.logout()         -> Promise<void>
 *
 * Älä toteuta näitä toimintoja tässä tiedostossa. Sovittimen kytkentä kuvataan
 * docs/account-ui-integration.md-tiedostossa.
 */
(() => {
  const config = window.AIHESEURAIN_CONFIG || {};
  const roots = document.querySelectorAll("[data-account-ui]");
  if (!roots.length) return;

  const adapter = window.AiheseurainAccount;
  const connected = config.AUTH_UI_MODE === "connected" &&
    adapter &&
    typeof adapter.getCurrentUser === "function" &&
    typeof adapter.openLogin === "function" &&
    typeof adapter.logout === "function";

  function render(root, user) {
    root.replaceChildren();
    const label = document.createElement("span");
    label.className = "site-account-label";

    if (!connected) {
      label.textContent = "Käyttäjätili";
      const note = document.createElement("span");
      note.className = "site-account-note";
      note.textContent = "Kirjautumisen kytkentä odottaa sovitinta";
      root.append(label, note);
      return;
    }

    if (user) {
      label.textContent = user.displayName || "Kirjautunut";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "site-account-action";
      button.textContent = "Kirjaudu ulos";
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          await adapter.logout();
          await refresh(root);
        } catch {
          button.disabled = false;
          button.textContent = "Uloskirjautuminen epäonnistui";
        }
      });
      root.append(label, button);
    } else {
      label.textContent = "Et ole kirjautunut";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "site-account-action";
      button.textContent = "Kirjaudu";
      button.addEventListener("click", () => adapter.openLogin());
      root.append(label, button);
    }
  }

  async function refresh(root) {
    try {
      const user = await adapter.getCurrentUser();
      render(root, user);
    } catch {
      root.textContent = "Käyttäjätilin tilaa ei voitu tarkistaa";
    }
  }

  roots.forEach(root => {
    if (connected) refresh(root);
    else render(root, null);
  });
})();
