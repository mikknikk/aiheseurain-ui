// Shared Valvomo navigation. Add or reorder pages only here.
(() => {
  const script = document.currentScript;
  const root = new URL("../", script.src);
  const pages = [
    ["", "Etusivu"],
    ["monitors/", "Seurantakohteet"],
    ["topics/", "Aiheet"],
    ["task-types/", "Tehtävätyypit"],
    ["profiles/", "Profiilit"],
    ["notifications/", "Ilmoitukset"]
  ];
  const nav = document.querySelector(".app-subnav");
  if (!nav) return;
  const current = location.pathname.replace(/index\.html$/, "").replace(/\/$/, "");
  nav.replaceChildren();
  for (const [path, label] of pages) {
    const link = document.createElement("a");
    const url = new URL(path, root);
    link.href = url.href;
    link.textContent = label;
    if (url.pathname.replace(/\/$/, "") === current) link.setAttribute("aria-current", "page");
    nav.append(link);
  }
})();
