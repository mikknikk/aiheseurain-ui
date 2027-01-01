const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;
const assert = require("node:assert/strict");

const registry = {
  schema_version: "2.0", topic_id: "intialaiset-elokuvat", generated_at: "2026-12-20T10:00:00Z",
  films: { "tmdb-1": { title: "Testielokuva", original_title: "Test Original", year: 2026, tmdb_id: 1, imdb_id: "tt1234567" } },
  venues: { "kino--helsinki": { name: "Testikino", municipality: "Helsinki" } },
  halls: { "kino--helsinki--sali-1": { venue_id: "kino--helsinki", name: "Sali 1" } },
  screenings: { one: { screening_id: "00000000-0000-4000-8000-000000000001", film_id: "tmdb-1", venue_id: "kino--helsinki", hall_id: "kino--helsinki--sali-1", starts_at: "2026-12-21T18:00:00+02:00", status: "scheduled", language: { dialogue: "hi", subtitles: ["en"] }, urls: { screening: "https://example.com/screening", ticket: "https://example.com/ticket" } } }
};
(async()=>{
 const browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/api/**",route=>{
   const url=new URL(route.request().url()),endpoint=url.searchParams.get("r");
   if(endpoint==="/v1/topics/labels")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({"intialaiset-elokuvat":"Intialaiset elokuvat"})});
   if(endpoint==="/v1/screenings/topics")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({topics:[{topic_id:"intialaiset-elokuvat"}]})});
   if(endpoint==="/v1/screenings")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(registry)});
   if(endpoint==="/v1/auth/me")return route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({error:"authentication_required"})});
   return route.fulfill({status:404,contentType:"application/json",body:"{}"});
 });
 try{
   await page.goto("http://127.0.0.1:4173/lukija/screenings/",{waitUntil:"networkidle"});
   await page.getByRole("heading",{name:"Intialaiset elokuvat"}).waitFor();
   await page.getByText("Testielokuva").waitFor();
   await page.getByText("Testikino · Sali 1 · Helsinki").waitFor();
   await page.getByText("Puhekieli: hindi · Tekstitys: englanti").waitFor();
   const axe=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa","best-practice"]).analyze();
   assert.equal(axe.violations.length,0,"Axe violations: "+axe.violations.map(v=>v.id+": "+v.help).join("; "));
   await page.setViewportSize({width:320,height:800});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false,"Screening page must not overflow horizontally at 320px.");
   const mobileAxe=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa","best-practice"]).analyze();
   assert.equal(mobileAxe.violations.length,0,"Mobile Axe violations: "+mobileAxe.violations.map(v=>v.id+": "+v.help).join("; "));
   assert.deepEqual(errors,[],"Browser runtime errors: "+errors.join("; "));
 }finally{await context.close();await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
