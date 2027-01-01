(() => {
  "use strict";
  const API="../../api/?r=";
  const topicsEl=document.querySelector("#screening-topics");
  const resultsEl=document.querySelector("#screening-results");
  const statusEl=document.querySelector("#screening-status");
  const errorEl=document.querySelector("#screening-error");
  const titleEl=document.querySelector("#screenings-title");
  const searchEl=document.querySelector("#screening-search");
  const refreshEl=document.querySelector("#screening-refresh");
  const updatedEl=document.querySelector("#screening-updated");
  let topics=[];
  let topicLabels={};
  let activeTopic=new URLSearchParams(location.search).get("topic")||"";
  let registry=null;
  const languageNames={fi:"suomi",sv:"ruotsi",en:"englanti",hi:"hindi",ta:"tamili",te:"telugu",ml:"malajalam",kn:"kannada",bn:"bengali",mr:"marathi",ur:"urdu",ja:"japani",ko:"korea",fr:"ranska",de:"saksa",es:"espanja"};
  const statusNames={scheduled:"Tulossa",completed:"Pidetty",cancelled:"Peruttu",unknown:"Epäselvä"};
  function dateTime(value){if(!value)return "Aika ei tiedossa";const date=new Date(value);if(Number.isNaN(date.getTime()))return value;return new Intl.DateTimeFormat("fi-FI",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Helsinki"}).format(date)}
  function language(value){return languageNames[value]||value||"Ei tiedossa"}
  function makeLink(url,label){if(!url)return null;try{const parsed=new URL(url);if(!["http:","https:"].includes(parsed.protocol))return null;const a=document.createElement("a");a.href=parsed.href;a.target="_blank";a.rel="noopener noreferrer";a.textContent=label;return a}catch{return null}}
  function setTopic(id){activeTopic=id;const topic=topics.find(item=>item.topic_id===id);titleEl.textContent=(topic?.label||topic?.name||id||"Näytösdata");const url=new URL(location.href);if(id)url.searchParams.set("topic",id);else url.searchParams.delete("topic");history.replaceState(null,"",url);topicsEl.querySelectorAll("button").forEach(button=>button.setAttribute("aria-current",String(button.dataset.topic===id)));loadRegistry()}
  async function loadTopics(){
    const response=await fetch(API+encodeURIComponent("/v1/screenings/topics"),{cache:"no-store"});
    if(!response.ok)throw new Error("Aiheiden lataus epäonnistui (HTTP "+response.status+").");
    const data=await response.json();topics=Array.isArray(data.topics)?data.topics:[];try{const labelsResponse=await fetch("../../api/?r="+encodeURIComponent("/v1/topics/labels"),{cache:"no-store"});if(labelsResponse.ok)topicLabels=await labelsResponse.json()}catch{}topics=topics.map(topic=>({...topic,label:topic.label||topicLabels[topic.topic_id]||topic.topic_id}));
    topicsEl.replaceChildren();
    for(const topic of topics){const button=document.createElement("button");button.type="button";button.className="reader-data-topic-button";button.dataset.topic=topic.topic_id;button.textContent=topic.label||topic.name||topic.topic_id;button.addEventListener("click",()=>setTopic(topic.topic_id));topicsEl.append(button)}
    if(!topics.length){topicsEl.textContent="Näytösdataa ei ole vielä saatavilla.";return}
    if(!topics.some(topic=>topic.topic_id===activeTopic))activeTopic=topics[0].topic_id;
    setTopic(activeTopic);
  }
  function render(){
    const query=searchEl.value.trim().toLocaleLowerCase("fi");
    const films=registry?.films||{},venues=registry?.venues||{},halls=registry?.halls||{},screenings=registry?.screenings||{};
    const grouped=new Map();
    for(const item of Object.values(screenings)){
      // Retain unconfirmed records in the registry, but do not display them.
      if(item.status==="unconfirmed")continue;
      const film=films[item.film_id]||{title:"Tuntematon elokuva"};
      const venue=venues[item.venue_id]||{name:"Tuntematon teatteri",municipality:""};
      const searchText=[film.title,film.original_title,venue.name,venue.municipality,halls[item.hall_id]?.name].join(" ").toLocaleLowerCase("fi");
      if(query&&!searchText.includes(query))continue;
      if(!grouped.has(item.film_id))grouped.set(item.film_id,{film,items:[]});
      grouped.get(item.film_id).items.push({item,venue,hall:halls[item.hall_id]});
    }
    const groups=[...grouped.values()].sort((a,b)=>(a.film.title||"").localeCompare(b.film.title||"","fi"));
    resultsEl.replaceChildren();
    if(!groups.length){const empty=document.createElement("p");empty.className="empty-state";empty.textContent="Haulla ei löytynyt näytöksiä.";resultsEl.append(empty);return}
    let count=0;
    for(const group of groups){
      group.items.sort((a,b)=>String(a.item.starts_at||"").localeCompare(String(b.item.starts_at||"")));
      const article=document.createElement("article");article.className="screening-film";
      const heading=document.createElement("header");heading.className="screening-film-heading";
      const h2=document.createElement("h2");h2.textContent=group.film.title||"Tuntematon elokuva";
      const year=document.createElement("span");year.className="screening-film-year";year.textContent=group.film.year?String(group.film.year):"";
      heading.append(h2,year);
      if(group.film.original_title&&group.film.original_title!==group.film.title){const original=document.createElement("p");original.className="screening-original-title";original.textContent=group.film.original_title;heading.append(original)}
      const ids=document.createElement("p");ids.className="screening-ids";ids.textContent=[group.film.tmdb_id?"TMDB "+group.film.tmdb_id:"",group.film.imdb_id?"IMDb "+group.film.imdb_id:""].filter(Boolean).join(" · ");if(ids.textContent)heading.append(ids);
      const filmLink=makeLink(group.film.url,"Elokuvan lisätiedot");if(filmLink)heading.append(filmLink);
      article.append(heading);
      const list=document.createElement("div");list.className="screening-cards";
      for(const row of group.items){
        count++;const card=document.createElement("section");card.className="screening-card";
        const top=document.createElement("div");top.className="screening-card-top";
        const time=document.createElement("time");time.dateTime=row.item.starts_at||"";time.textContent=dateTime(row.item.starts_at);
        const state=document.createElement("span");state.className="screening-state status-"+(row.item.status||"unknown");state.textContent=statusNames[row.item.status]||"Epäselvä";
        top.append(time,state);card.append(top);
        const place=document.createElement("p");place.className="screening-place";place.textContent=[row.venue.name,row.hall?.name,row.venue.municipality].filter(Boolean).join(" · ");card.append(place);
        const languageText=document.createElement("p");languageText.className="screening-language";
        const subtitles=Array.isArray(row.item.language?.subtitles)?row.item.language.subtitles:[];
        languageText.textContent="Puhekieli: "+language(row.item.language?.dialogue)+" · Tekstitys: "+(subtitles.length?subtitles.map(language).join(", "):"ei ilmoitettu");card.append(languageText);
        if(row.item.notes){const notes=document.createElement("p");notes.className="screening-notes";notes.textContent=row.item.notes;card.append(notes)}
        const links=document.createElement("div");links.className="screening-links";
        const screeningLink=makeLink(row.item.urls?.screening,"Näytöksen lähde");const ticketLink=makeLink(row.item.urls?.ticket,"Liput");if(screeningLink)links.append(screeningLink);if(ticketLink)links.append(ticketLink);if(links.childElementCount)card.append(links);
        list.append(card);
      }
      article.append(list);resultsEl.append(article);
    }
    statusEl.textContent="Näytöksiä "+count+" · Elokuvia "+groups.length;
  }
  async function loadRegistry(){
    if(!activeTopic)return;
    refreshEl.disabled=true;errorEl.hidden=true;resultsEl.setAttribute("aria-busy","true");statusEl.textContent="Ladataan näytösdataa…";
    try{
      const response=await fetch(API+encodeURIComponent("/v1/screenings")+"&topic="+encodeURIComponent(activeTopic),{cache:"no-store"});
      if(!response.ok)throw new Error("Näytösdatan lataus epäonnistui (HTTP "+response.status+").");
      registry=await response.json();render();updatedEl.textContent="Päivitetty "+dateTime(registry.generated_at||registry.updated_at||"");
    }catch(error){errorEl.hidden=false;errorEl.textContent=error.message||"Näytösdatan lataus epäonnistui.";resultsEl.replaceChildren();statusEl.textContent="Lataus epäonnistui"}
    finally{refreshEl.disabled=false;resultsEl.removeAttribute("aria-busy")}
  }
  searchEl.addEventListener("input",render);
  refreshEl.addEventListener("click",loadRegistry);
  loadTopics().catch(error=>{topicsEl.textContent=error.message;errorEl.hidden=false;errorEl.textContent=error.message;statusEl.textContent="Aiheiden lataus epäonnistui"});
})();
