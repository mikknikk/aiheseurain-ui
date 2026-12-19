/**
 * Yhteisen käyttäjätilan esityskerros Etusivulle ja Valvomoon.
 *
 * Tämä tiedosto ei käsittele salasanoja, evästeitä, istuntoja, CSRF-tunnisteita
 * eikä käyttöoikeuksia. Ne kuuluvat olemassa olevaan kirjautumisratkaisuun.
 *
 * Sovittimen rajapinta kuvataan docs/account-ui-integration.md-tiedostossa.
 */
(() => {
  const config = window.AIHESEURAIN_CONFIG || {};
  const roots = document.querySelectorAll("[data-account-ui]");
  if (!roots.length) return;

  // Feature flag pois päältä: ei näytetä eikä alusteta yhteistä käyttäjätiliä.
  if (config.ENABLE_SHARED_ACCOUNT_UI !== true) {
    roots.forEach(root => { root.hidden = true; });
    return;
  }

  const adapter = window.AiheseurainAccount;
  const adapterReady = adapter &&
    typeof adapter.getCurrentUser === "function" &&
    typeof adapter.openLogin === "function" &&
    typeof adapter.logout === "function";

  // Fail closed: flagin päällekytkentä ilman sovitinta ei luo feikkikirjautumista.
  if (!adapterReady) {
    roots.forEach(root => {
      root.hidden = false;
      root.textContent = "Käyttäjätilin kytkentä ei ole valmis";
    });
    return;
  }

  function render(root, user) {
    root.replaceChildren();
    root.hidden = false;
    const label = document.createElement("span");
    label.className = "site-account-label";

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

  roots.forEach(refresh);
})();
