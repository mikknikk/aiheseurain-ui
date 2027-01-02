// Shared navigation for the entire site. Edit these lists to change navigation everywhere.
(() => {
  const root = new URL("../", document.currentScript.src);
  const pages = [["", "Etusivu"], ["lukija/", "Lukija"], ["valvomo/", "Valvomo"]];
  const readerPages = [["lukija/", "Julkaisut"], ["lukija/screenings/", "Näytösdata"], ["lukija/tv/", "TV-data"], ["lukija/bingo/", "Tulevaisuusbingot"]];
  const valvomoPages = [["valvomo/", "Etusivu"], ["valvomo/tasks/", "Tehtävät"], ["valvomo/monitors/", "Seurantakohteet"], ["valvomo/topics/", "Aiheet"], ["valvomo/task-types/", "Tehtävätyypit"], ["valvomo/profiles/", "Profiilit"], ["valvomo/notifications/", "Ilmoitukset"]];
  const current = normalize(location.pathname);
  const section = document.body.dataset.section;
  const header = document.querySelector(".site-topbar");
  if (header) {
    const brand = document.createElement("a");
    brand.className = "site-brand";
    brand.href = root.href;
    const mark = document.createElement("span");
    mark.className = "site-brand-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "A";
    const name = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = "Aiheseurain";
    const subtitle = document.createElement("small");
    subtitle.textContent = section;
    name.append(title, subtitle);
    brand.append(mark, name);
    const nav = document.createElement("nav");
    nav.className = "site-nav";
    nav.setAttribute("aria-label", "Päänavigaatio");
    const account = header.querySelector("[data-account-ui]");
    header.replaceChildren(brand, nav);
    if (account) header.append(account);
    render(nav, pages, section === "Etusivu" ? "" : section === "Lukija" ? "lukija/" : "valvomo/");
  }
  const reader = document.querySelector("[data-reader-navigation]");
  if (reader) render(reader, readerPages, null);
  const valvomo = document.querySelector("[data-valvomo-navigation]");
  if (valvomo) render(valvomo, valvomoPages, null);
  function normalize(path) {
    if (path.endsWith("index.html")) path = path.slice(0, -10);
    return path.endsWith("/") ? path.slice(0, -1) : path;
  }
  function render(nav, entries, activeSection) {
    for (const [path, label] of entries) {
      const url = new URL(path, root);
      const link = document.createElement("a");
      link.href = url.href;
      link.textContent = label;
      if (activeSection !== null ? path === activeSection : normalize(url.pathname) === current) {
        link.setAttribute("aria-current", "page");
      }
      nav.append(link);
    }
  }
})();
