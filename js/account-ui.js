/**
 * Yhteinen käyttäjätilanäkymä kaikille Aiheseuraimen sivuille.
 * Varsinainen kirjautuminen ja istunto ovat account-core.js:n vastuulla.
 */
(() => {
  "use strict";
  const config = window.AIHESEURAIN_CONFIG || {};
  const roots = document.querySelectorAll("[data-account-ui]");
  if (!roots.length || config.ENABLE_SHARED_ACCOUNT_UI !== true) {
    roots.forEach(root => { root.hidden = true; });
    return;
  }
  const account = window.AiheseurainAccount;
  if (!account) {
    roots.forEach(root => { root.textContent = "Käyttäjätili ei ole käytettävissä"; });
    return;
  }

  function render(root, user) {
    root.replaceChildren();
    root.hidden = false;
    const label = document.createElement("span");
    label.className = "site-account-label";
    label.textContent = user
      ? (user.display_name || user.username || "Kirjautunut")
      : "Et ole kirjautunut";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "site-account-action";
    button.textContent = user ? "Käyttäjätili" : "Kirjaudu";
    button.addEventListener("click", () => account.openLogin());
    root.append(label, button);
  }

  function update(event) {
    roots.forEach(root => render(root, event?.detail ? event.detail.user : account.getCurrentUser()));
  }
  window.addEventListener("aiheseurain:account-change", update);
  roots.forEach(root => render(root, account.getCurrentUser()));
  void account.initialize().then(user => roots.forEach(root => render(root, user))).catch(() => {
    roots.forEach(root => {
      root.replaceChildren();
      const label = document.createElement("span");
      label.className = "site-account-label";
      label.textContent = "Käyttäjätilin tilaa ei voitu tarkistaa";
      root.append(label);
    });
  });
})();
