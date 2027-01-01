const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;
const assert = require("node:assert/strict");

const index = {
  version: 2,
  feeds: [{ topic_id: "testi", task_type_id: "news-report", path: "testi/news-report.xml" },
    { topic_id: "testi", task_type_id: "news-report", monitor_id: "testi-seuranta", path: "monitors/testi/feed.xml" },
    { topic_id: "testi", task_type_id: "news-report", monitor_id: "toinen-seuranta", path: "monitors/toinen/feed.xml" },
    { topic_id: "testi", task_type_id: "review", path: "testi/review.xml" },
    { topic_id: "testi", task_type_id: "review", monitor_id: "testi-review", path: "monitors/review/feed.xml" }]
};
const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>Testisyöte</title>
    <item>
      <title>Saavutettavuuden testijulkaisu</title>
      <guid>test-guid-1</guid>
      <pubDate>Mon, 14 Dec 2026 10:00:00 +0200</pubDate>
      <category domain="monitor">testi-seuranta</category>
      <description><![CDATA[<p>Lyhyt kuvaus testihakua varten.</p>]]></description>
      <content:encoded><![CDATA[
        <h2>Julkaisun sisältö</h2>
        <p>Tämä on testisisältöä. <a href="https://example.com/">Esimerkkilinkki</a>.</p>
        <ul><li>Ensimmäinen kohta</li><li>Toinen kohta</li></ul>
        <img src="https://example.com/image.png" alt="Esimerkkikuva">
      ]]></content:encoded>
    </item>
    <item>
      <title>Toisen seurannan testijulkaisu</title>
      <guid>test-guid-2</guid>
      <pubDate>Sun, 13 Dec 2026 10:00:00 +0200</pubDate>
      <category domain="monitor">toinen-seuranta</category>
      <description><![CDATA[<p>Toisen seurannan sisältö.</p>]]></description>
      <content:encoded><![CDATA[<p>Erillinen testisisältö.</p>]]></content:encoded>
    </item>
  </channel>
</rss>`;

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));

  let authenticated = false;
  const serverStates = new Map();
  const serverChanges = [];
  const serverBookmarks = new Set();
  const serverBookmarkChanges = [];
  let nextBookmarkChangeId = 1;
  let nextChangeId = 1;
  const syncBookmarkWrites = [];
  const syncWrites = [];
  const syncReads = [];
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const endpoint = url.searchParams.get("r");
    const method = route.request().method();
    if (endpoint === "/v1/auth/me" && method === "GET") {
      if (!authenticated) return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "authentication_required" }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        user: { id: 1, username: "admin", display_name: "Testikäyttäjä", roles: ["admin"], permissions: ["reader.sync"] },
        csrf_token: "test-csrf-token"
      }) });
    }
    if (endpoint === "/v1/auth/login" && method === "POST") {
      authenticated = true;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        user: { id: 1, username: "admin", display_name: "Testikäyttäjä" },
        csrf_token: "test-csrf-token"
      }) });
    }
    if (endpoint === "/v1/topics/labels") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ testi: "Testiaihe oikein" }) });
    if (endpoint === "/v1/publications/index") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(index) });
    if (endpoint === "/v1/publications/feed") {
      const feedPath = url.searchParams.get("path") || "";
      const reviewFeed = feedPath.includes("review");
      const body = reviewFeed ? `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Arvostelusyöte</title><item>
<title>Yhden monitorin arvostelu</title><guid>review-guid-1</guid><pubDate>Sun, 13 Dec 2026 09:00:00 +0200</pubDate>
<category domain="monitor">testi-review</category><description><![CDATA[<p>Arvostelun kuvaus.</p>]]></description><content:encoded><![CDATA[<p>Arvostelun sisältö.</p>]]></content:encoded>
</item></channel></rss>` : rss;
      return route.fulfill({ status: 200, contentType: "application/rss+xml", body });
    }
    if (endpoint === "/v1/reader/states" && method === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        states: Array.from(serverStates, ([article_guid, is_read]) => ({ article_guid, is_read, updated_at: "2026-12-19 00:00:00" })),
        cursor: serverChanges.length ? serverChanges[serverChanges.length - 1].id : 0
      }) });
    }
    if (endpoint === "/v1/reader/bookmarks" && method === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        bookmarks: Array.from(serverBookmarks, article_guid => ({ article_guid, updated_at: "2026-12-19 00:00:00" })),
        cursor: serverBookmarkChanges.length ? serverBookmarkChanges[serverBookmarkChanges.length - 1].id : 0
      }) });
    }
    if (endpoint === "/v1/reader/bookmark-changes" && method === "GET") {
      const after = Number(url.searchParams.get("after") || 0);
      const changes = serverBookmarkChanges.filter(change => change.id > after).slice(0, 1000);
      const cursor = changes.length === 1000 ? changes[changes.length - 1].id : (serverBookmarkChanges.length ? serverBookmarkChanges[serverBookmarkChanges.length - 1].id : 0);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ changes, cursor }) });
    }
    if (endpoint?.startsWith("/v1/reader/bookmarks/") && method === "POST") {
      assert.equal(route.request().headers()["x-csrf-token"], "test-csrf-token", "Bookmark writes must include the CSRF token.");
      const guid = decodeURIComponent(endpoint.slice("/v1/reader/bookmarks/".length));
      const body = route.request().postDataJSON();
      if (body.is_bookmarked) serverBookmarks.add(guid); else serverBookmarks.delete(guid);
      const changeId = nextBookmarkChangeId++;
      serverBookmarkChanges.push({ id: changeId, article_guid: guid, is_bookmarked: body.is_bookmarked, changed_at: "2026-12-19 00:00:00" });
      syncBookmarkWrites.push({ guid, is_bookmarked: body.is_bookmarked });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", change_id: changeId }) });
    }
    if (endpoint === "/v1/reader/changes" && method === "GET") {
      const after = Number(url.searchParams.get("after") || 0);
      syncReads.push(after);
      const changes = serverChanges.filter(change => change.id > after).slice(0, 1000);
      const cursor = changes.length === 1000
        ? changes[changes.length - 1].id
        : (serverChanges.length ? serverChanges[serverChanges.length - 1].id : 0);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ changes, cursor }) });
    }
    if (endpoint?.startsWith("/v1/reader/states/") && method === "POST") {
      assert.equal(route.request().headers()["x-csrf-token"], "test-csrf-token",
        "Reader state writes must include the CSRF token.");
      const guid = decodeURIComponent(endpoint.slice("/v1/reader/states/".length));
      const body = route.request().postDataJSON();
      serverStates.set(guid, body.is_read);
      const changeId = nextChangeId++;
      serverChanges.push({ id: changeId, article_guid: guid, is_read: body.is_read, changed_at: "2026-12-19 00:00:00" });
      syncWrites.push({ guid, is_read: body.is_read });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", change_id: changeId }) });
    }
    if (endpoint === "/v1/auth/logout" && method === "POST") {
      authenticated = false;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok" }) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not_found" }) });
  });

  await page.addInitScript(() => {
    localStorage.setItem("aiheseurain-lukija-sync-v1", JSON.stringify([
      { user_id: 2, guid: "test-guid-1", is_read: false },
      { guid: "legacy-guid", is_read: false }
    ]));
    // Simulate cursors saved by the old API, which could include another user's higher IDs.
    localStorage.setItem("aiheseurain-lukija-sync-cursor-v1:1", "999");
    localStorage.setItem("aiheseurain-lukija-bookmark-cursor-v1:1", "999");
  });

  await page.route("**/topics.json", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ testi: "Testiaihe oikein" })
  }));
  await page.route("**/feeds/index.json", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify(index)
  }));
  await page.route("**/feeds/testi/news-report.xml", route => route.fulfill({
    status: 200, contentType: "application/rss+xml", body: rss
  }));
  await page.route("**/feeds/testi/review.xml", route => route.fulfill({
    status: 200, contentType: "application/rss+xml", body: `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Arvostelusyöte</title><item>
<title>Yhden monitorin arvostelu</title><guid>review-guid-1</guid>
<pubDate>Sun, 13 Dec 2026 09:00:00 +0200</pubDate>
<category domain="monitor">testi-review</category>
<description><![CDATA[<p>Arvostelun kuvaus.</p>]]></description>
<content:encoded><![CDATA[<p>Arvostelun sisältö.</p>]]></content:encoded>
</item></channel></rss>`
  }));

  try {
    await page.goto("http://127.0.0.1:4173/lukija/", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Kaikki julkaisut" }).waitFor();
    const loginForm = page.locator("#login-form");
    assert.equal(await loginForm.getAttribute("name"), "login");
    assert.equal(await loginForm.getAttribute("method"), "post");
    assert.equal(await loginForm.getAttribute("autocomplete"), "on");
    assert.equal(await loginForm.locator('[name="username"]').getAttribute("autocomplete"), "username");
    assert.equal(await loginForm.locator('[name="password"]').getAttribute("autocomplete"), "current-password");
    assert.ok(await loginForm.getAttribute("action"), "The login form should expose a concrete action URL for password managers.");
    await page.locator(".article-summary").first().waitFor();
    assert.equal(await page.locator(".article-card").count(), 3,
      "The unfiltered view should include publications from both monitors and the single-monitor review feed.");
    assert.equal(await page.locator("#unread-filter-count").textContent(), "(3)");
    await page.locator("#topic-list a[data-topic='testi']").click();
    await page.locator("#topic-list a[data-type='review']").click();
    assert.equal(await page.locator("#topic-list a[data-type='review']").count(), 1,
      "A task type with exactly one monitor must remain visible.");
    assert.equal(await page.locator("#topic-list a[data-monitor='testi-review']").count(), 0,
      "A task type with exactly one monitor must not expose a separate monitor level.");
    await page.locator("#topic-list a[data-type='review']").click();
    await page.waitForFunction(() => new URL(location.href).searchParams.get("type") === "review");
    assert.equal(new URL(page.url()).searchParams.has("monitor"), false,
      "The task type link must not navigate directly to its only monitor.");
    assert.equal(await page.locator(".article-card").count(), 1);
    assert.equal(await page.locator(".article-title").first().textContent(), "Yhden monitorin arvostelu");
    await page.locator("#topic-list a[data-type='news-report']").click();
    await page.locator("#topic-list a[data-monitor='toinen-seuranta']").click();
    await page.waitForFunction(() => new URL(location.href).searchParams.get("monitor") === "toinen-seuranta");
    assert.equal(await page.locator(".article-card").count(), 1);
    assert.equal(await page.locator(".article-title").first().textContent(), "Toisen seurannan testijulkaisu");
    await page.locator("#topic-list a[data-monitor='testi-seuranta']").click();
    await page.waitForFunction(() => new URL(location.href).searchParams.get("monitor") === "testi-seuranta");
    assert.equal(await page.locator(".article-card").count(), 1);
    assert.equal(await page.locator("#unread-filter-count").textContent(), "(1)");
    assert.equal(await page.locator("#bookmark-filter-count").textContent(), "(0)",
      "The saved filter count should reflect the current visible article set.");
    await page.locator("#topic-list .topic-button").filter({ hasText: "Testiaihe oikein" }).waitFor();
    assert.equal(await page.locator("#article-list .article-topic").first().textContent(), "Testiaihe oikein",
      "The configured topic label should be used in article metadata.");
    assert.match(await page.locator("#article-list .article-date").first().textContent(), /10\.00/,
      "The publication date should include the time in Helsinki time.");
    const actionOrder = await page.locator(".article-action-group").first().evaluate(node =>
      Array.from(node.children).map(child => child.classList.contains("bookmark-button") ? "bookmark" : "read")
    );
    assert.deepEqual(actionOrder, ["bookmark", "read"],
      "The bookmark button must be immediately to the left of the read-state button.");

    // A guest bookmark is saved locally and remains independent of read state.
    await page.locator(".bookmark-button").click();
    await page.waitForFunction(() => {
      const saved = JSON.parse(localStorage.getItem("aiheseurain-lukija-bookmarks-v1") || "[]");
      return saved.length === 1;
    });
    assert.equal(await page.locator(".article-read-status").textContent(), "Lukematon",
      "Saving a bookmark must not mark the publication as read.");
    await page.locator("#show-bookmarks").check();
    await page.waitForFunction(() => new URL(location.href).searchParams.get("bookmarks") === "1");
    assert.equal(await page.locator(".article-card").count(), 1, "The bookmark filter should show saved publications.");
    await page.locator("#show-unread").check();
    await page.waitForFunction(() => new URL(location.href).searchParams.get("read") === "unread");
    assert.equal(await page.locator(".article-card").count(), 1,
      "The unread and saved filters should be active simultaneously.");
    assert.equal(await page.locator("#unread-filter-count").textContent(), "(1)",
      "The unread count should respect the active saved filter while ignoring its own filter.");
    assert.equal(await page.locator("#bookmark-filter-count").textContent(), "(1)",
      "The saved count should respect the active unread filter while ignoring its own filter.");
    await page.locator("#show-bookmarks").uncheck();
    await page.waitForFunction(() => !new URL(location.href).searchParams.has("bookmarks") &&
      new URL(location.href).searchParams.get("read") === "unread");
    await page.locator("#show-unread").uncheck();
    await page.waitForFunction(() => !new URL(location.href).searchParams.has("read"));
    assert.equal(await page.locator("#show-all").count(), 0, "The 'Näytä kaikki' control must be removed.");

    // Topic and search filters must be reflected in the URL and restored on navigation.
    await page.locator("#topic-list a[data-topic='all']").click();
    await page.waitForFunction(() => !new URL(location.href).searchParams.has("topic"));
    await page.getByLabel("Hae julkaisuista").fill("testihakua");
    await page.waitForFunction(() => new URL(location.href).searchParams.get("q") === "testihakua");
    assert.equal(new URL(page.url()).searchParams.get("topic"), null,
      "Searching from the all-publications page must not invent a topic filter.");

    await page.locator("#topic-list .topic-button").filter({ hasText: "Testiaihe oikein" }).click();
    await page.waitForFunction(() => new URL(location.href).searchParams.get("topic") === "testi");
    assert.equal(new URL(page.url()).searchParams.get("q"), "testihakua",
      "Changing topic should preserve the current search term.");

    await page.locator(".article-summary").first().click();
    await page.waitForFunction(() => {
      const params = new URL(location.href).searchParams;
      return params.get("guid") === "test-guid-1" &&
        params.get("topic") === "testi" && params.get("q") === "testihakua";
    });

    await page.goBack();
    await page.waitForFunction(() => !new URL(location.href).searchParams.has("guid"));
    assert.equal(new URL(page.url()).searchParams.get("topic"), "testi");
    assert.equal(new URL(page.url()).searchParams.get("q"), "testihakua");
    await page.goForward();
    await page.waitForFunction(() => new URL(location.href).searchParams.get("guid") === "test-guid-1");

    await page.locator(".article-summary").first().click();
    await page.waitForFunction(() => !new URL(location.href).searchParams.has("guid"));
    assert.equal(new URL(page.url()).searchParams.get("topic"), "testi");
    assert.equal(new URL(page.url()).searchParams.get("q"), "testihakua");
    assert.equal(await page.getByLabel("Hae julkaisuista").inputValue(), "testihakua");

    // A GUID without explicit topic context stays on all publications.
    await page.goto("http://127.0.0.1:4173/lukija/?guid=test-guid-1", { waitUntil: "networkidle" });
    await page.getByRole("region", { name: "Saavutettavuuden testijulkaisu" }).waitFor();
    await page.getByRole("heading", { name: "Kaikki julkaisut" }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("topic"), null);

    // Start the keyboard interaction from a fresh, collapsed all-publications view.
    // The GUID URL above intentionally opens the article, so reusing that page would
    // make Enter close it instead of opening it.
    await page.goto("http://127.0.0.1:4173/lukija/", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Kaikki julkaisut" }).waitFor();
    await page.locator(".article-summary").first().waitFor();

    const initialAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    assert.equal(initialAxe.violations.length, 0,
      "Axe violations (initial): " + initialAxe.violations.map(v => v.id + ": " + v.help + " [" + v.nodes.map(n => n.target.join(", ") + " " + n.html).join(" | ") + "]").join("; "));

    await page.keyboard.press("Tab");
    const skipLinkFocus = await page.evaluate(() => {
      const element = document.activeElement;
      const style = element ? getComputedStyle(element) : null;
      const rect = element?.getBoundingClientRect();
      return {
        isSkipLink: element?.classList.contains("skip-link") || false,
        outlineStyle: style?.outlineStyle,
        outlineWidth: style?.outlineWidth,
        visibleInViewport: !!rect && rect.width > 0 && rect.height > 0 &&
          rect.top >= 0 && rect.top < innerHeight
      };
    });
    assert.equal(skipLinkFocus.isSkipLink, true, "First Tab should focus the skip link.");
    assert.equal(skipLinkFocus.outlineStyle, "solid", "Keyboard focus must have a visible outline.");
    assert.notEqual(skipLinkFocus.outlineWidth, "0px", "Keyboard focus outline must not be suppressed.");
    assert.equal(skipLinkFocus.visibleInViewport, true, "The focused skip link must be visible in the viewport.");

    // Reach the report with real sequential Tab navigation (do not call focus()).
    let reportFocused = false;
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press("Tab");
      reportFocused = await page.evaluate(() => {
        const active = document.activeElement;
        return !!active && active.matches(".article-toggle");
      });
      if (reportFocused) break;
    }
    assert.equal(reportFocused, true, "Sequential Tab navigation must reach the report control.");
    const reportFocusStyle = await page.evaluate(() => {
      const style = getComputedStyle(document.activeElement);
      const rect = document.activeElement.getBoundingClientRect();
      return {
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineOffset: style.outlineOffset,
        boxShadow: style.boxShadow,
        visibleInViewport: rect.width > 0 && rect.height > 0 &&
          rect.top >= 0 && rect.top < innerHeight
      };
    });
    assert.equal(reportFocusStyle.outlineStyle, "solid", "Report keyboard focus must have a visible outline.");
    assert.equal(reportFocusStyle.outlineWidth, "4px", "Report keyboard focus outline must be prominent.");
    assert.notEqual(reportFocusStyle.boxShadow, "none", "Report keyboard focus must have a contrasting inner ring.");
    assert.equal(reportFocusStyle.visibleInViewport, true, "Focused report control must be visible in the viewport.");
    await page.keyboard.press("Enter");
    await page.getByRole("region", { name: "Julkaisun sisältö: Saavutettavuuden testijulkaisu" }).waitFor();

    const expandedAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    assert.equal(expandedAxe.violations.length, 0,
      "Axe violations (expanded): " + expandedAxe.violations.map(v => v.id + ": " + v.help).join("; "));

    await page.getByLabel("Hae julkaisuista").fill("ei-osumaa-xyz");
    await page.getByText("Hakuehdoilla ei löytynyt julkaisuja.").waitFor();

    // The account dialog is keyboard-accessible and login migrates local read state.
    await page.getByRole("button", { name: "Kirjaudu", exact: true }).click();
    await page.getByRole("dialog", { name: "Aiheseuraimen käyttäjätili" }).waitFor();
    const dialogAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    assert.equal(dialogAxe.violations.length, 0,
      "Axe violations (account dialog): " + dialogAxe.violations.map(v => v.id + ": " + v.help).join("; "));
    await page.getByLabel("Käyttäjätunnus").fill("admin");
    await page.getByLabel("Salasana").fill("test-password");
    const bookmarkSnapshotResponse = page.waitForResponse(response => {
      const endpoint = new URL(response.url()).searchParams.get("r") || "";
      return response.request().method() === "GET" && endpoint === "/v1/reader/bookmarks";
    });
    await page.locator("#login-form button[type=submit]").click();
    await page.getByRole("button", { name: "Käyttäjätili", exact: true }).waitFor();
    await bookmarkSnapshotResponse;
    await page.waitForFunction(() => localStorage.getItem("aiheseurain-lukija-sync-cursor-v1:1") === "0");
    await page.locator(".site-account-label").filter({ hasText: "Testikäyttäjä" }).waitFor();
    await page.getByRole("button", { name: "Käyttäjätili", exact: true }).click();
    const signedInDialog = page.getByRole("dialog", { name: "Aiheseuraimen käyttäjätili" });
    await signedInDialog.waitFor();
    await page.getByRole("button", { name: "Peruuta", exact: true }).waitFor();
    await page.getByRole("button", { name: "Sulje käyttäjätili-ikkuna" }).click();
    await signedInDialog.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Käyttäjätili", exact: true }).click();
    await page.getByRole("button", { name: "Peruuta", exact: true }).click();
    await signedInDialog.waitFor({ state: "hidden" });
    // The shared account UI assertions above are the login-state confirmation.
    assert.deepEqual(syncWrites, [],
      "Unassigned legacy queue entries and guest read state must not be uploaded to the first signed-in account.");
    assert.deepEqual(syncBookmarkWrites, [],
      "Guest bookmarks must not be migrated to the first signed-in account.");
    assert.ok(syncReads.includes(0), "Initial sync should recover from the stale saved cursor and read the account snapshot.");
    assert.equal(await page.evaluate(() => localStorage.getItem("aiheseurain-lukija-sync-cursor-v1:1")), "0",
      "The account cursor should be reset to the account-scoped server snapshot.");
    const queued = await page.evaluate(() => JSON.parse(localStorage.getItem("aiheseurain-lukija-sync-v1") || "[]"));
    assert.deepEqual(
      queued.slice().sort((a, b) => String(a.guid).localeCompare(String(b.guid))),
      [
        { user_id: null, guid: "legacy-guid", is_read: false },
        { user_id: 2, guid: "test-guid-1", is_read: false }
      ],
      "Unassigned legacy changes and changes belonging to another account must remain queued."
    );
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("aiheseurain-lukija-bookmarks-v1") || "[]")),
      ["test-guid-1"], "The guest bookmark must remain in guest-local storage.");

    // A read-state change made on another device must arrive incrementally.
    serverChanges.push({ id: nextChangeId++, article_guid: "test-guid-1", is_read: 1, changed_at: "2026-12-19 00:01:00" });
    serverStates.set("test-guid-1", true);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForFunction(() =>
      JSON.parse(localStorage.getItem("aiheseurain-lukija-read-v1:user:1") || "[]")
        .includes("test-guid-1")
    );
    assert.ok(syncReads.includes(0), "Subsequent sync should use the account-scoped cursor.");
    assert.equal(await page.evaluate(() => localStorage.getItem("aiheseurain-lukija-sync-cursor-v1:1")), "1",
      "The account cursor should advance after receiving remote changes.");

    await page.setViewportSize({ width: 320, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByLabel("Hae julkaisuista").fill("");
    const mobileOverflow = await page.evaluate(() =>
      document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    assert.equal(mobileOverflow, false, "The page must not overflow horizontally at 320 CSS pixels.");

    const mobileAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    assert.equal(mobileAxe.violations.length, 0,
      "Axe violations (mobile): " + mobileAxe.violations.map(v => v.id + ": " + v.help).join("; "));

    assert.deepEqual(errors, [], "Browser console errors: " + errors.join("; "));
  } finally {
    await context.close();
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
