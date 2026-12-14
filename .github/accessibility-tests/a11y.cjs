const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;
const assert = require("node:assert/strict");

const index = {
  version: 1,
  feeds: [{ topic_id: "testi", task_type_id: "news-report", path: "testi/news-report.xml" }]
};
const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>Testisyöte</title>
    <item>
      <title>Saavutettavuuden testijulkaisu</title>
      <guid>test-guid-1</guid>
      <pubDate>Mon, 14 Dec 2026 10:00:00 +0200</pubDate>
      <description><![CDATA[<p>Lyhyt kuvaus testihakua varten.</p>]]></description>
      <content:encoded><![CDATA[
        <h2>Julkaisun sisältö</h2>
        <p>Tämä on testisisältöä. <a href="https://example.com/">Esimerkkilinkki</a>.</p>
        <ul><li>Ensimmäinen kohta</li><li>Toinen kohta</li></ul>
        <img src="https://example.com/image.png" alt="Esimerkkikuva">
      ]]></content:encoded>
    </item>
  </channel>
</rss>`;

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));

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

  try {
    await page.goto("http://127.0.0.1:4173/", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Kaikki julkaisut" }).waitFor();
    await page.getByRole("button", { name: /Saavutettavuuden testijulkaisu/ }).waitFor();
    await page.getByRole("button", { name: "Testiaihe oikein", exact: true }).waitFor();
    assert.equal(await page.locator("#article-list .article-topic").first().textContent(), "Testiaihe oikein",
      "The configured topic label should be used in article metadata.");
    assert.match(await page.locator("#article-list .article-date").first().textContent(), /10\.00/,
      "The publication date should include the time in Helsinki time.");

    // Topic and search filters must be reflected in the URL and restored on navigation.
    await page.getByLabel("Hae julkaisuista").fill("testihakua");
    await page.waitForFunction(() => new URL(location.href).searchParams.get("q") === "testihakua");
    assert.equal(new URL(page.url()).searchParams.get("topic"), null,
      "Searching from the all-publications page must not invent a topic filter.");

    await page.getByRole("button", { name: "Testiaihe oikein", exact: true }).click();
    await page.waitForFunction(() => new URL(location.href).searchParams.get("topic") === "testi");
    assert.equal(new URL(page.url()).searchParams.get("q"), "testihakua",
      "Changing topic should preserve the current search term.");

    await page.getByRole("button", { name: /Saavutettavuuden testijulkaisu/ }).click();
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

    await page.getByRole("button", { name: /Saavutettavuuden testijulkaisu/ }).click();
    await page.waitForFunction(() => !new URL(location.href).searchParams.has("guid"));
    assert.equal(new URL(page.url()).searchParams.get("topic"), "testi");
    assert.equal(new URL(page.url()).searchParams.get("q"), "testihakua");
    assert.equal(await page.getByLabel("Hae julkaisuista").inputValue(), "testihakua");

    // A GUID without explicit topic context stays on all publications.
    await page.goto("http://127.0.0.1:4173/?guid=test-guid-1", { waitUntil: "networkidle" });
    await page.getByRole("region", { name: "Saavutettavuuden testijulkaisu" }).waitFor();
    await page.getByRole("heading", { name: "Kaikki julkaisut" }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("topic"), null);

    // Start the keyboard interaction from a fresh, collapsed all-publications view.
    // The GUID URL above intentionally opens the article, so reusing that page would
    // make Enter close it instead of opening it.
    await page.goto("http://127.0.0.1:4173/", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Kaikki julkaisut" }).waitFor();
    await page.getByRole("button", { name: /Saavutettavuuden testijulkaisu/ }).waitFor();

    const initialAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    assert.equal(initialAxe.violations.length, 0,
      "Axe violations (initial): " + initialAxe.violations.map(v => v.id + ": " + v.help).join("; "));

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
        return !!active && active.matches(".article-summary");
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
