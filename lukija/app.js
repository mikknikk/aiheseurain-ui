(() => {
  "use strict";

  const INDEX_URL = new URL("../feeds/index.json", window.location.href);
  const state = {
    feeds: [],
    monitorFeeds: [],
    articles: [],
    activeTopic: "all",
    activeType: "all",
    activeMonitor: "",
    search: "",
    sort: "newest",
    readFilter: "all",
    expandedId: null,
    errors: [],
    generatedAt: null,
    topicLabels: {},
    readIds: new Set(),
    bookmarkIds: new Set(),
    bookmarkFilter: false,
    // Keep changed cards in place until the user changes the view.
    retainedIds: new Set(),
    pendingBookmarkSync: [],
    bookmarkSyncCursor: null,
    syncingBookmarks: false,
    flushingBookmarkSync: false,
    user: null,
    pendingSync: [],
    syncCursor: null,
    syncing: false,
    flushingSync: false
  };

  const el = {
    status: document.querySelector("#status"),
    refresh: document.querySelector("#refresh-button"),
    topics: document.querySelector("#topic-list"),
    topicDisclosure: document.querySelector("#topic-disclosure"),
    topicCount: document.querySelector("#topic-count"),
    title: document.querySelector("#page-title"),
    description: document.querySelector("#page-description"),
    search: document.querySelector("#search-input"),
    sort: document.querySelector("#sort-select"),
    monitor: document.querySelector("#monitor-filter"),
    readFilter: document.querySelector("#read-filter"),
    showUnread: document.querySelector("#show-unread"),
    summary: document.querySelector("#result-summary"),
    errors: document.querySelector("#error-area"),
    list: document.querySelector("#article-list"),
    updated: document.querySelector("#updated-at"),
    markAllRead: document.querySelector("#mark-all-read"),
    showBookmarks: document.querySelector("#show-bookmarks"),
    unreadFilterCount: document.querySelector("#unread-filter-count"),
    bookmarkFilterCount: document.querySelector("#bookmark-filter-count"),
    dateList: document.querySelector("#date-list"),
    dateDisclosure: document.querySelector("#date-disclosure")
  };

  const parserRegistry = {
    "application/rss+xml": parseRss,
    "application/xml": parseRss,
    "text/xml": parseRss,
    "xml": parseRss
  };

  const READ_STORAGE_KEY = "aiheseurain-lukija-read-v1";
  const SYNC_STORAGE_KEY = "aiheseurain-lukija-sync-v1";
  const SYNC_CURSOR_STORAGE_KEY = "aiheseurain-lukija-sync-cursor-v1";
  const BOOKMARK_STORAGE_KEY = "aiheseurain-lukija-bookmarks-v1";
  const BOOKMARK_SYNC_STORAGE_KEY = "aiheseurain-lukija-bookmark-sync-v1";
  const BOOKMARK_CURSOR_STORAGE_KEY = "aiheseurain-lukija-bookmark-cursor-v1";
  async function apiRequest(route, options = {}) {
    return window.AiheseurainAccount.request(route, options);
  }

  function loadPendingSync() {
    try {
      const saved = JSON.parse(localStorage.getItem(SYNC_STORAGE_KEY) || "[]");
      state.pendingSync = Array.isArray(saved)
        ? saved.filter(item => item && typeof item.guid === "string" && typeof item.is_read === "boolean")
          .map(item => ({
            user_id: item.user_id !== undefined && item.user_id !== null && Number.isInteger(Number(item.user_id))
              ? Number(item.user_id)
              : null,
            guid: item.guid,
            is_read: item.is_read
          }))
        : [];
    } catch {
      state.pendingSync = [];
    }
  }

  // Legacy queue entries without a user_id are deliberately left unassigned.
  // They must never be attributed to whichever account happens to log in next.

  function savePendingSync() {
    try {
      localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(state.pendingSync));
    } catch {
      setStatus("Synkronoinnin paikallinen jonotus ei onnistunut", true);
    }
  }

  function loadPendingBookmarkSync() {
    try {
      const saved = JSON.parse(localStorage.getItem(BOOKMARK_SYNC_STORAGE_KEY) || "[]");
      state.pendingBookmarkSync = Array.isArray(saved)
        ? saved.filter(item => item && typeof item.guid === "string" && typeof item.is_bookmarked === "boolean")
          .map(item => ({
            user_id: item.user_id !== undefined && item.user_id !== null && Number.isInteger(Number(item.user_id)) ? Number(item.user_id) : null,
            guid: item.guid,
            is_bookmarked: item.is_bookmarked
          }))
        : [];
    } catch { state.pendingBookmarkSync = []; }
  }

  function savePendingBookmarkSync() {
    try { localStorage.setItem(BOOKMARK_SYNC_STORAGE_KEY, JSON.stringify(state.pendingBookmarkSync)); }
    catch { setStatus("Kirjanmerkkien synkronointijonon tallennus ei onnistunut", true); }
  }

  function updateAccountUi() {
    // Yhteinen account-ui.js piirtää käyttäjätilan kaikilla sivuilla.
  }

  async function initializeAuth() {
    try {
      const user = await window.AiheseurainAccount.initialize();
      state.user = user;
      if (user) {
        loadAccountReadIds(user);
        loadAccountBookmarkIds(user);
      }
      updateAccountUi();
    } catch {
      state.user = null;
      updateAccountUi();
      setStatus("Kirjautumispalveluun ei saatu yhteyttä", true);
    }
  }

  // Kirjautuminen ja uloskirjautuminen hoidetaan yhteisessä account-core.js-palvelussa.

  function queueBookmarkState(articleId, isBookmarked) {
    if (!state.user) return;
    const article = state.articles.find(item => item.id === articleId);
    if (!article || !article.guid) return;
    const userId = Number(state.user.id);
    state.pendingBookmarkSync = state.pendingBookmarkSync.filter(item => item.user_id !== userId || item.guid !== article.guid);
    state.pendingBookmarkSync.push({ user_id: userId, guid: article.guid, is_bookmarked: Boolean(isBookmarked) });
    savePendingBookmarkSync();
    void flushPendingBookmarkSync();
  }

  async function flushPendingBookmarkSync() {
    if (!state.user || state.flushingBookmarkSync) return;
    state.flushingBookmarkSync = true;
    try {
      while (state.user && state.pendingBookmarkSync.some(item => item.user_id === Number(state.user.id))) {
        const index = state.pendingBookmarkSync.findIndex(item => item.user_id === Number(state.user.id));
        const change = state.pendingBookmarkSync[index];
        try {
          await apiRequest("/v1/reader/bookmarks/" + encodeURIComponent(change.guid), {
            method: "POST", body: { is_bookmarked: change.is_bookmarked }, csrf: true
          });
          state.pendingBookmarkSync.splice(index, 1);
          savePendingBookmarkSync();
        } catch (error) {
          if (error.status === 401) void window.AiheseurainAccount.refresh();
          else setStatus("Kirjanmerkin tallennus palvelimelle epäonnistui (" + (error.status ? "HTTP " + error.status : error.message || "verkkovirhe") + ")", true);
          break;
        }
      }
    } finally { state.flushingBookmarkSync = false; }
  }

  function loadBookmarks(storageKey = BOOKMARK_STORAGE_KEY) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      state.bookmarkIds = new Set(Array.isArray(saved) ? saved.filter(id => typeof id === "string") : []);
    } catch { state.bookmarkIds = new Set(); }
  }

  function saveBookmarks() {
    try {
      const key = state.user ? BOOKMARK_STORAGE_KEY + ":user:" + state.user.id : BOOKMARK_STORAGE_KEY;
      localStorage.setItem(key, JSON.stringify(Array.from(state.bookmarkIds)));
    } catch { setStatus("Kirjanmerkkien paikallinen tallennus ei onnistunut", true); }
  }

  function loadAccountBookmarkIds(user) {
    const key = BOOKMARK_STORAGE_KEY + ":user:" + user.id;
    try {
      // Guest bookmarks remain guest-only; the server is authoritative for accounts.
      const cursor = localStorage.getItem(BOOKMARK_CURSOR_STORAGE_KEY + ":" + user.id);
      state.bookmarkSyncCursor = cursor !== null && cursor !== "" && Number.isSafeInteger(Number(cursor)) && Number(cursor) >= 0 ? Number(cursor) : null;
    } catch { state.bookmarkSyncCursor = null; }
    loadBookmarks(key);
  }

  function saveBookmarkCursor() {
    if (!state.user || !Number.isInteger(state.bookmarkSyncCursor)) return;
    try { localStorage.setItem(BOOKMARK_CURSOR_STORAGE_KEY + ":" + state.user.id, String(state.bookmarkSyncCursor)); }
    catch { setStatus("Kirjanmerkkien synkronointikursorin tallennus ei onnistunut", true); }
  }

  async function syncBookmarks() {
    if (!state.user || state.syncingBookmarks) return false;
    const userId = Number(state.user.id);
    state.syncingBookmarks = true;
    try {
      let pending = new Set(state.pendingBookmarkSync.filter(item => item.user_id === userId).map(item => item.guid));
      if (state.bookmarkSyncCursor === null) {
        const snapshot = await apiRequest("/v1/reader/bookmarks");
        if (!state.user || Number(state.user.id) !== userId) return false;
        const remote = new Set((snapshot.bookmarks || []).map(item => item.article_guid));
        for (const article of state.articles) {
          if (pending.has(article.guid)) continue;
          if (remote.has(article.guid)) state.bookmarkIds.add(article.id);
          else state.bookmarkIds.delete(article.id);
        }
        state.bookmarkSyncCursor = Number.isInteger(Number(snapshot.cursor)) ? Number(snapshot.cursor) : 0;
        saveBookmarkCursor();
      } else {
        await fetchRemoteBookmarkChanges(userId, pending);
      }
      if (!state.user || Number(state.user.id) !== userId) return false;
      pending = new Set(state.pendingBookmarkSync.filter(item => item.user_id === userId).map(item => item.guid));
      saveBookmarks();
      savePendingBookmarkSync();
      await flushPendingBookmarkSync();
      if (!state.user || Number(state.user.id) !== userId || state.pendingBookmarkSync.some(item => item.user_id === userId)) return false;
      await fetchRemoteBookmarkChanges(userId, new Set());
      if (!state.user || Number(state.user.id) !== userId) return false;
      saveBookmarks();
      render();
      return true;
    } catch (error) {
      if (error.status === 401) void window.AiheseurainAccount.refresh();
      else setStatus("Kirjanmerkkien synkronointi epäonnistui (" + (error.status ? "HTTP " + error.status : error.message || "verkkovirhe") + ")", true);
      return false;
    } finally { state.syncingBookmarks = false; }
  }

  async function fetchRemoteBookmarkChanges(userId, pendingGuids) {
    let cursor = Number.isInteger(state.bookmarkSyncCursor) ? state.bookmarkSyncCursor : 0;
    while (state.user && Number(state.user.id) === userId) {
      const previous = cursor;
      const data = await apiRequest("/v1/reader/bookmark-changes", { query: { after: cursor } });
      if (!state.user || Number(state.user.id) !== userId) return false;
      for (const change of (Array.isArray(data.changes) ? data.changes : [])) {
        const article = state.articles.find(item => item.guid === change.article_guid);
        if (!article || pendingGuids.has(change.article_guid)) continue;
        if (Number(change.is_bookmarked) === 1) state.bookmarkIds.add(article.id);
        else state.bookmarkIds.delete(article.id);
      }
      const next = Number(data.cursor);
      if (Number.isInteger(next) && next < cursor) {
        // A cursor created by an older server version may include other users' IDs.
        // Reconcile from this account's snapshot instead of remaining stuck ahead.
        const snapshot = await apiRequest("/v1/reader/bookmarks");
        if (!state.user || Number(state.user.id) !== userId) return false;
        const remote = new Set((snapshot.bookmarks || []).map(item => item.article_guid));
        for (const article of state.articles) {
          if (pendingGuids.has(article.guid)) continue;
          if (remote.has(article.guid)) state.bookmarkIds.add(article.id);
          else state.bookmarkIds.delete(article.id);
        }
        const snapshotCursor = Number(snapshot.cursor);
        if (Number.isInteger(snapshotCursor) && snapshotCursor >= 0) {
          state.bookmarkSyncCursor = snapshotCursor;
          saveBookmarkCursor();
        }
        return true;
      }
      if (Number.isInteger(next) && next >= cursor) { state.bookmarkSyncCursor = next; cursor = next; saveBookmarkCursor(); }
      if (!Array.isArray(data.changes) || data.changes.length < 1000 || cursor <= previous) break;
    }
    return true;
  }

  function setBookmark(articleId, isBookmarked) {
    if (state.bookmarkFilter || state.readFilter === "unread") state.retainedIds.add(articleId);
    if (isBookmarked) state.bookmarkIds.add(articleId);
    else state.bookmarkIds.delete(articleId);
    saveBookmarks();
    queueBookmarkState(articleId, isBookmarked);
  }

  function queueReadState(articleId, isRead) {
    if (!state.user) return;
    const article = state.articles.find(item => item.id === articleId);
    if (!article || !article.guid) return;
    const userId = Number(state.user.id);
    state.pendingSync = state.pendingSync.filter(item =>
      item.user_id !== userId || item.guid !== article.guid
    );
    state.pendingSync.push({ user_id: userId, guid: article.guid, is_read: Boolean(isRead) });
    savePendingSync();
    void flushPendingSync();
  }

  async function flushPendingSync() {
    if (!state.user || state.flushingSync) return;
    state.flushingSync = true;
    try {
      while (state.pendingSync.some(item => item.user_id === Number(state.user.id)) && state.user) {
        const changeIndex = state.pendingSync.findIndex(item => item.user_id === Number(state.user.id));
        const change = state.pendingSync[changeIndex];
        try {
          await apiRequest("/v1/reader/states/" + encodeURIComponent(change.guid), {
            method: "POST", body: { is_read: change.is_read }, csrf: true
          });
          state.pendingSync.splice(changeIndex, 1);
          savePendingSync();
        } catch (error) {
          if (error.status === 401) {
            void window.AiheseurainAccount.refresh();
          } else {
            setStatus("Lukutilan tallennus palvelimelle epäonnistui (" + (error.status ? "HTTP " + error.status : error.message || "verkkovirhe") + ")", true);
          }
          break;
        }
      }
    } finally {
      state.flushingSync = false;
    }
  }

  function applyRemoteChanges(changes, pendingGuids) {
    const articlesByGuid = new Map(state.articles.map(article => [article.guid, article]));
    for (const change of changes) {
      const article = articlesByGuid.get(change.article_guid);
      if (!article || pendingGuids.has(change.article_guid)) continue;
      if (Number(change.is_read) === 1) state.readIds.add(article.id);
      else state.readIds.delete(article.id);
    }
  }

  async function fetchRemoteChanges(userId, pendingGuids) {
    let cursor = Number.isInteger(state.syncCursor) ? state.syncCursor : 0;
    while (state.user && Number(state.user.id) === userId) {
      const previousCursor = cursor;
      const data = await apiRequest("/v1/reader/changes", { query: { after: cursor } });
      if (!state.user || Number(state.user.id) !== userId) return false;
      const changes = Array.isArray(data.changes) ? data.changes : [];
      applyRemoteChanges(changes, pendingGuids);
      const nextCursor = Number(data.cursor);
      if (Number.isInteger(nextCursor) && nextCursor < cursor) {
        // Recover cursors previously advanced by a global (non-user-scoped) ID.
        const snapshot = await apiRequest("/v1/reader/states");
        if (!state.user || Number(state.user.id) !== userId) return false;
        const remote = new Map((snapshot.states || []).map(item => [item.article_guid, item]));
        for (const article of state.articles) {
          if (pendingGuids.has(article.guid)) continue;
          const saved = remote.get(article.guid);
          if (saved && Number(saved.is_read) === 1) state.readIds.add(article.id);
          else state.readIds.delete(article.id);
        }
        const snapshotCursor = Number(snapshot.cursor);
        if (Number.isInteger(snapshotCursor) && snapshotCursor >= 0) {
          state.syncCursor = snapshotCursor;
          saveSyncCursor();
        }
        return true;
      }
      if (Number.isInteger(nextCursor) && nextCursor >= cursor) {
        state.syncCursor = nextCursor;
        cursor = nextCursor;
        saveSyncCursor();
      }
      if (changes.length < 1000 || cursor <= previousCursor) break;
    }
    return true;
  }

  async function syncReaderState() {
    if (!state.user || state.syncing) return false;
    const userId = Number(state.user.id);
    state.syncing = true;
    try {
      let pendingGuids = new Set(state.pendingSync
        .filter(item => item.user_id === userId).map(item => item.guid));

      if (state.syncCursor === null) {
        const snapshot = await apiRequest("/v1/reader/states");
        if (!state.user || Number(state.user.id) !== userId) return false;
        const remote = new Map((snapshot.states || []).map(item => [item.article_guid, item]));
        for (const article of state.articles) {
          if (pendingGuids.has(article.guid)) continue;
          const saved = remote.get(article.guid);
          if (saved) {
            if (Number(saved.is_read) === 1) state.readIds.add(article.id);
            else state.readIds.delete(article.id);
          } else {
            state.readIds.delete(article.id);
          }
        }
        state.syncCursor = Number.isInteger(Number(snapshot.cursor)) ? Number(snapshot.cursor) : 0;
        saveSyncCursor();
      } else {
        await fetchRemoteChanges(userId, pendingGuids);
      }

      if (!state.user || Number(state.user.id) !== userId) return false;
      pendingGuids = new Set(state.pendingSync
        .filter(item => item.user_id === userId).map(item => item.guid));
      saveReadIds();
      savePendingSync();
      await flushPendingSync();
      if (!state.user || Number(state.user.id) !== userId) return false;
      if (state.pendingSync.some(item => item.user_id === userId)) return false;

      pendingGuids = new Set();
      await fetchRemoteChanges(userId, pendingGuids);
      if (!state.user || Number(state.user.id) !== userId) return false;
      saveReadIds();
      render();
      return true;
    } catch (error) {
      if (error.status === 401) {
        void window.AiheseurainAccount.refresh();
      } else {
        setStatus("Lukutilan synkronointi epäonnistui (" + (error.status ? "HTTP " + error.status : error.message || "verkkovirhe") + ")", true);
      }
      return false;
    } finally {
      state.syncing = false;
    }
  }

  function loadReadIds(storageKey = READ_STORAGE_KEY) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      state.readIds = new Set(Array.isArray(saved) ? saved.filter(id => typeof id === "string") : []);
    } catch {
      state.readIds = new Set();
    }
  }

  function loadAccountReadIds(user) {
    const accountKey = READ_STORAGE_KEY + ":user:" + user.id;
    // Guest state is local to this browser and is never imported into an account.
    // The account's server state is reconciled by syncReaderState().
    loadReadIds(accountKey);
    try {
      const cursor = localStorage.getItem(SYNC_CURSOR_STORAGE_KEY + ":" + user.id);
      state.syncCursor = cursor !== null && cursor !== "" && Number.isSafeInteger(Number(cursor)) && Number(cursor) >= 0
        ? Number(cursor)
        : null;
    } catch {
      state.syncCursor = null;
    }
  }

  function saveSyncCursor() {
    if (!state.user || !Number.isInteger(state.syncCursor)) return;
    try {
      localStorage.setItem(SYNC_CURSOR_STORAGE_KEY + ":" + state.user.id, String(state.syncCursor));
    } catch {
      setStatus("Synkronointikursorin tallennus ei onnistunut", true);
    }
  }

  function saveReadIds() {
    try {
      const storageKey = state.user ? READ_STORAGE_KEY + ":user:" + state.user.id : READ_STORAGE_KEY;
      localStorage.setItem(storageKey, JSON.stringify(Array.from(state.readIds)));
    } catch {
      setStatus("Lukutilan tallennus ei onnistunut", true);
    }
  }

  function setRead(articleId, read) {
    if (state.bookmarkFilter || state.readFilter === "unread") state.retainedIds.add(articleId);
    if (read) state.readIds.add(articleId);
    else state.readIds.delete(articleId);
    saveReadIds();
    queueReadState(articleId, read);
  }

  function setStatus(message, isError = false) {
    el.status.textContent = message;
    el.status.classList.toggle("error", isError);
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

    return Array.from(doc.getElementsByTagName("item")).map((item, index) => {
      const title = firstChildText(item, "title") || "Nimetön julkaisu";
      const description = firstChildText(item, "description");
      const encodedNode = Array.from(item.children).find(node =>
        node.localName === "encoded" &&
        node.namespaceURI === "http://purl.org/rss/1.0/modules/content/"
      ) || Array.from(item.children).find(node => node.nodeName.toLowerCase() === "content:encoded");
      const encoded = encodedNode ? encodedNode.textContent.trim() : "";
      const content = encoded || description || "<p>Tälle julkaisulle ei ole sisältöä.</p>";
      const dateText = firstChildText(item, "pubDate") || firstChildText(item, "date");
      const parsedDate = dateText ? new Date(dateText) : null;
      const link = firstChildText(item, "link");
      const guid = firstChildText(item, "guid") || link || title + "-" + index;

      return {
        id: guid,
        guid,
        topicId: feed.topic_id,
        taskTypeId: feed.task_type_id || "rss",
        monitorId: Array.from(item.children).find(node => node.localName === "category" && node.getAttribute("domain") === "monitor")?.textContent.trim() || "",
        topicLabel: topicLabel(feed.topic_id),
        title,
        date: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null,
        preview: plainText(description || content),
        searchableContent: plainText(content),
        content,
        link
      };
    });
  }

  function plainText(html) {
    const doc = new DOMParser().parseFromString(String(html), "text/html");
    return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
  }

  function humanize(value) {
    const text = String(value || "")
      .replace(/[-_]+/g, " ")
      .trim()
      .toLocaleLowerCase("fi");

    return text
      ? text.charAt(0).toLocaleUpperCase("fi") + text.slice(1)
      : "";
  }

  function taskTypeLabel(type) {
    const labels = {
      "news-report": "Uutisraportit",
      "event-monitor": "Tapahtumaseuranta",
      "screening-monitor": "Näytösseuranta",
      "tv-monitor": "TV-seuranta",
      "review": "Arviot",
      "guide": "Oppaat",
      "practical-guide": "Käytännön oppaat",
      "rss": "RSS-julkaisut"
    };
    return labels[type] || humanize(type);
  }

  function topicLabel(topicId) {
    return state.topicLabels[topicId] || humanize(topicId);
  }

  function safeContent(html) {
    const parsed = new DOMParser().parseFromString(String(html), "text/html");
    const allowed = new Set([
      "A", "B", "BLOCKQUOTE", "BR", "CAPTION", "CODE", "COL", "COLGROUP", "DD",
      "DEL", "DIV", "DL", "DT", "EM", "FIGCAPTION", "FIGURE", "H1", "H2", "H3",
      "H4", "HR", "I", "IMG", "LI", "OL", "P", "PRE", "S", "SMALL", "SPAN",
      "STRONG", "SUB", "SUP", "TABLE", "TBODY", "TD", "TFOOT", "TH", "THEAD",
      "TR", "U", "UL"
    ]);

    const urlAllowed = value => {
      try {
        return ["http:", "https:"].includes(new URL(value, window.location.href).protocol);
      } catch {
        return false;
      }
    };

    function clean(node) {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === Node.ELEMENT_NODE) {
          if (!allowed.has(child.tagName)) {
            if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "FORM", "INPUT", "BUTTON"].includes(child.tagName)) {
              child.remove();
            } else {
              clean(child);
              child.replaceWith(...Array.from(child.childNodes));
            }
            continue;
          }

          for (const attr of Array.from(child.attributes)) {
            const name = attr.name.toLowerCase();
            if (child.tagName === "A" && name === "href" && urlAllowed(attr.value)) continue;
            if (child.tagName === "IMG" && name === "src" && urlAllowed(attr.value)) continue;
            if (child.tagName === "IMG" && ["alt", "width", "height", "title"].includes(name)) continue;
            if ((child.tagName === "TD" || child.tagName === "TH") &&
                ["colspan", "rowspan", "scope"].includes(name) &&
                (name === "scope" || /^\d{1,2}$/.test(attr.value))) continue;
            child.removeAttribute(attr.name);
          }

          if (child.tagName === "IMG" && !child.hasAttribute("alt")) {
            child.setAttribute("alt", "");
          }
          if (child.tagName === "A") {
            child.setAttribute("rel", "noopener noreferrer");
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
    state.retainedIds.clear();
    el.refresh.disabled = true;
    el.list.setAttribute("aria-busy", "true");
    el.list.replaceChildren();
    const loading = document.createElement("p");
    loading.className = "loading-card";
    loading.textContent = "Ladataan syötteitä…";
    el.list.append(loading);
    el.errors.hidden = true;
    el.errors.textContent = "";
    state.errors = [];
    setStatus("Päivitetään…");

    try {
      try {
        const labels = JSON.parse(await fetchText(new URL("topics.json", window.location.href)));
        if (labels && typeof labels === "object" && !Array.isArray(labels)) {
          state.topicLabels = Object.fromEntries(
            Object.entries(labels).filter(([key, value]) =>
              typeof key === "string" && typeof value === "string" && value.trim()
            ).map(([key, value]) => [key, value.trim()])
          );
        }
      } catch {
        state.topicLabels = {};
      }

      const index = JSON.parse(await fetchText(INDEX_URL));
      if (!index || !Array.isArray(index.feeds)) {
        throw new Error("feeds/index.json ei sisällä feeds-listaa.");
      }

      state.generatedAt = index.generated_at || null;
      state.feeds = index.feeds.filter(feed =>
        feed && typeof feed.path === "string" &&
        typeof feed.topic_id === "string" && !feed.monitor_id && feed.path.endsWith(".xml")
      );

      state.monitorFeeds = index.feeds.filter(feed => feed && typeof feed.monitor_id === "string" && typeof feed.topic_id === "string" && typeof feed.path === "string");

      const results = await Promise.all(state.feeds.map(async feed => {
        try {
          const url = new URL(feed.path, INDEX_URL);
          if (url.origin !== INDEX_URL.origin || !url.pathname.startsWith(new URL("../feeds/", INDEX_URL).pathname)) {
            throw new Error("Syötteen polku ei kuulu julkaisualueeseen.");
          }
          const extension = url.pathname.split(".").pop().toLowerCase();
          const parser = parserRegistry[extension];
          if (!parser) throw new Error("Tiedostomuotoa ei tueta: " + extension);
          return parser(await fetchText(url), feed);
        } catch (error) {
          state.errors.push(topicLabel(feed.topic_id) + ": " + error.message);
          return [];
        }
      }));

      // Derived monitor feeds must not duplicate articles or notification counts.
      const byGuid = new Map();
      for (const article of results.flat()) {
        if (!byGuid.has(article.guid)) byGuid.set(article.guid, article);
      }
      state.articles = Array.from(byGuid.values());
      // Preserve existing local read and bookmark state.
      for (const article of state.articles) {
        const oldId = article.topicId + "/" + article.taskTypeId + "/" + article.guid;
        if (state.readIds.delete(oldId)) state.readIds.add(article.guid);
        if (state.bookmarkIds.delete(oldId)) state.bookmarkIds.add(article.guid);
      }
      saveReadIds();
      saveBookmarks();
      state.articles.sort((a, b) => (b.date?.getTime() || 0) - (a.date?.getTime() || 0));

      let accountSyncSucceeded = true;
      if (state.user) {
        const readerSyncSucceeded = await syncReaderState();
        const bookmarkSyncSucceeded = await syncBookmarks();
        accountSyncSucceeded = readerSyncSucceeded && bookmarkSyncSucceeded;
      }
      applyLocationToState();

      render();
      if (state.expandedId) {
        const expandedCard = el.list.querySelector(".article-card.expanded");
        if (expandedCard) expandedCard.scrollIntoView({ block: "start" });
      }
      if (state.errors.length) {
        setStatus("Osittainen lataus", true);
      } else if (state.user && !accountSyncSucceeded) {
        // Do not replace a more specific synchronization error with feed success.
        if (!el.status.classList.contains("error")) {
          setStatus("Synkronointi ei ole vielä valmis", true);
        }
      } else {
        setStatus("Julkaisut ajan tasalla");
      }
      el.updated.textContent = state.generatedAt
        ? "Syötehakemisto luotu " + formatDate(new Date(state.generatedAt), true)
        : "Syötehakemiston päivitysaika ei tiedossa";

      if (!state.feeds.length) setStatus("Ei julkaisuja");
      if (state.errors.length) {
        el.errors.hidden = false;
        const box = document.createElement("p");
        box.className = "error-card";
        box.textContent = "Kaikkia syötteitä ei voitu ladata: " + state.errors.join(" · ");
        el.errors.append(box);
      }
    } catch (error) {
      state.articles = [];
      state.feeds = [];
      render();
      setStatus("Lataus epäonnistui", true);
      el.errors.hidden = false;
      const box = document.createElement("p");
      box.className = "error-card";
      box.textContent = "Julkaisuja ei voitu ladata. Tarkista, että lukijaan ja /feeds/index.json-tiedostoon pääsee selaimella. " + error.message;
      el.errors.append(box);
    } finally {
      el.refresh.disabled = false;
      el.list.setAttribute("aria-busy", "false");
    }
  }

  function applyLocationToState() {
    state.retainedIds.clear();
    const params = new URLSearchParams(window.location.search);
    const requestedTopic = params.get("topic");
    const requestedType = params.get("type");
    const requestedGuid = params.get("guid");
    state.activeMonitor = params.get("monitor") || "";
    const availableTopics = new Set(state.feeds.map(feed => feed.topic_id));

    // GUID identifies a publication; it must not infer the page's filters.
    // Only explicit URL context selects a topic page.
    state.activeTopic = requestedTopic && availableTopics.has(requestedTopic)
      ? requestedTopic
      : "all";
    state.activeType = state.activeTopic !== "all" && requestedType && state.feeds.some(feed => feed.topic_id === state.activeTopic && (feed.task_type_id || "rss") === requestedType) ? requestedType : "all";
    if (state.activeMonitor && !state.monitorFeeds.some(feed =>
      feed.monitor_id === state.activeMonitor && feed.topic_id === state.activeTopic &&
      (feed.task_type_id || "rss") === state.activeType
    )) state.activeMonitor = "";
    state.search = params.get("q") || "";
    const requestedSort = params.get("sort");
    state.sort = requestedSort === "oldest" ? "oldest" : "newest";
    state.readFilter = params.get("read") === "unread" ? "unread" : "all";
    state.bookmarkFilter = params.get("bookmarks") === "1";
    el.search.value = state.search;
    el.sort.value = state.sort;
    syncReadFilterControls();

    const requestedArticle = requestedGuid
      ? state.articles.find(article =>
          article.guid === requestedGuid &&
          (!requestedTopic || article.topicId === requestedTopic) &&
          (!requestedType || article.taskTypeId === requestedType)
        )
      : null;

    state.expandedId = requestedArticle ? requestedArticle.id : null;
    // Opening a direct report link counts as reading it, just like opening a card.
    if (requestedArticle && !state.readIds.has(requestedArticle.id)) {
      setRead(requestedArticle.id, true);
    }
  }

  function updateFilterUrl(method = "replaceState") {
    const url = new URL(window.location.href);
    url.searchParams.delete("topic");
    url.searchParams.delete("type");
    url.searchParams.delete("monitor");
    url.searchParams.delete("q");
    url.searchParams.delete("guid");
    url.searchParams.delete("read");
    url.searchParams.delete("bookmarks");
    url.searchParams.set("sort", state.sort);
    if (state.readFilter === "unread") {
      url.searchParams.set("read", "unread");
    }
    if (state.bookmarkFilter) url.searchParams.set("bookmarks", "1");

    if (state.activeTopic !== "all") {
      url.searchParams.set("topic", state.activeTopic);
      if (state.activeType !== "all") url.searchParams.set("type", state.activeType);
    }
    if (state.activeMonitor) url.searchParams.set("monitor", state.activeMonitor);
    if (state.search.trim()) {
      url.searchParams.set("q", state.search.trim());
    }

    window.history[method]({}, "", url);
  }

  function updateReportUrl(article, method = "pushState") {
    const url = new URL(window.location.href);

    // Opening/closing a report changes only its GUID. Topic, type and
    // search parameters are page context and must remain untouched.
    if (article) {
      url.searchParams.set("guid", article.guid);
    } else {
      url.searchParams.delete("guid");
    }

    window.history[method]({}, "", url);
  }

  function formatDate(date, includeTime = false) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "Päivämäärä tuntematon";
    return new Intl.DateTimeFormat("fi-FI", {
      weekday: "short",
      day: "numeric",
      month: "numeric",
      year: "numeric",
      timeZone: "Europe/Helsinki",
      ...(includeTime ? { hour: "2-digit", minute: "2-digit" } : {})
    }).format(date);
  }

  function dayKey(date) {
    if (!date) return "unknown";
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Helsinki",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.year + "-" + values.month + "-" + values.day;
  }

  function dayLabel(date) {
    if (!date) return "Päivämäärä tuntematon";
    const parts = new Intl.DateTimeFormat("fi-FI", {
      weekday: "short",
      day: "numeric",
      month: "numeric",
      year: "numeric",
      timeZone: "Europe/Helsinki"
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.weekday + " " + values.day + "." + values.month + "." + values.year;
  }

  function topicCounts() {
    const counts = new Map();
    for (const article of state.articles) {
      const current = counts.get(article.topicId) || { total: 0, unread: 0 };
      current.total += 1;
      if (!state.readIds.has(article.id)) current.unread += 1;
      counts.set(article.topicId, current);
    }
    return counts;
  }

  function renderTopics() {
    const counts = topicCounts();
    const totalUnread = state.articles.filter(article => !state.readIds.has(article.id)).length;
    const topics = Array.from(new Set(state.feeds.map(feed => feed.topic_id)))
      .sort((a, b) => a.localeCompare(b, "fi"));
    el.topicCount.textContent = String(topics.length);
    el.topics.replaceChildren();
    el.topics.append(makeTopicButton("all", "Kaikki julkaisut", totalUnread, state.articles.length));
    for (const topic of topics) {
      const count = counts.get(topic) || { total: 0, unread: 0 };
      el.topics.append(makeTopicButton(topic, topicLabel(topic), count.unread, count.total));
      if (state.activeTopic === topic) {
        const types = Array.from(new Set(state.feeds.filter(feed => feed.topic_id === topic).map(feed => feed.task_type_id || "rss"))).sort((a,b) => a.localeCompare(b,"fi"));
        const sublist = document.createElement("div");
        sublist.className = "topic-type-list";
        sublist.setAttribute("aria-label", "Tehtävätyypit: " + topicLabel(topic));
        for (const type of types) {
          const articles = state.articles.filter(article => article.topicId === topic && article.taskTypeId === type);
          const monitors = state.monitorFeeds
            .filter(feed => feed.topic_id === topic && (feed.task_type_id || "rss") === type)
            .slice()
            .sort((a, b) => a.monitor_id.localeCompare(b.monitor_id, "fi"));
          sublist.append(makeTopicButton(
            topic,
            taskTypeLabel(type),
            articles.filter(article => !state.readIds.has(article.id)).length,
            articles.length,
            type
          ));
          if (state.activeType === type && monitors.length > 1) {
            const monitorList = document.createElement("div");
            monitorList.className = "topic-type-list";
            monitorList.setAttribute("aria-label", "Monitorit: " + taskTypeLabel(type));
            for (const feed of monitors) {
              const items = articles.filter(article => article.monitorId === feed.monitor_id);
              monitorList.append(makeTopicButton(topic, feed.display_name || feed.monitor_name || feed.monitor_id, items.filter(article => !state.readIds.has(article.id)).length, items.length, type, feed.monitor_id));
            }
            sublist.append(monitorList);
          }
        }
        el.topics.append(sublist);
      }
    }
  }

  function makeTopicButton(id, label, unreadCount, totalCount, type = "all", monitor = "") {
    const button = document.createElement("a");
    const url = new URL(window.location.href);
    for (const key of ["topic", "type", "q", "guid", "read", "bookmarks", "sort"]) url.searchParams.delete(key);
    if (id !== "all") {
      url.searchParams.set("topic", id);
      if (type !== "all") url.searchParams.set("type", type);
    }
    if (monitor) url.searchParams.set("monitor", monitor);
    if (unreadCount > 0) url.searchParams.set("read", "unread");
    url.searchParams.set("sort", unreadCount > 0 ? "oldest" : "newest");
    button.href = url.href;
    const selected = state.activeTopic === id && state.activeType === type && state.activeMonitor === monitor;
    button.className = "topic-button" + (selected ? " active" : "") + (type !== "all" ? " topic-type-button" : "");
    if (type !== "all") button.dataset.type = type;
    button.dataset.topic = id;
    if (monitor) button.dataset.monitor = monitor;
    if (selected) button.setAttribute("aria-current", "page");
    const topicLabelNode = document.createElement("span");
    topicLabelNode.className = "topic-label";
    topicLabelNode.textContent = label;
    button.append(topicLabelNode);
    if (unreadCount > 0) {
      const unread = document.createElement("span");
      unread.className = "topic-unread";
      const unreadNumber = document.createElement("span");
      unreadNumber.setAttribute("aria-hidden", "true");
      unreadNumber.textContent = String(unreadCount);
      unread.append(unreadNumber);
      const unreadDescription = document.createElement("span");
      unreadDescription.className = "visually-hidden";
      unreadDescription.textContent = " lukematonta";
      unread.append(unreadDescription);
      button.append(unread);
    }
    const total = document.createElement("span");
    total.className = "topic-total";
    const totalNumber = document.createElement("span");
    totalNumber.setAttribute("aria-hidden", "true");
    totalNumber.textContent = String(totalCount);
    total.append(totalNumber);
    const totalDescription = document.createElement("span");
    totalDescription.className = "visually-hidden";
    totalDescription.textContent = " julkaisua yhteensä";
    total.append(totalDescription);
    button.append(total);
    button.addEventListener("click", event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      state.retainedIds.clear();
      state.activeTopic = id;
      state.activeType = type;
      state.activeMonitor = monitor;
      state.readFilter = unreadCount > 0 ? "unread" : "all";
      state.sort = unreadCount > 0 ? "oldest" : "newest";
      el.sort.value = state.sort;
      syncReadFilterControls();
      state.expandedId = null;
      updateFilterUrl("pushState");
      render();
      window.scrollTo({ top: 0, behavior: "auto" });
      if (window.matchMedia("(max-width: 760px)").matches) {
        el.topicDisclosure.open = false;
        el.topicDisclosure.querySelector("summary").focus({ preventScroll: true });
      } else {
        const selected = Array.from(el.topics.querySelectorAll(".topic-button")).find(item => item.dataset.topic === id && (item.dataset.type || "all") === type && (item.dataset.monitor || "") === monitor);
        if (selected) selected.focus({ preventScroll: true });
      }
    });
    return button;
  }

  function getVisibleArticles(options = {}) {
    const query = state.search.toLocaleLowerCase("fi").trim();
    const articles = state.articles.filter(article => {
      const topicMatches = (state.activeTopic === "all" || article.topicId === state.activeTopic) && (state.activeType === "all" || article.taskTypeId === state.activeType);
      const searchable = (article.title + " " + article.preview + " " +
        article.topicLabel + " " + article.searchableContent).toLocaleLowerCase("fi");
      // Keep the currently opened item visible after opening marks it read.
      const readMatches = options.ignoreReadFilter || state.readFilter === "all" ||
        !state.readIds.has(article.id) || state.expandedId === article.id;
      const bookmarkMatches = options.ignoreBookmarkFilter || !state.bookmarkFilter || state.bookmarkIds.has(article.id);
      const retained = !options.ignoreReadFilter && !options.ignoreBookmarkFilter && state.retainedIds.has(article.id);
      return topicMatches && (!state.activeMonitor || article.monitorId === state.activeMonitor) && ((readMatches && bookmarkMatches) || retained) && (!query || searchable.includes(query));
    });
    articles.sort((a, b) => {
      const diff = (a.date?.getTime() || 0) - (b.date?.getTime() || 0);
      return state.sort === "newest" ? -diff : diff;
    });
    return articles;
  }

  function renderMonitorOptions() {
    const monitorIds = Array.from(new Set(state.monitorFeeds.filter(feed =>
      (state.activeTopic === "all" || feed.topic_id === state.activeTopic) &&
      (state.activeType === "all" || (feed.task_type_id || "rss") === state.activeType)
    ).map(feed => feed.monitor_id))).sort((a, b) => a.localeCompare(b, "fi"));

    el.monitor.replaceChildren();
    const allOption = document.createElement("option");
    allOption.value = "";
    allOption.textContent = "Kaikki seurannat";
    el.monitor.append(allOption);

    for (const monitorId of monitorIds) {
      const option = document.createElement("option");
      option.value = monitorId;
      option.textContent = monitorId;
      el.monitor.append(option);
    }

    if (state.activeMonitor && !monitorIds.includes(state.activeMonitor)) {
      const missingOption = document.createElement("option");
      missingOption.value = state.activeMonitor;
      missingOption.textContent = "Ei nykyisessä syötteessä: " + state.activeMonitor;
      el.monitor.append(missingOption);
    }
    el.monitor.value = state.activeMonitor;
    el.monitor.parentElement.hidden = true;
  }

  function syncReadFilterControls() {
    const unreadActive = state.readFilter === "unread";
    el.showUnread.checked = unreadActive;
    el.showBookmarks.checked = state.bookmarkFilter;
  }

  function render() {
    renderMonitorOptions();
    renderTopics();
    syncReadFilterControls();
    const articles = getVisibleArticles();

    const selectedTopic = state.activeTopic === "all" ? null : topicLabel(state.activeTopic);
    el.title.textContent = selectedTopic || "Kaikki julkaisut";
    el.description.textContent = selectedTopic
      ? (state.activeType === "all" ? "Aiheen uusimmat julkaisut ja raportit." : "Tehtävätyyppi: " + taskTypeLabel(state.activeType))
      : "Aiheseuraimen seuranta-aiheiden uusimmat raportit yhdessä paikassa.";
    if (state.activeMonitor) el.description.textContent += " · Seuranta: " + state.activeMonitor;
    const readCount = articles.filter(article => state.readIds.has(article.id)).length;
    el.summary.textContent = articles.length + " julkaisua · " + readCount + " luettu · " + (articles.length - readCount) + " lukematonta";
    el.markAllRead.disabled = !articles.some(article => !state.readIds.has(article.id));
    // Each count ignores its own checkbox, but respects all other active page filters.
    const unreadCount = getVisibleArticles({ ignoreReadFilter: true })
      .filter(article => !state.readIds.has(article.id)).length;
    const bookmarkCount = getVisibleArticles({ ignoreBookmarkFilter: true })
      .filter(article => state.bookmarkIds.has(article.id)).length;
    el.unreadFilterCount.textContent = "(" + unreadCount + ")";
    el.bookmarkFilterCount.textContent = "(" + bookmarkCount + ")";
    el.list.replaceChildren();
    el.dateList.replaceChildren();

    if (!articles.length) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = !state.articles.length
        ? "Julkaisuja ei vielä ole saatavilla."
        : state.readFilter === "unread" &&
          !state.articles.some(article =>
            (state.activeTopic === "all" || article.topicId === state.activeTopic) &&
            (state.activeType === "all" || article.taskTypeId === state.activeType) &&
            (!state.search.trim() || (article.title + " " + article.preview + " " +
              article.topicLabel + " " + article.searchableContent)
              .toLocaleLowerCase("fi").includes(state.search.toLocaleLowerCase("fi").trim()))
          )
          ? "Kaikki hakuehtoja vastaavat julkaisut on jo luettu."
          : "Hakuehdoilla ei löytynyt julkaisuja.";
      el.list.append(empty);
      const noDates = document.createElement("p");
      noDates.className = "date-list-empty";
      noDates.textContent = "Ei päivämääriä";
      el.dateList.append(noDates);
      return;
    }

    let previousDay = null;
    const days = new Set();
    articles.forEach((article, index) => {
      const key = dayKey(article.date);
      if (key !== previousDay) {
        const separator = document.createElement("div");
        separator.className = "day-separator";
        separator.id = "day-" + key;
        separator.tabIndex = -1;
        const dateLabel = dayLabel(article.date);
        if (article.date) {
          const time = document.createElement("time");
          time.dateTime = key;
          time.textContent = dateLabel;
          separator.append(time);
        } else {
          separator.textContent = dateLabel;
        }
        el.list.append(separator);
        previousDay = key;
      }
      el.list.append(makeArticleCard(article, index));
      if (!days.has(key)) {
        days.add(key);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "date-nav-button";
        button.dataset.day = key;
        button.textContent = dayLabel(article.date);
        button.setAttribute("aria-label", dayLabel(article.date) + " – Siirry päivään");
        button.addEventListener("click", () => {
          const target = document.getElementById("day-" + key);
          if (!target) return;
          if (window.matchMedia("(max-width: 760px)").matches) {
            // Close the date index before scrolling so its layout change
            // cannot move the destination away from the requested position.
            el.dateDisclosure.open = false;
            el.dateDisclosure.querySelector("summary").focus({ preventScroll: true });
            requestAnimationFrame(() => {
              target.focus({ preventScroll: true });
              target.scrollIntoView({ block: "start", behavior: "smooth" });
            });
          } else {
            target.focus({ preventScroll: true });
            target.scrollIntoView({ block: "start", behavior: "smooth" });
          }
        });
        el.dateList.append(button);
      }
    });
    updateActiveDate();
  }

  function updateActiveDate() {
    const separators = Array.from(el.list.querySelectorAll(".day-separator"));
    if (!separators.length) return;
    const readingLine = 170;
    let active = separators[0];
    for (const separator of separators) {
      if (separator.getBoundingClientRect().top <= readingLine) active = separator;
      else break;
    }
    const activeKey = active.id.slice(4);
    for (const button of el.dateList.querySelectorAll(".date-nav-button")) {
      const isActive = button.dataset.day === activeKey;
      button.classList.toggle("active", isActive);
      if (isActive) button.setAttribute("aria-current", "date");
      else button.removeAttribute("aria-current");
    }
  }

  let activeDateUpdatePending = false;
  function scheduleActiveDateUpdate() {
    if (activeDateUpdatePending) return;
    activeDateUpdatePending = true;
    window.requestAnimationFrame(() => {
      activeDateUpdatePending = false;
      updateActiveDate();
    });
  }
  window.addEventListener("scroll", scheduleActiveDateUpdate, { passive: true });
  window.addEventListener("resize", scheduleActiveDateUpdate);

  function makeArticleCard(article, index) {
    const card = document.createElement("article");
    card.dataset.articleId = article.id;
    const expanded = state.expandedId === article.id;
    const headingId = "article-heading-" + index;
    const panelId = "article-panel-" + index;
    const isRead = state.readIds.has(article.id);
    card.className = "article-card" + (expanded ? " expanded" : "") + (isRead ? " is-read" : " is-unread");

    const heading = document.createElement("div");
    heading.className = "article-heading";
    heading.id = headingId;

    const summary = document.createElement("div");
    summary.className = "article-summary";

    const meta = document.createElement("span");
    meta.className = "article-meta";
    const topic = document.createElement("span");
    topic.className = "article-topic";
    topic.textContent = article.topicLabel;
    const date = document.createElement("time");
    date.className = "article-date";
    if (article.date) date.dateTime = article.date.toISOString();
    date.textContent = article.date ? formatDate(article.date, true) : "Päivämäärä tuntematon";
    const metaToggle = document.createElement("button");
    metaToggle.type = "button";
    metaToggle.className = "article-meta-toggle";
    metaToggle.setAttribute("aria-expanded", String(expanded));
    metaToggle.setAttribute("aria-controls", panelId);
    metaToggle.append(topic, date);

    const title = document.createElement("h2");
    title.className = "article-title";
    const titleText = document.createElement("span");
    titleText.textContent = article.title;
    title.append(titleText);

    const readStatus = document.createElement("span");
    readStatus.className = "article-read-status" + (state.readIds.has(article.id) ? " is-read" : " is-unread");
    readStatus.textContent = isRead ? "Luettu" : "Lukematon";
    metaToggle.append(readStatus);
    meta.append(metaToggle);

    const preview = document.createElement("span");
    preview.className = "article-preview";
    preview.textContent = article.preview;

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "article-toggle article-title-button";
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.setAttribute("aria-controls", panelId);
    toggle.setAttribute("aria-label", (expanded ? "Sulje julkaisu: " : "Lue julkaisu: ") + article.title);
    const toggleText = document.createElement("span");
    toggleText.textContent = expanded ? "Sulje julkaisu" : "Lue julkaisu";
    const chevron = document.createElement("span");
    chevron.className = "chevron";
    chevron.setAttribute("aria-hidden", "true");
    chevron.textContent = "⌄";
    toggle.append(toggleText, chevron);

    summary.append(title, preview, toggle);
    const toggleArticle = () => {
      state.expandedId = expanded ? null : article.id;
      if (!expanded) setRead(article.id, true);
      updateReportUrl(expanded ? null : article, expanded ? "replaceState" : "pushState");
      render();
      const updatedCard = Array.from(el.list.querySelectorAll(".article-card"))
        .find(item => item.dataset.articleId === article.id);
      const updatedButton = updatedCard?.querySelector(".article-title-button");
      if (updatedButton) {
        updatedButton.focus({ preventScroll: true });
        if (!expanded) {
          // Opening this card may collapse the previously open card and shift
          // the new card. Check its position only after the new layout exists.
          const top = updatedCard.getBoundingClientRect().top;
          if (top < 0 || top >= window.innerHeight) {
            updatedCard.scrollIntoView({ block: "start", behavior: "smooth" });
          }
        }
      }
    };
    summary.addEventListener("click", toggleArticle);
    metaToggle.addEventListener("click", toggleArticle);
    meta.addEventListener("click", event => {
      if (event.target === meta) toggleArticle();
    });
    heading.append(meta, summary);
    card.append(heading);

    const readButton = document.createElement("button");
    readButton.type = "button";
    readButton.className = "mark-unread-button";
    readButton.textContent = isRead ? "Merkitse lukemattomaksi" : "Merkitse luetuksi";
    readButton.setAttribute("aria-label", readButton.textContent + ": " + article.title);
    readButton.addEventListener("click", () => {
      setRead(article.id, !isRead);
      render();
      const updatedCard = Array.from(el.list.querySelectorAll(".article-card"))
        .find(item => item.dataset.articleId === article.id);
      const focusTarget = updatedCard?.querySelector(".mark-unread-button") ||
        updatedCard?.querySelector(".article-title-button") ||
        el.showAll;
      focusTarget.focus({ preventScroll: true });
    });
    const bookmarkButton = document.createElement("button");
    bookmarkButton.type = "button";
    const isBookmarked = state.bookmarkIds.has(article.id);
    bookmarkButton.className = "bookmark-button" + (isBookmarked ? " is-bookmarked" : "");
    bookmarkButton.innerHTML = isBookmarked
      ? '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 3.75h12a1 1 0 0 1 1 1V21l-7-4-7 4V4.75a1 1 0 0 1 1-1z" /></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 3.75h12a1 1 0 0 1 1 1V21l-7-4-7 4V4.75a1 1 0 0 1 1-1z" /></svg>';
    bookmarkButton.setAttribute("aria-pressed", String(isBookmarked));
    bookmarkButton.setAttribute("aria-label", (isBookmarked ? "Poista kirjanmerkeistä" : "Tallenna myöhempää varten") + ": " + article.title);
    bookmarkButton.title = isBookmarked ? "Poista kirjanmerkeistä" : "Tallenna myöhempää varten";
    bookmarkButton.addEventListener("click", () => {
      setBookmark(article.id, !state.bookmarkIds.has(article.id));
      render();
      const updated = Array.from(el.list.querySelectorAll(".article-card")).find(item => item.dataset.articleId === article.id);
      (updated?.querySelector(".bookmark-button") || el.showBookmarks).focus({ preventScroll: true });
    });
    const actionGroup = document.createElement("div");
    actionGroup.className = "article-action-group";
    actionGroup.append(bookmarkButton, readButton);
    meta.append(actionGroup);

    const body = document.createElement("div");
    body.className = "article-body";
    body.id = panelId;
    body.hidden = !expanded;
    body.setAttribute("role", "region");
    body.setAttribute("aria-label", "Julkaisun sisältö: " + article.title);
    body.innerHTML = safeContent(article.content);
    if (article.link && /^https?:\/\//i.test(article.link)) {
      const source = document.createElement("a");
      source.className = "article-source";
      source.href = article.link;
      source.rel = "noopener noreferrer";
      source.textContent = "Avaa alkuperäinen lähde";
      body.append(source);
    }
    if (expanded) {
      const closeButton = document.createElement("button");
      closeButton.type = "button";
      closeButton.className = "article-toggle article-close";
      const closeText = document.createElement("span");
      closeText.textContent = "Sulje julkaisu";
      const closeChevron = document.createElement("span");
      closeChevron.className = "chevron";
      closeChevron.setAttribute("aria-hidden", "true");
      closeChevron.textContent = "⌄";
      closeButton.append(closeText, closeChevron);
      closeButton.addEventListener("click", () => {
        const cardTop = card.getBoundingClientRect().top;
        const cardTopVisible = cardTop >= 0 && cardTop < window.innerHeight;
        state.expandedId = null;
        updateReportUrl(null, "replaceState");
        render();
        const updatedCard = Array.from(el.list.querySelectorAll(".article-card"))
          .find(item => item.dataset.articleId === article.id);
        const updatedSummary = updatedCard?.querySelector(".article-title-button");
        if (updatedSummary) {
          updatedSummary.focus({ preventScroll: true });
          if (!cardTopVisible) {
            updatedCard.scrollIntoView({ block: "start", behavior: "smooth" });
          }
        }
      });
      body.append(closeButton);
    }
    card.append(body);
    return card;
  }

  const mobileTopicLayout = window.matchMedia("(max-width: 760px)");
  function syncTopicDisclosure() {
    // Keep the topic list permanently visible on desktop; use the native
    // disclosure control on mobile.
    el.topicDisclosure.open = !mobileTopicLayout.matches;
  }
  syncTopicDisclosure();

  function syncDateDisclosure() {
    // Keep the date index visible on desktop and collapsible on mobile.
    el.dateDisclosure.open = !mobileTopicLayout.matches;
  }
  syncDateDisclosure();

  if (mobileTopicLayout.addEventListener) {
    mobileTopicLayout.addEventListener("change", syncTopicDisclosure);
  } else {
    mobileTopicLayout.addListener(syncTopicDisclosure);
  }
  if (mobileTopicLayout.addEventListener) {
    mobileTopicLayout.addEventListener("change", syncDateDisclosure);
  } else {
    mobileTopicLayout.addListener(syncDateDisclosure);
  }

  el.search.addEventListener("input", event => {
    state.retainedIds.clear();
    state.search = event.target.value;
    state.expandedId = null;
    updateFilterUrl("replaceState");
    render();
  });
  el.monitor.addEventListener("change", () => {
    state.retainedIds.clear();
    state.activeMonitor = el.monitor.value;
    state.expandedId = null;
    updateFilterUrl("pushState");
    render();
  });
  el.sort.addEventListener("change", event => {
    state.retainedIds.clear();
    state.sort = event.target.value === "oldest" ? "oldest" : "newest";
    updateFilterUrl("pushState");
    render();
  });
  function changeReadFilter(enabled) {
    state.retainedIds.clear();
    state.readFilter = enabled ? "unread" : "all";
    state.expandedId = null;
    updateFilterUrl("pushState");
    render();
  }
  el.showUnread.addEventListener("change", () => changeReadFilter(el.showUnread.checked));
  el.showBookmarks.addEventListener("change", () => {
    state.retainedIds.clear();
    state.bookmarkFilter = el.showBookmarks.checked;
    state.expandedId = null;
    updateFilterUrl("pushState");
    render();
  });
  el.markAllRead.addEventListener("click", () => {
    for (const article of getVisibleArticles()) {
      if (state.bookmarkFilter || state.readFilter === "unread") state.retainedIds.add(article.id);
      state.readIds.add(article.id);
      queueReadState(article.id, true);
    }
    saveReadIds();
    render();
  });
  el.refresh.addEventListener("click", loadAll);

  // A tab may emit both visibilitychange and focus when it becomes active.
  // Share one foreground sync and briefly coalesce those duplicate events.
  let foregroundSyncPromise = null;
  let lastForegroundSyncAt = 0;
  function syncAccountOnForeground(force = false) {
    if (!state.user) return Promise.resolve(false);
    if (foregroundSyncPromise) return foregroundSyncPromise;
    const now = Date.now();
    if (!force && now - lastForegroundSyncAt < 1500) return Promise.resolve(false);
    lastForegroundSyncAt = now;
    foregroundSyncPromise = Promise.all([syncReaderState(), syncBookmarks()])
      .then(results => results.every(Boolean))
      .finally(() => { foregroundSyncPromise = null; });
    return foregroundSyncPromise;
  }

  window.addEventListener("focus", () => { void syncAccountOnForeground(); });
  window.addEventListener("online", () => { void syncAccountOnForeground(true); });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void syncAccountOnForeground();
  });
  window.addEventListener("popstate", () => {
    applyLocationToState();
    render();
    if (state.expandedId) {
      const expandedCard = el.list.querySelector(".article-card.expanded");
      if (expandedCard) expandedCard.scrollIntoView({ block: "start" });
    }
  });

  window.addEventListener("aiheseurain:account-change", event => {
    const nextUser = event.detail ? event.detail.user : null;
    const previousId = state.user ? Number(state.user.id) : null;
    const nextId = nextUser ? Number(nextUser.id) : null;
    state.user = nextUser;
    if (nextUser) {
      loadAccountReadIds(nextUser);
      loadAccountBookmarkIds(nextUser);
      if (previousId !== nextId) state.syncCursor = null;
    } else {
      state.syncCursor = null;
      state.bookmarkSyncCursor = null;
      loadReadIds();
      loadBookmarks();
    }
    updateAccountUi();
    render();
    if (nextUser && previousId !== nextId && state.articles.length) {
      void syncReaderState();
      void syncBookmarks();
    }
  });

  loadReadIds();
  loadPendingSync();
  loadBookmarks();
  loadPendingBookmarkSync();
  updateAccountUi();
  initializeAuth().finally(loadAll);
})();
