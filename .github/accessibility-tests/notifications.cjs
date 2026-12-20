const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  let savedRule = null;
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/data/topics.json", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ topics: [{ topic_id: "topic-one", label: "Ensimmäinen aihe" }, { topic_id: "topic-two", label: "Toinen aihe" }] })
  }));
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const endpoint = url.searchParams.get("r");
    if (endpoint === "/v1/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      user: { id: 1, username: "admin", display_name: "Ylläpitäjä", roles: ["admin"], permissions: ["system.manage"] },
      csrf_token: "test-token"
    }) });
    if (endpoint === "/v1/notifications/webhooks" && route.request().method() === "GET") return route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify({ webhooks: ["julkaisut", "elokuvat", "testi"] })
    });
    if (endpoint === "/v1/notifications/rules" && route.request().method() === "GET") return route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify({ rules: [{ id: 1, enabled: 1, event_type: "screening-created", topic_id: "topic-two", channel: "discord:elokuvat" }] })
    });
    if (endpoint === "/v1/notifications/rules" && route.request().method() === "POST") {
      savedRule = route.request().postDataJSON();
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: 1 }) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not_found" }) });
  });
  try {
    await page.goto("http://127.0.0.1:4173/valvomo/notifications/", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Ilmoitukset" }).waitFor();
    await page.getByText("Ilmoitussääntö 1").waitFor();
    assert.equal(await page.locator(".notification-topic-field select").inputValue(), "topic-two");
    const webhookSelect = page.locator(".notification-rule-form select").nth(1);
    assert.deepEqual(await webhookSelect.locator("option").evaluateAll(options => options.map(option => option.value)), ["julkaisut", "elokuvat", "testi"]);
    assert.equal(await webhookSelect.inputValue(), "elokuvat");
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa","best-practice"]).analyze();
    assert.equal(axe.violations.length, 0, "Axe violations: "+axe.violations.map(v=>v.id+": "+v.help).join("; "));
    await page.locator(".notification-topic-field select").selectOption("topic-one");
    await page.locator(".notification-rule-form select").nth(1).selectOption("testi");
    await page.getByRole("button", { name: "Tallenna" }).click();
    await page.getByText("Sääntö tallennettu.").waitFor();
    assert.equal(savedRule.channel, "discord:testi", "Test webhook identifier must be saved.");
    assert.equal(savedRule.topic_id, "topic-one", "The selected topic must be saved as the rule's topic_id.");
    await page.setViewportSize({ width: 320, height: 800 });
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false,"Notification page must not overflow horizontally at 320px.");
    const mobileAxe = await new AxeBuilder({ page }).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa","best-practice"]).analyze();
    assert.equal(mobileAxe.violations.length, 0, "Mobile Axe violations: "+mobileAxe.violations.map(v=>v.id+": "+v.help).join("; "));
    assert.deepEqual(errors, [], "Browser runtime errors: "+errors.join("; "));
  } finally { await context.close(); await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
