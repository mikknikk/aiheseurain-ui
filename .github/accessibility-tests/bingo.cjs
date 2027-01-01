const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;
const assert = require("node:assert/strict");
let responseRegistry={schema_version:"1.0",topic_id:"tulevaisuus",updated_at:"2027-01-01T10:00:00Z",monitors:{
 "tulevaisuus_bingo-monitor_tulevaisuusbingo-2027":{profile_id:"tulevaisuusbingo-2027",events:[{event_id:"event-one",statement:"Vuoden 2027 ennuste toteutuu",status:"fulfilled",assessment:"Toteutuminen vahvistettu.",occurred_at:"2027-01-01T08:00:00Z",confirmed_at:"2027-01-01T09:00:00Z",observed_at:"2027-01-01T09:30:00Z",sources:[{url:"https://example.com/2027",title:"Vahvistava lähde"}]}]},
 "tulevaisuus_bingo-monitor_tulevaisuusbingo-2028":{profile_id:"tulevaisuusbingo-2028",events:[{event_id:"event-two",statement:"Vuoden 2028 ennuste on avoin",status:"open",assessment:"Ei vielä toteutunut.",occurred_at:null,confirmed_at:null,observed_at:"2027-01-01T09:30:00Z",sources:[]}]}
}};
(async()=>{
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage(),errors=[];
 page.on("pageerror",error=>errors.push(error.message));
 await page.route("**/api/**",route=>{const url=new URL(route.request().url()),endpoint=url.searchParams.get("r");if(endpoint==="/v1/bingo-events")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(responseRegistry)});return route.fulfill({status:404,contentType:"application/json",body:"{}"})});
 try{
  await page.goto("http://127.0.0.1:4173/lukija/bingo/",{waitUntil:"networkidle"});
  await page.getByRole("heading",{name:"Vuoden 2027 bingo"}).waitFor();
  await page.getByText("Vuoden 2027 ennuste toteutuu").waitFor();
  await page.getByRole("button",{name:"Vuoden 2028 bingo"}).click();
  await page.getByText("Vuoden 2028 ennuste on avoin").waitFor();
  assert.match(page.url(),/monitor=tulevaisuus_bingo-monitor_tulevaisuusbingo-2028/);
  await page.getByLabel("Hae tapahtumista").fill("avoin");
  await page.getByText("Vuoden 2028 ennuste on avoin").waitFor();
  const axe=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa","best-practice"]).analyze();
  assert.equal(axe.violations.length,0,"Axe violations: "+axe.violations.map(v=>v.id+": "+v.help).join("; "));
  await page.setViewportSize({width:320,height:800});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false,"Bingo page must not overflow horizontally at 320px.");
  const mobileAxe=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa","best-practice"]).analyze();
  assert.equal(mobileAxe.violations.length,0,"Mobile Axe violations: "+mobileAxe.violations.map(v=>v.id+": "+v.help).join("; "));
  responseRegistry={schema_version:"1.0",topic_id:"tulevaisuus",status:"not_initialized",generated_at:null,monitors:{}};
  await page.getByRole("button",{name:"Päivitä"}).click();
  await page.getByText("Bingorekisteriä ei ole vielä luotu.",{exact:false}).waitFor();
  assert.equal(await page.locator("#bingo-error").isVisible(),false,"Missing bingo data must be shown as an empty state, not an error.");
  assert.deepEqual(errors,[],"Browser runtime errors: "+errors.join("; "));
 }finally{await context.close();await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
