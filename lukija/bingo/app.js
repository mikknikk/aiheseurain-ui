(() => {
  "use strict";
  const API="../../api/?r=";
  const TOPIC="tulevaisuus";
  const $=selector=>document.querySelector(selector);
  const monitorsEl=$("#bingo-monitors"),resultsEl=$("#bingo-results"),statusEl=$("#bingo-status"),errorEl=$("#bingo-error");
  const titleEl=$("#bingo-title"),searchEl=$("#bingo-search"),refreshEl=$("#bingo-refresh"),summaryEl=$("#bingo-summary"),updatedEl=$("#bingo-updated");
  const statusNames={open:"Avoin",candidate:"Mahdollinen toteutuminen",partially_fulfilled:"Osittain toteutunut",fulfilled:"Toteutunut",not_fulfilled:"Ei toteutunut"};
  let registry=null,activeMonitor=new URLSearchParams(location.search).get("monitor")||"",generation=0,profileLabels={};
  function el(tag,text,className){const node=document.createElement(tag);if(text!==undefined&&text!==null)node.textContent=text;if(className)node.className=className;return node}
  function formatDate(value){if(!value)return "Ei tiedossa";const date=new Date(value);return Number.isNaN(date.getTime())?value:new Intl.DateTimeFormat("fi-FI",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Helsinki"}).format(date)}
  function monitorLabel(monitorId,monitor){const year=(monitor.profile_id||"").match(/(20\d{2})$/);return monitor.display_name||profileLabels[monitor.profile_id]||(year?"Vuoden "+year[1]+" bingo":(monitor.profile_id||monitorId))}
  function monitorEntries(){return Object.entries(registry?.monitors||{}).sort((a,b)=>monitorLabel(a[0],a[1]).localeCompare(monitorLabel(b[0],b[1]),"fi"))}
  function selectMonitor(id){
    activeMonitor=id;
    const url=new URL(location.href);url.searchParams.set("monitor",id);history.replaceState(null,"",url);
    render();
  }
  function renderNavigation(){
    monitorsEl.replaceChildren();
    const entries=monitorEntries();
    if(!entries.length){monitorsEl.append(el("p","Yhtään bingomonitoria ei ole vielä rekisterissä.","muted"));return}
    for(const [id,monitor] of entries){
      const button=el("button",monitorLabel(id,monitor),"reader-data-topic-button");
      button.type="button";button.dataset.monitor=id;button.setAttribute("aria-current",String(id===activeMonitor));
      button.addEventListener("click",()=>selectMonitor(id));monitorsEl.append(button);
    }
  }
  function sourceLink(source){
    if(!source||typeof source.url!=="string")return null;
    try{const url=new URL(source.url);if(!["http:","https:"].includes(url.protocol))return null;
      const a=el("a",source.title||source.publisher||"Lähde");a.href=url.href;a.target="_blank";a.rel="noopener noreferrer";return a;
    }catch{return null}
  }
  function render(){
    if(!registry)return;
    const entries=monitorEntries();
    if(!entries.length){
      renderNavigation();
      titleEl.textContent="Tulevaisuusbingot";
      resultsEl.replaceChildren(el("p","Bingorekisteriä ei ole vielä luotu. Se muodostuu automaattisesti, kun ensimmäinen bingomonitori on suorittanut ajon. Tämän jälkeen monitorikohtaiset bingot näkyvät tässä.","empty-state"));
      statusEl.textContent="Bingot eivät ole vielä käytettävissä";
      summaryEl.hidden=true;
      updatedEl.textContent="";
      return;
    }
    if(!entries.some(([id])=>id===activeMonitor))activeMonitor=entries[0][0];
    const monitor=registry.monitors[activeMonitor],events=Array.isArray(monitor.events)?monitor.events:[];
    const query=searchEl.value.trim().toLocaleLowerCase("fi");
    const filtered=events.filter(event=>[event.statement,event.assessment,event.notes,event.status,...(event.sources||[]).flatMap(source=>[source.title,source.publisher,source.url])].filter(Boolean).join(" ").toLocaleLowerCase("fi").includes(query));
    titleEl.textContent=monitorLabel(activeMonitor,monitor);
    renderNavigation();
    const counts={};for(const event of events)counts[event.status]=(counts[event.status]||0)+1;
    summaryEl.hidden=false;summaryEl.replaceChildren();
    const total=el("div",null,"bingo-summary-total");total.append(el("strong",String(events.length)),el("span"," seurattavaa tapahtumaa"));summaryEl.append(total);
    for(const key of ["fulfilled","partially_fulfilled","candidate","open","not_fulfilled"]){if(!counts[key])continue;const item=el("span",null,"bingo-count");item.append(el("strong",String(counts[key])),el("span",statusNames[key]));summaryEl.append(item)}
    resultsEl.replaceChildren();
    for(const event of [...filtered].sort((a,b)=>String(b.observed_at||"").localeCompare(String(a.observed_at||"")))){
      const card=el("article",null,"bingo-event-card"),head=el("header",null,"bingo-event-heading");
      head.append(el("h2",event.statement||event.event_id));
      head.append(el("span",statusNames[event.status]||event.status||"Tila tuntematon","bingo-state bingo-state-"+(event.status||"unknown")));
      card.append(head);
      if(event.assessment)card.append(el("p",event.assessment,"bingo-assessment"));
      const meta=el("dl",null,"bingo-event-meta");
      for(const [label,value] of [["Havaittu",formatDate(event.observed_at)],["Vahvistettu",formatDate(event.confirmed_at)],["Toteutumisajankohta",formatDate(event.occurred_at)]]){
        const wrap=el("div");wrap.append(el("dt",label),el("dd",value));meta.append(wrap);
      }
      card.append(meta);
      if(event.notes)card.append(el("p",event.notes,"bingo-notes"));
      const sources=(event.sources||[]).map(sourceLink).filter(Boolean);
      if(sources.length){const section=el("div",null,"bingo-sources");section.append(el("h3","Lähteet"));const list=el("ul");for(const a of sources){const li=el("li");li.append(a);list.append(li)}section.append(list);card.append(section)}
      resultsEl.append(card);
    }
    if(!filtered.length)resultsEl.append(el("p",query?"Haulla ei löytynyt tapahtumia tästä bingosta.":"Tässä bingossa ei ole vielä tapahtumatietoja.","empty-state"));
    statusEl.textContent=filtered.length+" / "+events.length+" tapahtumaa · "+(profileLabels[monitor.profile_id]||monitor.profile_id)+" · Monitori "+activeMonitor;
    updatedEl.textContent="Rekisteri päivitetty "+formatDate(registry.updated_at||registry.generated_at||monitor.generated_at);
    monitorsEl.querySelectorAll("button").forEach(button=>button.setAttribute("aria-current",String(button.dataset.monitor===activeMonitor)));
  }
  async function load(){
    const current=++generation;refreshEl.disabled=true;errorEl.hidden=true;statusEl.textContent="Ladataan bingotietoja…";resultsEl.setAttribute("aria-busy","true");
    try{
      try{const labelsResponse=await fetch(API+encodeURIComponent("/v1/profiles/labels"),{cache:"no-store"});if(labelsResponse.ok)profileLabels=await labelsResponse.json()}catch{profileLabels={}}
      const response=await fetch(API+encodeURIComponent("/v1/bingo-events")+"&topic="+encodeURIComponent(TOPIC),{cache:"no-store"});
      if(!response.ok){
        if(response.status===404)throw new Error("Bingorekisteriä ei vielä löydy. Se ilmestyy ensimmäisen bingomonitorin ajon jälkeen.");
        if(response.status===503)throw new Error("Bingotietojen tallennus ei ole tällä hetkellä käytettävissä. Yritä myöhemmin uudelleen.");
        throw new Error("Palvelin palautti virheen (HTTP "+response.status+"). Yritä päivittää näkymä myöhemmin.");
      }
      const data=await response.json();if(current!==generation)return;
      if(data.topic_id!==TOPIC||!data.monitors||typeof data.monitors!=="object")throw new Error("Rekisterin rakenne ei ole kelvollinen");
      registry=data;render();
    }catch(error){if(current===generation){errorEl.hidden=false;errorEl.textContent="Bingotietojen lataus epäonnistui: "+error.message;statusEl.textContent="Lataus epäonnistui";resultsEl.replaceChildren()}}
    finally{if(current===generation){refreshEl.disabled=false;resultsEl.setAttribute("aria-busy","false")}}
  }
  searchEl.addEventListener("input",render);refreshEl.addEventListener("click",load);load();
})();
