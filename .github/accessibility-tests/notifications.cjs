const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  let savedRule = null;
  let deletedRule = null;
  let rules = [{ id: 1, enabled: 1, event_type: "screening-created", topic_id: "topic-two", channel: "discord:elokuvat" }];
  page.on("dialog", dialog => dialog.accept());
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const endpoint = url.searchParams.get("r");
    if (endpoint === "/v1/auth/me") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      user: { id: 1, username: "admin", display_name: "Ylläpitäjä", roles: ["admin"], permissions: ["system.manage"] },
      csrf_token: "test-token"
    }) });
    if (endpoint === "/v1/valvomo/data" && url.searchParams.get("name") === "topics") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ topics: [{ topic_id: "topic-one" }, { topic_id: "topic-two" }] }) });
    if (endpoint === "/v1/topics/labels") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ "topic-one": "Ensimmäinen aihe", "topic-two": "Toinen aihe" }) });
    if (endpoint === "/v1/notifications/templates" && route.request().method() === "GET") return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({ templates: {}, defaults: {
        "publication-created": "**Uusi julkaisu**",
        "tv-broadcast-created": "**Uusi TV-esitys**",
        "tv-streaming-created": "**Uutta suoratoistossa**",
        "screening-created": "**Uusi näytös**",
        "movie-first-screening": "**Uusi elokuva**",
        "screening-cancelled": "**Näytös peruttu**",
        "screening-unconfirmed": "**Näytös vahvistamaton**"
      } })
    });
    if (endpoint === "/v1/notifications/messages" && route.request().method() === "GET") return route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify({ messages: [] })
    });
    if (endpoint === "/v1/notifications/webhooks" && route.request().method() === "GET") return route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify({ webhooks: ["julkaisut", "elokuvat", "testi"] })
    });
    if (endpoint === "/v1/notifications/rules" && route.request().method() === "GET") return route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify({ rules })
    });
    if (endpoint === "/v1/notifications/rules" && route.request().method() === "POST" && route.request().postDataJSON().action === "delete") {
      deletedRule = route.request().postDataJSON();
      rules = rules.filter(rule => rule.id !== deletedRule.id);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: deletedRule.id, deleted: true }) });
    }
    if (endpoint === "/v1/notifications/rules" && route.request().method() === "POST") {
      savedRule = route.request().postDataJSON();
      rules = [{ id: 1, enabled: savedRule.enabled ? 1 : 0, event_type: savedRule.event_type, topic_id: savedRule.topic_id, channel: savedRule.channel }];
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: 1 }) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not_found" }) });
  });
  try {
    await page.goto("http://127.0.0.1:4173/valvomo/notifications/", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Ilmoitukset" }).waitFor();
    await page.getByText("Ilmoitussääntö 1").waitFor();
    assert.equal(await page.locator(".notification-topic-field select").inputValue(), "topic-two");
    const webhookSelect = page.locator(".notification-rule-form select").nth(2);
    assert.deepEqual(await webhookSelect.locator("option").evaluateAll(options => options.map(option => option.value)), ["julkaisut", "elokuvat", "testi"]);
    assert.equal(await webhookSelect.inputValue(), "elokuvat");
    assert.equal(await page.locator(".notification-rule-form fieldset").locator("label").first().locator("span").innerText(), "Aihe", "Topic selector must be the first setting.");
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa","best-practice"]).analyze();
    assert.equal(axe.violations.length, 0, "Axe violations: "+axe.violations.map(v=>v.id+": "+v.help).join("; "));
    await page.locator(".notification-topic-field select").selectOption("topic-one");
    await page.locator(".notification-rule-form select").nth(2).selectOption("testi");
    await page.getByRole("button", { name: "Tallenna", exact: true }).click();
    await page.getByText("Sääntö tallennettu.").waitFor();
    assert.equal(savedRule.channel, "discord:testi", "Test webhook identifier must be saved.");
    assert.equal(savedRule.topic_id, "topic-one", "The selected topic must be saved as the rule's topic_id.");
    await page.getByRole("button", { name: "Poista" }).click();
    await page.getByText("Ilmoitussääntö poistettu.").waitFor();
    assert.deepEqual(deletedRule, { action: "delete", id: 1 });
    assert.equal(await page.locator(".notification-rule-form").count(), 0, "Deleted rule must disappear from the page.");
    await page.setViewportSize({ width: 320, height: 800 });
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false,"Notification page must not overflow horizontally at 320px.");
    const mobileAxe = await new AxeBuilder({ page }).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa","best-practice"]).analyze();
    assert.equal(mobileAxe.violations.length, 0, "Mobile Axe violations: "+mobileAxe.violations.map(v=>v.id+": "+v.help).join("; "));
    assert.deepEqual(errors, [], "Browser runtime errors: "+errors.join("; "));
  } finally { await context.close(); await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
