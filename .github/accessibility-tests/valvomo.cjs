const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;
const assert = require("node:assert/strict");

const overview = {
  task_count: 2,
  completed_count: 1,
  report_count: 1,
  no_report_count: 0,
  topic_count: 2,
  incomplete_count: 0,
  failed_count: 1,
  generated_at: "2026-12-17T10:00:00+02:00"
};
const tasks = {
  tasks: [
    {
      task_id: "test-task-1",
      monitor_id: "uutiset-eurooppa",
      topic_id: "testiaihe",
      task_type_id: "news-report",
      status: "completed",
      result: "report",
      published_at: "2026-12-17T09:00:00+02:00",
      guid: "test-guid-1"
    },
    {
      task_id: "test-task-2",
      monitor_id: "uutiset-aasia",
      topic_id: "toinen-aihe",
      task_type_id: "event-monitor",
      status: "failed",
      result: "failed",
      failure_reason: "Testivirhe"
    }
  ]
};
const topics = {
  topics: [
    { topic_id: "testiaihe" },
    { topic_id: "toinen-aihe" }
  ]
};

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  const apiRequests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(request.url());
  });

  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const endpoint = url.searchParams.get("r");
    if (endpoint === "/v1/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      user: { id: 1, username: "admin", display_name: "Ylläpitäjä", roles: ["admin"], permissions: ["users.manage", "system.manage"] },
      csrf_token: "test-token"
    }) });
    if (endpoint === "/v1/valvomo/data") {
      const name = url.searchParams.get("name");
      const value = name === "overview" ? overview : name === "tasks" ? tasks : name === "topics" ? topics : {};
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(value) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });

  try {
    await page.goto("http://127.0.0.1:4173/valvomo/", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Valvomo" }).waitFor();
    await page.getByRole("link", { name: "Seurantakohteet" }).waitFor();
    await page.getByRole("link", { name: "Tehtävät", exact: true }).waitFor();
    assert.equal(await page.locator("#monitor-management").count(), 0, "Monitor management must not be embedded in the overview page.");
    assert.equal(await page.locator("#tasks-body").count(), 0, "The task list must not be embedded in the overview page.");
    const sectionOrder = await page.locator("main section").evaluateAll(items => items.map(item => item.querySelector("h2")?.textContent || ""));
    assert.ok(sectionOrder.indexOf("Automaatiot ja workflow’t") < sectionOrder.indexOf("Yleiskuva"),
      "Workflow status must appear above overview statistics.");
    await page.getByText("Tiedot päivitetty").waitFor();
    assert.equal(await page.locator("#metrics .metric").count(), 7,
      "The overview should render all seven metric cards.");

    await page.goto("http://127.0.0.1:4173/valvomo/tasks/", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Tehtävät", exact: true }).waitFor();
    await page.getByRole("button", { name: "testiaihe", exact: true }).waitFor();
    assert.equal(await page.locator("#metrics").count(), 0, "The task page must not render overview statistics.");
    assert.equal(await page.locator("#tasks-body tr").count(), 2,
      "Both fixture tasks should be rendered on the dedicated task page.");
    assert.equal(await page.locator("#tasks-body tr:first-child td:nth-child(2)").textContent(), "uutiset-eurooppa",
      "The task table should display its monitor identity.");

    const privateDataRequests = apiRequests.filter(requestUrl => new URL(requestUrl).searchParams.get("r") === "/v1/valvomo/data");
    assert.equal(privateDataRequests.length, 3, "Valvomo must load its three private data resources through the authenticated API.");

    const initialAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    assert.equal(initialAxe.violations.length, 0,
      "Axe violations (initial): " + initialAxe.violations.map(v => v.id + ": " + v.help).join("; "));

    await page.keyboard.press("Tab");
    const skipLink = await page.evaluate(() => {
      const element = document.activeElement;
      const rect = element?.getBoundingClientRect();
      const style = element ? getComputedStyle(element) : null;
      return {
        focused: element?.classList.contains("skip-link") || false,
        visible: !!rect && rect.width > 0 && rect.height > 0 &&
          rect.top >= 0 && rect.top < innerHeight,
        outline: style?.outlineStyle,
        outlineWidth: style?.outlineWidth
      };
    });
    assert.equal(skipLink.focused, true, "The first Tab should focus the skip link.");
    assert.equal(skipLink.visible, true, "The focused skip link should be visible.");
    assert.equal(skipLink.outline, "solid", "Keyboard focus should have a visible outline.");
    assert.notEqual(skipLink.outlineWidth, "0px", "Keyboard focus outline must not be suppressed.");

    await page.locator("#monitor-filter-disclosure summary").click();
    await page.locator('#monitor-filter button[data-monitor="uutiset-eurooppa"]').click();
    assert.equal(await page.locator("#tasks-body tr").count(), 1,
      "The monitor filter should isolate tasks belonging to one monitor.");
    assert.equal(await page.locator("#tasks-body .task-link").first().textContent(), "testiaihe",
      "The monitor filter should retain the matching monitor's task.");
    assert.equal(new URL(page.url()).searchParams.get("monitor"), "uutiset-eurooppa",
      "The selected monitor should be represented in the URL.");
    await page.locator("#monitor-filter-disclosure summary").click();
    await page.locator('#monitor-filter button[data-monitor=""]').click();

    await page.locator("#topic-filter-disclosure summary").click();
    await page.locator("#topic-filter-list button[data-topic=\"toinen-aihe\"]").click();
    assert.equal(await page.locator("#tasks-body tr").count(), 1,
      "The topic filter should reduce the task list.");
    await page.locator("#topic-filter-disclosure summary").click();
    await page.locator("#topic-filter-list button[data-topic=\"\"]").click();
    await page.locator("#tasks-body .task-link").filter({ hasText: "testiaihe" }).click();
    await page.getByRole("region", { name: "Tehtävän tiedot" }).waitFor();
    await page.getByRole("link", { name: "Avaa raportti Lukijassa" }).waitFor();

    const detailAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    assert.equal(detailAxe.violations.length, 0,
      "Axe violations (task detail): " + detailAxe.violations.map(v => v.id + ": " + v.help).join("; "));

    await page.setViewportSize({ width: 320, height: 800 });
    const mobileOverflow = await page.evaluate(() =>
      document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    if (mobileOverflow) {
      const offenders = await page.evaluate(() => [...document.querySelectorAll("body *")].map(element => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return { tag: element.tagName, id: element.id, className: typeof element.className === "string" ? element.className : "", text: (element.innerText || "").slice(0, 80), left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width), scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, overflowX: style.overflowX };
      }).filter(item => item.right > innerWidth + 1 || item.left < -1).sort((a,b) => b.right-a.right).slice(0, 25));
      console.error("Mobile horizontal overflow offenders:", JSON.stringify(offenders));
    }
    assert.equal(mobileOverflow, false, "The page must not overflow horizontally at 320 CSS pixels.");

    const mobileAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    assert.equal(mobileAxe.violations.length, 0,
      "Axe violations (mobile): " + mobileAxe.violations.map(v => v.id + ": " + v.help).join("; "));

    assert.deepEqual(errors, [], "Browser runtime errors: " + errors.join("; "));
  } finally {
    await context.close();
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
