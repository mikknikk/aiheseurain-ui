const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  let monitors = [{
    monitor_id: "uutiset-eurooppa",
    display_name: "Uutiset – Eurooppa",
    topic_id: "uutiset",
    task_type_id: "news-report",
    profiles: ["eurooppa"],
    active: true
  }, {
    monitor_id: "tokusatsu_review",
    display_name: "Tokusatsu-arvostelut",
    topic_id: "tokusatsu",
    task_type_id: "review",
    profiles: [],
    active: true
  }];
  let savedPayload = null;
  let queuePositions = { "uutiset-eurooppa": 2 };
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const endpoint = url.searchParams.get("r");
    const method = route.request().method();
    if (endpoint === "/v1/auth/me" && method === "GET") return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({
        user: { id: 1, username: "admin", display_name: "Ylläpitäjä", roles: ["admin"], permissions: ["tasks.edit"] },
        csrf_token: "test-token"
      })
    });
    if (endpoint === "/v1/monitor-options" && method === "GET") return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({
        topics: ["tokusatsu", "uutiset"],
        task_types: ["news-report", "review"],
        profiles: ["eurooppa", "intialaiset-elokuvantekijat", "lähialueet", "striimaajat-ja-aiheet"]
      })
    });
    if (endpoint === "/v1/monitors" && method === "GET") return route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify({ monitors, can_edit: true, queue_positions: queuePositions, current_task_monitor_id: "tokusatsu_review", queue_available: true })
    });
    if (endpoint === "/v1/monitors" && method === "POST") {
      savedPayload = route.request().postDataJSON();
      monitors = [...monitors, { ...savedPayload, profiles: savedPayload.profiles || [] }];
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ monitor: monitors.at(-1) }) });
    }
    if (endpoint && endpoint.startsWith("/v1/monitors/") && endpoint.endsWith("/queue-remove") && method === "POST") {
      const monitorId = endpoint.split("/")[3];
      delete queuePositions[monitorId];
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ monitor_id: monitorId, removed: 1, queue_positions: queuePositions }) });
    }
    if (endpoint && endpoint.startsWith("/v1/monitors/") && endpoint.endsWith("/queue-first") && method === "POST") {
      const monitorId = endpoint.split("/")[3];
      queuePositions = Object.fromEntries(Object.keys(queuePositions).filter(id => id !== monitorId).map(id => [id, 2]));
      queuePositions[monitorId] = 1;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ monitor_id: monitorId, queued: true, queue_position: 1 }) });
    }
    if (endpoint === "/v1/monitors/uutiset-eurooppa" && method === "POST") {
      savedPayload = route.request().postDataJSON();
      if (typeof savedPayload.active === "boolean") monitors[0].active = savedPayload.active;
      else monitors[0] = { ...monitors[0], ...savedPayload };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ monitor: monitors[0] }) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not_found" }) });
  });
  try {
    await page.goto("http://127.0.0.1:4173/valvomo/monitors/", { waitUntil: "networkidle" });
    await page.locator("h1").filter({ hasText: "Seurantakohteet" }).waitFor();
    await page.getByText("Uutiset – Eurooppa").waitFor();
    assert.equal(await page.locator("#monitor-management-body tr").count(), 2);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa","best-practice"]).analyze();
    assert.equal(axe.violations.length, 0, "Axe violations: "+axe.violations.map(v=>v.id+": "+v.help).join("; "));
    const rows = page.locator("#monitor-management-body tr");
    const formLabels = await page.locator("#monitor-form fieldset > label").evaluateAll(labels => labels.map(label => label.textContent.trim()));
    assert.ok(formLabels[0].startsWith("Näyttönimi"), "Display name must precede Monitor ID.");
    assert.ok(formLabels[1].startsWith("Monitor ID"), "Monitor ID must be the second field.");
    assert.equal(await page.locator('select[name="topic_id"]').count(), 1);
    assert.equal(await page.locator('select[name="task_type_id"]').count(), 1);
    assert.equal(await page.locator('input[name="profiles"][type="checkbox"]').count(), 4);
    assert.equal(await page.locator("#monitor-profiles-options").isVisible(), true, "Profile choices must be visible.");
    assert.equal(await page.locator('input[name="profiles"][type="checkbox"]').first().isVisible(), true, "Profile checkboxes must be visible.");
    assert.deepEqual(await page.locator('select[name="topic_id"] option').evaluateAll(options => options.map(option => option.value)), ["", "tokusatsu", "uutiset"]);
    assert.deepEqual(await page.locator('select[name="task_type_id"] option').evaluateAll(options => options.map(option => option.value)), ["", "news-report", "review"]);
    await rows.nth(0).getByRole("button", { name: "Muokkaa" }).click();
    await page.locator('input[name="display_name"]').fill("Uutiset – Eurooppa ja lähialueet");
    await page.locator('input[name="profiles"][value="lähialueet"]').check();
    assert.equal(await page.locator("#monitor-profiles-count").textContent(), "2 profiilia valittu");
    await page.getByRole("button", { name: "Tallenna seuranta" }).click();
    await page.getByText("Seuranta tallennettu.").waitFor();
    assert.equal(savedPayload.display_name, "Uutiset – Eurooppa ja lähialueet");
    assert.deepEqual(savedPayload.profiles, ["eurooppa", "lähialueet"]);

    await page.locator('input[name="display_name"]').fill("Uusi uutisseuranta");
    await page.locator('input[name="monitor_id"]').fill("test-monitor");
    await page.locator('select[name="topic_id"]').selectOption("uutiset");
    await page.locator('select[name="task_type_id"]').selectOption("news-report");
    await page.locator('input[name="profiles"][value="intialaiset-elokuvantekijat"]').check();
    await page.locator('input[name="profiles"][value="striimaajat-ja-aiheet"]').check();
    assert.equal(await page.locator("#monitor-profiles-count").textContent(), "2 profiilia valittu");
    await page.locator('input[name="initial_period_start"]').fill("2026-12-01T10:15");
    await page.getByRole("button", { name: "Tallenna seuranta" }).click();
    await page.getByText("Seuranta tallennettu.").waitFor();
    assert.equal(savedPayload.monitor_id, "test-monitor");
    assert.equal(savedPayload.topic_id, "uutiset");
    assert.equal(savedPayload.task_type_id, "news-report");
    assert.deepEqual(savedPayload.profiles, ["intialaiset-elokuvantekijat", "striimaajat-ja-aiheet"]);
    assert.equal(savedPayload.initial_period_start, "2026-12-01T10:15+02:00", "Datetime-local value must be stored with the Helsinki UTC offset.");
    await rows.nth(0).getByRole("button", { name: "Tauota" }).click();
    await page.getByText("Seurannan tila päivitetty.").waitFor();
    assert.deepEqual(savedPayload, { active: false });
    assert.equal(await rows.nth(0).locator("td").nth(5).textContent(), "#2", "An already queued monitor must show its current position.");
    const currentRow = rows.filter({ hasText: "Tokusatsu-arvostelut" });
    assert.equal(await currentRow.locator("td").nth(5).textContent(), "#0 (käynnissä)", "The current task must be shown at queue position zero.");
    assert.equal(await currentRow.getByRole("button", { name: "Ei jonossa" }).isDisabled(), true, "The current task is not a pending queue entry until it is explicitly queued.");
    await rows.nth(0).getByRole("button", { name: "Aseta jonon kärkeen" }).click();
    await page.getByText("Monitorin tehtävä on nyt jonon ensimmäisenä.").waitFor();
    assert.equal(await page.locator("#monitor-management-body tr").nth(0).locator("td").nth(5).textContent(), "#1", "An existing queued task must move to the front.");
    const currentMonitorRow = rows.filter({ hasText: "Tokusatsu-arvostelut" });
    await currentMonitorRow.getByRole("button", { name: "Aseta jonon kärkeen" }).click();
    await currentMonitorRow.locator("td").nth(5).getByText("#0 (käynnissä)").waitFor();
    assert.match(await rows.filter({ hasText: "Uutiset – Eurooppa ja lähialueet" }).locator("td").nth(5).textContent(), /^#\d+$/, "The other monitor must retain a pending queue position after the current monitor is queued.");
    assert.equal(await currentMonitorRow.locator("td").nth(5).textContent(), "#0 (käynnissä)", "The current task remains at position zero even if a pending copy is queued.");
    assert.equal(await currentMonitorRow.getByRole("button", { name: "Poista jonosta" }).isDisabled(), false, "The separately queued copy can be removed while the current task continues.");
    await currentMonitorRow.getByRole("button", { name: "Poista jonosta" }).click();
    await page.getByText("Monitorin tehtävä poistettiin jonosta.").waitFor();
    assert.equal(await currentMonitorRow.locator("td").nth(5).textContent(), "#0 (käynnissä)", "Removing the pending copy must not hide the running current task.");
    const queuedMonitorRow = rows.filter({ hasText: "Uutiset – Eurooppa ja lähialueet" });
    assert.equal(await queuedMonitorRow.getByRole("button", { name: "Poista jonosta" }).isDisabled(), false, "A pending task can be removed from the queue.");
    await queuedMonitorRow.getByRole("button", { name: "Poista jonosta" }).click();
    await queuedMonitorRow.getByRole("button", { name: "Ei jonossa" }).waitFor();
    assert.equal(await queuedMonitorRow.locator("td").nth(5).textContent(), "Ei jonossa", "Removing a pending task must clear its queue position.");
    assert.equal(await currentMonitorRow.locator("td").nth(5).textContent(), "#0 (käynnissä)", "Removing a pending task must not hide the running current task.");

    await page.setViewportSize({ width: 320, height: 800 });
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false,"Monitor page must not overflow horizontally at 320px.");
    const mobileAxe = await new AxeBuilder({ page }).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa","best-practice"]).analyze();
    assert.equal(mobileAxe.violations.length, 0, "Mobile Axe violations: "+mobileAxe.violations.map(v=>v.id+": "+v.help).join("; "));
    assert.deepEqual(errors, [], "Browser runtime errors: "+errors.join("; "));
  } finally { await context.close(); await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
