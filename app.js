(() => {
  "use strict";

  const INDEX_URL = new URL("../feeds/index.json", window.location.href);
  const state = {
    feeds: [],
    articles: [],
    activeTopic: "all",
    search: "",
    sort: "newest",
    expandedId: null,
    errors: [],
    generatedAt: null
  };

  const el = {
    status: document.querySelector("#status"),
    refresh: document.querySelector("#refresh-button"),
    topics: document.querySelector("#topic-list"),
    topicCount: document.querySelector("#topic-count"),
    title: document.querySelector("#page-title"),
    description: document.querySelector("#page-description"),
    search: document.querySelector("#search-input"),
    sort: document.querySelector("#sort-select"),
    summary: document.querySelector("#result-summary"),
    errors: document.querySelector("#error-area"),
    list: document.querySelector("#article-list"),
    updated: document.querySelector("#updated-at")
  };

  const parserRegistry = {
    "application/rss+xml": parseRss,
    "application/xml": parseRss,
    "text/xml": parseRss,
    "xml": parseRss
  };

  function setStatus(message, isError = false) {
    el.status.textContent = message;
    el.status.classList.toggle("error", isError);
  }

  function textOf(parent, selectors) {
    for (const selector of selectors) {
      const node = parent.querySelector(selector);
      if (node && node.textContent.trim()) return node.textContent.trim();
    }
    return "";
  }

  function firstChildText(parent, localName) {
    const node = Array.from(parent.children).find(child =>
      child.localName && child.localName.toLowerCase() === localName.toLowerCase()
    );
    return node ? node.textContent.trim() : "";
  }

  function parseRss(xmlText, feed) {
    const doc = new DOMParser().parseFromString(xmlText, "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("RSS-tiedoston XML-rakenne ei ole kelvollinen.");

    const items = Array.from(doc.getElementsByTagName("item"));
    return items.map((item, index) => {
      const title = firstChildText(item, "title") || "Nimetön julkaisu";
      const description = firstChildText(item, "description");
      const encodedNode = Array.from(item.children).find(node =>
        node.localName === "encoded" && node.namespaceURI === "http://purl.org/rss/1.0/modules/content/"
      ) || Array.from(item.children).find(node => node.nodeName.toLowerCase() === "content:encoded");
      const encoded = encodedNode ? encodedNode.textContent.trim() : "";
      const content = encoded || description || "<p>Tälle julkaisulle ei ole sisältöä.</p>";
      const dateText = firstChildText(item, "pubDate") || firstChildText(item, "date");
      const date = dateText ? new Date(dateText) : null;
      const link = firstChildText(item, "link");
      const guid = firstChildText(item, "guid") || link || title + "-" + index;
      return {
        id: feed.topic_id + "/" + feed.task_type_id + "/" + guid,
        topicId: feed.topic_id,
        taskTypeId: feed.task_type_id,
        topicLabel: humanize(feed.topic_id),
        title,
        date: date && !Number.isNaN(date.getTime()) ? date : null,
        dateText,
        preview: plainText(description || content).slice(0, 280),
        content,
        link,
        source: feed.path
      };
    });
  }

  function plainText(html) {
    const doc = new DOMParser().parseFromString(String(html), "text/html");
    return (doc.body.textContent || "").replace(/\\s+/g, " ").trim();
  }

  function humanize(value) {
    return String(value || "")
      .replace(/[-_]+/g, " ")
      .replace(/\\b\\w/g, char => char.toLocaleUpperCase("fi"));
  }

  function safeContent(html) {
    const parsed = new DOMParser().parseFromString(String(html), "text/html");
    const allowed = new Set([
      "A", "B", "BLOCKQUOTE", "BR", "CAPTION", "CODE", "DD", "DEL", "DIV", "DL",
      "DT", "EM", "FIGCAPTION", "FIGURE", "H1", "H2", "H3", "H4", "HR", "I",
      "IMG", "LI", "OL", "P", "PRE", "S", "SMALL", "SPAN", "STRONG", "SUB",
      "SUP", "TABLE", "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "U", "UL"
    ]);
    const urlAllowed = value => {
      try {
        const url = new URL(value, window.location.href);
        return ["http:", "https:"].includes(url.protocol);
      } catch { return false; }
    };

    function clean(node) {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === Node.ELEMENT_NODE) {
          if (!allowed.has(child.tagName)) {
            if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "FORM", "INPUT", "BUTTON"].includes(child.tagName)) {
              child.remove();
            } else {
              child.replaceWith(...Array.from(child.childNodes));
            }
            continue;
          }
          for (const attr of Array.from(child.attributes)) {
            const name = attr.name.toLowerCase();
            if (child.tagName === "A" && name === "href" && urlAllowed(attr.value)) continue;
            if (child.tagName === "IMG" && name === "src" && urlAllowed(attr.value)) continue;
            if (child.tagName === "IMG" && ["alt", "width", "height"].includes(name)) continue;
            if (child.tagName === "TD" || child.tagName === "TH") {
              if (["colspan", "rowspan"].includes(name) && /^\\d{1,2}$/.test(attr.value)) continue;
            }
            child.removeAttribute(attr.name);
          }
          if (child.tagName === "A") {
            child.setAttribute("rel", "noopener noreferrer");
            child.setAttribute("target", "_blank");
          }
          clean(child);
        } else if (child.nodeType !== Node.TEXT_NODE) {
          child.remove();
        }
      }
    }

    clean(parsed.body);
    return parsed.body.innerHTML;
  }

  async function fetchText(url) {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("HTTP " + response.status + " (" + url.pathname + ")");
    return response.text();
  }

  async function loadAll() {
    el.refresh.disabled = true;
    el.list.setAttribute("aria-busy", "true");
    el.list.innerHTML = '<div class="loading-card"><span class="spinner" aria-hidden="true"></span>Ladataan syötteitä…</div>';
    el.errors.hidden = true;
    el.errors.textContent = "";
    state.errors = [];
    setStatus("Päivitetään…");

    try {
      const indexText = await fetchText(INDEX_URL);
      const index = JSON.parse(indexText);
      if (!index || !Array.isArray(index.feeds)) throw new Error("feeds/index.json ei sisällä feeds-listaa.");
      state.generatedAt = index.generated_at || null;
      state.feeds = index.feeds.filter(feed =>
        feed && typeof feed.path === "string" && typeof feed.topic_id === "string"
      );

      const results = await Promise.all(state.feeds.map(async feed => {
        try {
          const url = new URL(feed.path, INDEX_URL);
          const extension = url.pathname.split(".").pop().toLowerCase();
          const parser = parserRegistry[extension] || parserRegistry["application/rss+xml"];
          const content = await fetchText(url);
          return parser(content, feed);
        } catch (error) {
          state.errors.push(humanize(feed.topic_id) + ": " + error.message);
          return [];
        }
      }));

      state.articles = results.flat();
      state.articles.sort((a, b) => (b.date?.getTime() || 0) - (a.date?.getTime() || 0));
      render();
      const successful = state.feeds.length - state.errors.length;
      setStatus(state.errors.length ? "Osittainen lataus" : "Julkaisut ajan tasalla", state.errors.length > 0);
      el.updated.textContent = state.generatedAt
        ? "Syötehakemisto luotu " + formatDate(new Date(state.generatedAt), true)
        : "Syötehakemiston päivitysaika ei tiedossa";
      if (!state.feeds.length) setStatus("Ei julkaisuja");
      if (state.errors.length) {
        el.errors.hidden = false;
        const box = document.createElement("div");
        box.className = "error-card";
        box.textContent = "Kaikkia syötteitä ei voitu ladata: " + state.errors.join(" · ");
        el.errors.append(box);
      }
    } catch (error) {
      state.articles = [];
      render();
      setStatus("Lataus epäonnistui", true);
      el.errors.hidden = false;
      const box = document.createElement("div");
      box.className = "error-card";
      box.textContent = "Julkaisuja ei voitu ladata. Tarkista, että lukijaan ja /feeds/index.json-tiedostoon pääsee selaimella. " + error.message;
      el.errors.append(box);
    } finally {
      el.refresh.disabled = false;
      el.list.setAttribute("aria-busy", "false");
    }
  }

  function formatDate(date, includeTime = false) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "Päivämäärä tuntematon";
    return new Intl.DateTimeFormat("fi-FI", {
      dateStyle: "medium",
      ...(includeTime ? { timeStyle: "short" } : {})
    }).format(date);
  }

  function topicCounts() {
    const counts = new Map();
    for (const article of state.articles) counts.set(article.topicId, (counts.get(article.topicId) || 0) + 1);
    return counts;
  }

  function renderTopics() {
    const counts = topicCounts();
    const topics = Array.from(new Set(state.feeds.map(feed => feed.topic_id))).sort((a, b) => a.localeCompare(b, "fi"));
    el.topicCount.textContent = String(topics.length);
    el.topics.replaceChildren();

    const allButton = makeTopicButton("all", "Kaikki julkaisut", state.articles.length);
    el.topics.append(allButton);
    for (const topic of topics) {
      el.topics.append(makeTopicButton(topic, humanize(topic), counts.get(topic) || 0));
    }
  }

  function makeTopicButton(id, label, count) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "topic-button" + (state.activeTopic === id ? " active" : "");
    button.dataset.topic = id;
    button.append(document.createTextNode(label));
    const total = document.createElement("span");
    total.className = "topic-total";
    total.textContent = String(count);
    button.append(total);
    button.addEventListener("click", () => {
      state.activeTopic = id;
      state.expandedId = null;
      render();
    });
    return button;
  }

  function render() {
    renderTopics();
    const query = state.search.toLocaleLowerCase("fi").trim();
    let articles = state.articles.filter(article => {
      const topicMatches = state.activeTopic === "all" || article.topicId === state.activeTopic;
      const textMatches = !query || (article.title + " " + article.preview + " " + article.topicLabel)
        .toLocaleLowerCase("fi").includes(query);
      return topicMatches && textMatches;
    });

    articles.sort((a, b) => {
      const diff = (a.date?.getTime() || 0) - (b.date?.getTime() || 0);
      return state.sort === "newest" ? -diff : diff;
    });

    const selectedTopic = state.activeTopic === "all" ? null : humanize(state.activeTopic);
    el.title.textContent = selectedTopic || "Kaikki julkaisut";
    el.description.textContent = selectedTopic
      ? "Aiheen uusimmat julkaisut ja raportit."
      : "Aiheseuraimen seuranta-aiheiden uusimmat raportit yhdessä paikassa.";
    el.summary.textContent = articles.length + (articles.length === 1 ? " julkaisu" : " julkaisua");
    el.list.replaceChildren();

    if (!articles.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = state.articles.length
        ? "Hakuehdoilla ei löytynyt julkaisuja."
        : "Julkaisuja ei vielä ole saatavilla.";
      el.list.append(empty);
      return;
    }

    for (const article of articles) el.list.append(makeArticleCard(article));
  }

  function makeArticleCard(article) {
    const card = document.createElement("article");
    const expanded = state.expandedId === article.id;
    card.className = "article-card" + (expanded ? " expanded" : "");

    const summary = document.createElement("button");
    summary.type = "button";
    summary.className = "article-summary";
    summary.setAttribute("aria-expanded", String(expanded));

    const meta = document.createElement("span");
    meta.className = "article-meta";
    const topic = document.createElement("span");
    topic.className = "article-topic";
    topic.textContent = article.topicLabel;
    const date = document.createElement("time");
    date.className = "article-date";
    if (article.date) date.dateTime = article.date.toISOString();
    date.textContent = article.date ? formatDate(article.date) : "Päivämäärä tuntematon";
    meta.append(topic, date);

    const title = document.createElement("span");
    title.className = "article-title";
    title.textContent = article.title;

    const preview = document.createElement("span");
    preview.className = "article-preview";
    preview.textContent = article.preview;

    const toggle = document.createElement("span");
    toggle.className = "article-toggle";
    const toggleText = document.createElement("span");
    toggleText.textContent = expanded ? "Sulje julkaisu" : "Lue julkaisu";
    const chevron = document.createElement("span");
    chevron.className = "chevron";
    chevron.textContent = "⌄";
    toggle.append(toggleText, chevron);

    summary.append(meta, title, preview, toggle);
    summary.addEventListener("click", () => {
      state.expandedId = expanded ? null : article.id;
      render();
      if (!expanded) {
        const opened = document.querySelector(".article-card.expanded");
        if (opened) opened.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    });
    card.append(summary);

    const body = document.createElement("div");
    body.className = "article-body";
    body.hidden = !expanded;
    body.innerHTML = safeContent(article.content);
    if (article.link && /^https?:\\/\\//i.test(article.link)) {
      const source = document.createElement("a");
      source.className = "article-source";
      source.href = article.link;
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.textContent = "Avaa alkuperäinen lähde ↗";
      body.append(source);
    }
    card.append(body);
    return card;
  }

  el.search.addEventListener("input", event => {
    state.search = event.target.value;
    render();
  });
  el.sort.addEventListener("change", event => {
    state.sort = event.target.value;
    render();
  });
  el.refresh.addEventListener("click", loadAll);

  loadAll();
})();
