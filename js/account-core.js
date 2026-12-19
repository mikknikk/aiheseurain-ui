/**
 * Aiheseuraimen yhteinen käyttäjätilipalvelu.
 * Kaikki sivut käyttävät samaa API:a, selainistuntoa ja käyttäjätilan tapahtumia.
 * Julkisten sivujen sisältö ei edellytä kirjautumista.
 */
(() => {
  "use strict";
  if (window.AiheseurainAccount) return;

  const apiBase = new URL("../api/", document.currentScript.src);
  const channel = "BroadcastChannel" in window ? new BroadcastChannel("aiheseurain-account-v1") : null;
  const storageSignal = "aiheseurain-account-change-v1";
  let user = null;
  let csrfToken = null;
  let initPromise = null;
  let dialog = null;

  function apiUrl(route, query = {}) {
    const url = new URL(apiBase);
    url.searchParams.set("r", route);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    return url;
  }

  async function request(route, options = {}) {
    const headers = { Accept: "application/json", ...(options.headers || {}) };
    const requestOptions = {
      method: options.method || "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers
    };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      requestOptions.body = JSON.stringify(options.body);
    }
    if (options.csrf && csrfToken) headers["X-CSRF-Token"] = csrfToken;
    const response = await fetch(apiUrl(route, options.query), requestOptions);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.error || ("HTTP " + response.status));
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  function publish(broadcast = false) {
    const detail = { user };
    window.dispatchEvent(new CustomEvent("aiheseurain:account-change", { detail }));
    if (broadcast) {
      if (channel) channel.postMessage({ type: "refresh" });
      else {
        try { localStorage.setItem(storageSignal, String(Date.now())); } catch {}
      }
    }
  }

  function setSession(nextUser, nextCsrf, broadcast = false) {
    user = nextUser || null;
    csrfToken = nextCsrf || null;
    publish(broadcast);
  }

  async function refresh() {
    try {
      const data = await request("/v1/auth/me");
      setSession(data.user, data.csrf_token);
      return user;
    } catch (error) {
      if (error.status === 401) {
        setSession(null, null);
        return null;
      }
      throw error;
    }
  }

  function initialize() {
    if (!initPromise) {
      initPromise = refresh().catch(error => {
        throw error;
      });
    }
    return initPromise;
  }

  function ensureDialog() {
    if (dialog) return dialog;
    const template = document.createElement("template");
    template.innerHTML = `
      <dialog id="account-dialog" class="login-dialog" aria-labelledby="account-dialog-title">
        <div class="login-dialog-content">
          <div class="login-dialog-header">
            <h2 id="account-dialog-title">Aiheseuraimen käyttäjätili</h2>
            <button type="button" id="account-dialog-close" class="login-dialog-close" aria-label="Sulje käyttäjätili-ikkuna">×</button>
          </div>
          <p id="account-description" class="account-description">Kirjautumalla voit synkronoida lukutilasi eri laitteiden välillä.</p>
          <form id="login-form" name="login" class="login-form" method="post" action="${apiUrl("/v1/auth/login").href}" autocomplete="on">
            <p id="login-error" class="login-error" role="alert" hidden></p>
            <label for="login-username">Käyttäjätunnus</label>
            <input id="login-username" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="100">
            <label for="login-password">Salasana</label>
            <input id="login-password" name="password" type="password" autocomplete="current-password" required>
            <div class="login-actions">
              <button type="submit" class="login-submit">Kirjaudu</button>
            </div>
          </form>
          <div class="login-dialog-footer">
            <button id="logout-button" class="login-submit" type="button" hidden>Kirjaudu ulos</button>
            <button type="button" id="login-cancel" class="login-cancel">Peruuta</button>
          </div>
        </div>
      </dialog>`;
    dialog = template.content.firstElementChild;
    document.body.append(dialog);
    dialog.querySelector("#login-cancel").addEventListener("click", () => dialog.close());
    dialog.querySelector("#account-dialog-close").addEventListener("click", () => dialog.close());
    dialog.querySelector("#login-form").addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const submit = form.querySelector('button[type="submit"]');
      const errorNode = dialog.querySelector("#login-error");
      const password = dialog.querySelector("#login-password");
      errorNode.hidden = true;
      submit.disabled = true;
      try {
        const data = await request("/v1/auth/login", {
          method: "POST",
          body: {
            username: dialog.querySelector("#login-username").value.trim(),
            password: password.value
          }
        });
        password.value = "";
        setSession(data.user, data.csrf_token, true);
        try { await refresh(); } catch {}
        dialog.close();
      } catch (error) {
        errorNode.textContent = error.status === 401
          ? "Käyttäjätunnus tai salasana on väärä."
          : error.status === 429
            ? "Kirjautuminen on tilapäisesti lukittu. Yritä myöhemmin uudelleen."
            : "Kirjautuminen ei onnistunut. Tarkista yhteys ja yritä uudelleen.";
        errorNode.hidden = false;
      } finally {
        submit.disabled = false;
      }
    });
    dialog.querySelector("#logout-button").addEventListener("click", async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await logout();
      } catch {
        dialog.querySelector("#account-description").textContent = "Uloskirjautuminen ei onnistunut. Yritä uudelleen.";
      } finally {
        button.disabled = false;
      }
    });
    return dialog;
  }

  function openLogin() {
    const view = ensureDialog();
    view.querySelector("#login-error").hidden = true;
    view.querySelector("#login-form").hidden = Boolean(user);
    view.querySelector("#logout-button").hidden = !user;
    view.querySelector("#account-description").textContent = user
      ? "Kirjautunut: " + (user.display_name || user.username) + "."
      : "Kirjautumalla voit synkronoida lukutilasi eri laitteiden välillä.";
    if (typeof view.showModal === "function" && !view.open) view.showModal();
  }

  async function logout() {
    try {
      await request("/v1/auth/logout", { method: "POST", csrf: true });
    } catch (error) {
      if (error.status !== 401) throw error;
    }
    setSession(null, null, true);
    if (dialog && dialog.open) dialog.close();
  }

  async function handleRemoteChange() {
    try { await refresh(); } catch {}
  }
  if (channel) channel.addEventListener("message", handleRemoteChange);
  window.addEventListener("storage", event => {
    if (event.key === storageSignal) handleRemoteChange();
  });

  window.AiheseurainAccount = Object.freeze({
    initialize,
    refresh,
    request,
    getCurrentUser: () => user,
    getCsrfToken: () => csrfToken,
    hasRole: role => Boolean(user && Array.isArray(user.roles) && user.roles.includes(role)),
    hasPermission: permission => Boolean(user && Array.isArray(user.permissions) && user.permissions.includes(permission)),
    openLogin,
    logout
  });

  function prepareExternalLinks(root) {
    if (!root) return;
    const anchors = [];
    if (root instanceof HTMLAnchorElement) anchors.push(root);
    if (typeof root.querySelectorAll === "function") {
      anchors.push(...root.querySelectorAll("a[href]"));
    }
    for (const anchor of anchors) {
      let url;
      try { url = new URL(anchor.href, window.location.href); } catch { continue; }
      if (!["http:", "https:"].includes(url.protocol) || url.origin === window.location.origin) continue;
      anchor.target = "_blank";
      const rel = new Set((anchor.getAttribute("rel") || "").split(/\\s+/).filter(Boolean));
      rel.add("noopener");
      rel.add("noreferrer");
      anchor.setAttribute("rel", Array.from(rel).join(" "));
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    ensureDialog();
    prepareExternalLinks(document);
    if (document.body && "MutationObserver" in window) {
      const externalLinkObserver = new MutationObserver(records => {
        for (const record of records) {
          if (record.type === "attributes") prepareExternalLinks(record.target);
          for (const node of record.addedNodes) {
            if (node.nodeType === Node.ELEMENT_NODE) prepareExternalLinks(node);
          }
        }
      });
      externalLinkObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["href"]
      });
    }
    void initialize().catch(() => {});
  });
})();
