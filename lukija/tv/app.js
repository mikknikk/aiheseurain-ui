(() => {
  "use strict";
  const api="../../api/?r=", $=s=>document.querySelector(s);
  const topicsEl=$("#screening-topics"), results=$("#screening-results"), status=$("#screening-status"), error=$("#screening-error"), search=$("#screening-search"), refresh=$("#screening-refresh"), heading=$("#screenings-title"), updated=$("#screening-updated");
  let topics=[], registry=null, active=new URLSearchParams(location.search).get("topic")||"", generation=0;
  const states={scheduled:"Tulossa",completed:"Mennyt",cancelled:"Peruttu",unknown:"Epäselvä"};
  const labels={fi:"suomi",sv:"ruotsi",en:"englanti",ja:"japani",hi:"hindi",ta:"tamili",te:"telugu",ml:"malajalam",kn:"kannada",bn:"bengali",mr:"marathi",ur:"urdu",ko:"korea",fr:"ranska",de:"saksa",es:"espanja"};
  function el(tag,txt,cls){const n=document.createElement(tag);if(txt)n.textContent=txt;if(cls)n.className=cls;return n}
  function date(v){if(!v)return "Aika ei tiedossa";const d=new Date(v);return Number.isNaN(d.getTime())?v:new Intl.DateTimeFormat("fi-FI",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Helsinki"}).format(d)}
  function link(url){try{const u=new URL(url);if(!["http:","https:"].includes(u.protocol))return null;const a=el("a","Esityksen lähde");a.href=u.href;a.target="_blank";a.rel="noopener noreferrer";return a}catch{return null}}
  function render(){
    if(!registry)return;
    const q=search.value.trim().toLocaleLowerCase("fi"), groups=new Map();
    for(const b of Object.values(registry.broadcasts||{})){
      const p=registry.programs?.[b.program_id]||{}, c=registry.channels?.[b.channel_id]||{};
      if(q&&![p.title,p.original_title,c.name,JSON.stringify(b.episode||"")].join(" ").toLocaleLowerCase("fi").includes(q))continue;
      if(!groups.has(b.program_id))groups.set(b.program_id,{p,rows:[]});
      groups.get(b.program_id).rows.push({b,c});
    }
    results.replaceChildren();let count=0;
    for(const {p,rows} of [...groups.values()].sort((a,b)=>(a.p.title||"").localeCompare(b.p.title||"","fi"))){
      const article=el("article",null,"screening-film"), head=el("header",null,"screening-film-heading");head.append(el("h2",p.title||"Tuntematon ohjelma"));
      if(p.original_title&&p.original_title!==p.title)head.append(el("p",p.original_title));
      article.append(head);
      const list=el("div",null,"screening-cards");
      for(const {b,c} of rows.sort((a,b)=>String(a.b.starts_at||"").localeCompare(String(b.b.starts_at||"")))){
        count++;const card=el("section",null,"screening-card"), top=el("div",null,"screening-card-top");
        top.append(el("time",date(b.starts_at)),el("span",states[b.status]||"Epäselvä","screening-state status-"+b.status));card.append(top,el("p",c.name||"Tuntematon kanava","screening-place"));
        if(b.episode)card.append(el("p",typeof b.episode==="string"?b.episode:JSON.stringify(b.episode)));
        const lang=b.language||{}, subs=Array.isArray(lang.subtitles)?lang.subtitles:[];
        card.append(el("p","Puhekieli: "+(labels[lang.dialogue]||lang.dialogue||"ei tiedossa")+" · Tekstitys: "+(subs.map(x=>labels[x]||x).join(", ")||"ei ilmoitettu"),"screening-language"));
        const a=link(b.urls?.broadcast||b.sources?.[0]?.url);if(a)card.append(a);list.append(card);
      }
      article.append(list);results.append(article);
    }
    const streamingGroups=new Map();
    for(const item of Object.values(registry.streaming||{})){
      const p=registry.programs?.[item.program_id]||{}, service=registry.streaming_services?.[item.service_id]||{};
      if(q&&![p.title,p.original_title,service.name,JSON.stringify(item.episode||"")].join(" ").toLocaleLowerCase("fi").includes(q))continue;
      if(!streamingGroups.has(item.program_id))streamingGroups.set(item.program_id,{p,rows:[]});
      streamingGroups.get(item.program_id).rows.push({item,service});
    }
    if(streamingGroups.size){
      results.append(el("h2","Suoratoistopalveluissa"));
      for(const {p,rows} of [...streamingGroups.values()].sort((a,b)=>(a.p.title||"").localeCompare(b.p.title||"","fi"))){
        const article=el("article",null,"screening-film"),head=el("header",null,"screening-film-heading");
        head.append(el("h2",p.title||"Tuntematon ohjelma"));article.append(head);
        const list=el("div",null,"screening-cards");
        rows.sort((a,b)=>String(a.item.available_from||"").localeCompare(String(b.item.available_from||"")));
        for(const {item,service} of rows){
          count++;const card=el("section",null,"screening-card");
          card.append(el("p",service.name||"Suoratoistopalvelu","screening-place"));
          if(item.episode)card.append(el("p",typeof item.episode==="string"?item.episode:JSON.stringify(item.episode)));
          if(item.available_from)card.append(el("p","Saataville: "+date(item.available_from)));
          if(item.available_until)card.append(el("p","Poistuu saatavilta: "+date(item.available_until)));
          const lang=item.language||{}, subs=Array.isArray(lang.subtitles)?lang.subtitles:[];
          card.append(el("p","Puhekieli: "+(labels[lang.dialogue]||lang.dialogue||"ei tiedossa")+" · Tekstitys: "+(subs.map(x=>labels[x]||x).join(", ")||"ei ilmoitettu"),"screening-language"));
          const url=item.urls?.program||item.urls?.streaming||item.sources?.[0]?.url,a=link(url);
          if(a){a.textContent="Avaa suoratoistopalvelussa";card.append(a)}
          list.append(card);
        }
        article.append(list);results.append(article);
      }
    }
    if(!count)results.append(el("p","Haulla ei löytynyt TV-esityksiä tai suoratoistosisältöjä.","empty-state"));
    status.textContent="TV-esityksiä ja suoratoistosisältöjä "+count+" · Lähetysohjelmia "+groups.size+" · Suoratoisto-ohjelmia "+streamingGroups.size;
  }
  async function load(){
    if(!active)return;const n=++generation;registry=null;refresh.disabled=true;error.hidden=true;results.replaceChildren();status.textContent="Ladataan TV-dataa…";
    try{const r=await fetch(api+encodeURIComponent("/v1/tv-broadcasts")+"&topic="+encodeURIComponent(active),{cache:"no-store"});if(!r.ok)throw Error("HTTP "+r.status);const data=await r.json();if(n!==generation)return;registry=data;render();updated.textContent="Päivitetty "+date(data.generated_at)}
    catch(e){if(n===generation){error.hidden=false;error.textContent="TV-datan lataus epäonnistui: "+e.message;status.textContent="Lataus epäonnistui"}}
    finally{if(n===generation)refresh.disabled=false}
  }
  function select(id){active=id;heading.textContent=topics.find(t=>t.topic_id===id)?.label||id||"TV-data";const u=new URL(location.href);u.searchParams.set("topic",id);history.replaceState(null,"",u);topicsEl.querySelectorAll("button").forEach(b=>b.setAttribute("aria-current",String(b.dataset.topic===id)));load()}
  async function init(){const r=await fetch(api+encodeURIComponent("/v1/tv-broadcasts/topics"),{cache:"no-store"});if(!r.ok)throw Error("HTTP "+r.status);topics=(await r.json()).topics||[];try{const t=await fetch("../../api/?r="+encodeURIComponent("/v1/topics/labels"));if(t.ok){const labels=await t.json();topics=topics.map(x=>({...x,label:labels[x.topic_id]||x.topic_id}))}}catch{}topicsEl.replaceChildren();for(const t of topics){const b=el("button",t.label||t.topic_id,"reader-data-topic-button");b.type="button";b.dataset.topic=t.topic_id;b.onclick=()=>select(t.topic_id);topicsEl.append(b)}if(!topics.length){topicsEl.textContent="TV-dataa ei ole vielä saatavilla.";status.textContent="Ei esityksiä";return}select(topics.some(t=>t.topic_id===active)?active:topics[0].topic_id)}
  search.addEventListener("input",render);refresh.addEventListener("click",load);init().catch(e=>{error.hidden=false;error.textContent=e.message;status.textContent="Lataus epäonnistui"});
})();
