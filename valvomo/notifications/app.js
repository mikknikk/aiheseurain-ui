const section=document.querySelector("#notification-settings");
const list=document.querySelector("#notification-rules");
const status=document.querySelector("#notification-status");
const accessError=document.querySelector("#notification-access-error");
const addButton=document.querySelector("#notification-add");
let kinds=[];
let topics=[];
let topicLabels={};
let webhookIdentifiers=[];

let notificationTemplates={};
let notificationTemplateDefaults={};
const templateKind=document.querySelector("#notification-template-kind");
const templateSource=document.querySelector("#notification-template-source");
const templatePreview=document.querySelector("#notification-template-preview");
const templateSave=document.querySelector("#notification-template-save");
const templateReset=document.querySelector("#notification-template-reset");

function templateLookup(name,contexts){
  if(name===".")return contexts[contexts.length-1];
  const parts=name.split(".");
  for(let i=contexts.length-1;i>=0;i--){
    let value=contexts[i],found=true;
    for(const part of parts){if(value&&typeof value==="object"&&Object.prototype.hasOwnProperty.call(value,part))value=value[part];else{found=false;break}}
    if(found)return value;
  }
  return "";
}
function renderTemplate(source,context){
  function render(text,contexts){
    const token=/{{\s*([#/]?)([a-zA-Z0-9_.-]+|\.)\s*}}/g;
    let output="",position=0,match;
    while((match=token.exec(text))){
      output+=text.slice(position,match.index);
      const marker=match[1],name=match[2];
      if(marker==="/"){position=token.lastIndex;continue}
      if(marker==="#"){
        let depth=1,scan=token.lastIndex,close=null,next;
        const scanner=/{{\s*([#/]?)([a-zA-Z0-9_.-]+|\.)\s*}}/g;scanner.lastIndex=scan;
        while((next=scanner.exec(text))){
          if(next[2]===name&&next[1]==="#")depth++;
          else if(next[2]===name&&next[1]==="/"&&--depth===0){close=next;break}
        }
        if(!close){position=token.lastIndex;continue}
        const inner=text.slice(token.lastIndex,close.index),value=templateLookup(name,contexts);
        if(Array.isArray(value))for(const item of value)output+=render(inner,contexts.concat([item]));
        else if(value&&typeof value==="object")output+=render(inner,contexts.concat([value]));
        else if(value)output+=render(inner,contexts);
        position=close.index+close[0].length;token.lastIndex=position;continue;
      }
      const value=templateLookup(name,contexts);
      output+=value===null||value===undefined||typeof value==="object"?"":String(value);
      position=token.lastIndex;
    }
    output+=text.slice(position);
    return output;
  }
  return render(source,[context]).replace(/{{\s*\/[a-zA-Z0-9_.-]+\s*}}/g,"").trim();
}
function sampleTemplateContext(kind){
  const screening={date:"24.12.2026",time:"18:30",room:"Sali 2",urls:{screening:"https://example.com/naytos"}};
  const venue={name:"Elokuvateatteri",city:"Helsinki"};
  const film={title:"Esimerkkielokuva"};
  if(kind==="bingo-event-fulfilled")return {statement:"USA:n ja EU:n välinen kauppasota pahenee",fulfillment:{occurred_at_display:"2.1.2027 klo 12:34",occurred_at_precision:"estimated",sources:[{title:"Testilähde – esimerkkilinkki",url:"https://example.com/testilähde"}]}};
  if(kind==="tv-broadcast-created")return {programs:[{title:"Esimerkkisarja",program:{tmdb_url:"https://www.themoviedb.org/tv/12345",imdb_url:"https://www.imdb.com/title/tt1234567/"},episodes:[{channel:{name:"Yle TV1"},broadcast:{date:"2.1.2027",time:"18:00",episode:"Kausi 1, jakso 1",urls:{broadcast:"https://example.com/ohjelma"}}},{service:{name:"Yle Areena"},streaming:{episode:"Kausi 1, jakso 2",available_from_display:"3.1.2027 klo 18:00",available_until_display:"2.2.2027 klo 18:00",urls:{program:"https://areena.yle.fi/esimerkki"}}}]}]};
  if(kind==="movie-first-screening"||kind==="screening-cancelled"||kind==="screening-unconfirmed")return {film,screening,venue};
  if(kind==="screening-created")return {movies:[{title:film.title,cities:[{name:"Helsinki",screenings:[{date:screening.date,time:screening.time,room:screening.room,venue_name:venue.name,city:venue.city}]}]}]};
  return {title:"Esimerkki-ilmoitus",link:"https://example.com",topic_id:"esimerkkiaihe",task_type_id:"news-report",film,screening,venue};
}
function updateTemplatePreview(){
  if(!templatePreview||!templateSource)return;
  templatePreview.textContent=renderTemplate(templateSource.value,sampleTemplateContext(templateKind.value))||"(Tyhjä ilmoitus)";
}
async function loadTemplates(){
  const data=await window.AiheseurainAccount.request("/v1/notifications/templates");
  notificationTemplates=data.templates||{};
  notificationTemplateDefaults=data.defaults||{};
  const previousKind=templateKind.value;
  const labels={"bingo-event-fulfilled":"Havaittu uusi tapahtuma","publication-created":"Uusi julkaisu","tv-broadcast-created":"Uusi TV-esitys","screening-created":"Uusi näytös","movie-first-screening":"Uuden elokuvan ensimmäinen näytös","screening-cancelled":"Näytös peruttu","screening-unconfirmed":"Näytös muuttui vahvistamattomaksi"};
  const eventTypes=data.event_types||{};
  const ids=new Set([...Object.keys(notificationTemplateDefaults),...Object.keys(notificationTemplates)]);
  kinds=Array.from(ids,id=>{
    const label=String(eventTypes[id]?.label||labels[id]||id);
    return [id,label.charAt(0).toLocaleUpperCase("fi-FI")+label.slice(1)];
  });
  templateKind.replaceChildren(...kinds.map(([id,label])=>{const option=document.createElement("option");option.value=id;option.textContent=label;return option}));
  if(kinds.some(([id])=>id===previousKind))templateKind.value=previousKind;
  templateSource.value=notificationTemplates[templateKind.value]||"";
  updateTemplatePreview();
}

function select(options,value){
  const element=document.createElement("select");
  for(const [id,label] of options){const option=document.createElement("option");option.value=id;option.textContent=label;element.append(option)}
  element.value=value;return element;
}
function topicLabel(topicId){
  return String(topicLabels[topicId]||topics.find(t=>t.topic_id===topicId)?.name||topicId||"");
}
function topicChoices(value){
  const sortedTopics=[...topics].sort((a,b)=>String(a.topic_id||"").localeCompare(String(b.topic_id||""),"fi"));
  const choices=[["","Kaikki aiheet"],...sortedTopics.map(topic=>[topic.topic_id,topicLabel(topic.topic_id)])];
  if(value&&!choices.some(item=>item[0]===value))choices.push([value,topicLabel(value)+" (ei nykyisessä aiheluettelossa)"]);
  const field=document.createElement("label");field.className="notification-field notification-topic-field";
  const caption=document.createElement("span");caption.textContent="Aihe";
  const control=select(choices,value||"");control.setAttribute("aria-label","Aihe");
  field.append(caption,control);return field;
}
function editor(rule={}){
  const form=document.createElement("form");form.className="notification-rule-form";
  const fieldset=document.createElement("fieldset");const legend=document.createElement("legend");
  legend.textContent=rule.id?"Ilmoitussääntö "+rule.id:"Uusi ilmoitussääntö";fieldset.append(legend);
  const kind=select(kinds,rule.event_type||kinds[0]?.[0]||"");
  const webhookOptions=webhookIdentifiers.map(id=>[id,id]);
  const currentChannel=(rule.channel||"").replace(/^discord:/,"");
  if(currentChannel&&!webhookOptions.some(option=>option[0]===currentChannel))webhookOptions.push([currentChannel,currentChannel+" (ei enää asetuksissa)"]);
  const defaultChannel=rule.id?(webhookOptions.some(option=>option[0]===currentChannel)?currentChannel:(webhookOptions[0]?.[0]||"")):(webhookOptions.some(option=>option[0]==="testi")?"testi":(webhookOptions[0]?.[0]||""));
  const channel=select(webhookOptions,defaultChannel);
  channel.required=true;
  const enabled=document.createElement("input");enabled.type="checkbox";enabled.checked=rule.enabled===undefined||Boolean(Number(rule.enabled));
  function cutoffField(caption,value){
    const field=document.createElement("div");field.className="notification-field";
    const label=document.createElement("label");label.textContent=caption;
    const input=document.createElement("input");input.type="datetime-local";input.value=value||"";
    label.append(input);
    const clear=document.createElement("button");clear.type="button";clear.className="notification-delete-button";clear.textContent="Tyhjennä";clear.setAttribute("aria-label","Tyhjennä: "+caption);
    clear.addEventListener("click",()=>{input.value="";input.focus()});
    field.append(label,clear);return field;
  }
  const screeningCutoff=cutoffField("Näytöksen järjestämisaika alkaen",rule.screening_after||"");
  const publicationCutoff=cutoffField("Julkaisuaika alkaen",rule.publication_after||"");
  const topicField=topicChoices(rule.topic_id||"");
  const monitorField=document.createElement("label");monitorField.className="notification-field";
  const monitorCaption=document.createElement("span");monitorCaption.textContent="Seurantatunniste (tyhjä = kaikki seurannat)";
  const monitorInput=document.createElement("input");monitorInput.type="text";monitorInput.value=rule.monitor_id||"";monitorInput.maxLength=80;monitorInput.pattern="[a-z0-9]+([_-][a-z0-9]+)*";monitorInput.placeholder="uutiset-eurooppa";monitorInput.setAttribute("aria-label","Seurantatunniste");
  monitorField.append(monitorCaption,monitorInput);
  fieldset.append(topicField,monitorField,screeningCutoff,publicationCutoff);
  function updateCutoffs(){
    screeningCutoff.hidden=!["screening-created","movie-first-screening","screening-cancelled","screening-unconfirmed"].includes(kind.value);
    publicationCutoff.hidden=kind.value!=="publication-created";
    screeningCutoff.style.display=screeningCutoff.hidden?"none":"";
    publicationCutoff.style.display=publicationCutoff.hidden?"none":"";
  }
  kind.addEventListener("change",updateCutoffs);
  updateCutoffs();
  for(const [name,control] of [["Tapahtuma",kind],["Discord-webhookin tunnus",channel]]){
    const label=document.createElement("label");label.className="notification-field";label.append(document.createTextNode(name),control);fieldset.append(label);
  }
  const enabledLabel=document.createElement("label");enabledLabel.className="notification-enabled";enabledLabel.append(enabled,document.createTextNode("Käytössä"));fieldset.append(enabledLabel);
  const actions=document.createElement("div");actions.className="notification-actions";
  const remove=document.createElement("button");remove.type="button";remove.className="notification-delete-button";remove.textContent="Poista";
  remove.addEventListener("click",async()=>{
    if(!rule.id){form.remove();return}
    if(!window.confirm("Poistetaanko ilmoitussääntö "+rule.id+"?"))return;
    remove.disabled=true;
    try{
      await window.AiheseurainAccount.request("/v1/notifications/rules",{method:"POST",csrf:true,body:{action:"delete",id:Number(rule.id)}});
      await loadRules();status.textContent="Ilmoitussääntö poistettu.";
    }catch(error){status.textContent="Poistaminen epäonnistui: "+error.message;remove.disabled=false}
  });
  actions.append(remove);
  const save=document.createElement("button");save.type="submit";save.className="content-refresh-button";save.textContent="Tallenna";actions.append(save);
  form.append(fieldset,actions);
  form.addEventListener("submit",async event=>{
    event.preventDefault();save.disabled=true;
    try{
      const selected=topicField.querySelector("select");
      await window.AiheseurainAccount.request("/v1/notifications/rules",{method:"POST",csrf:true,body:{id:rule.id?Number(rule.id):null,event_type:kind.value,channel:"discord:"+channel.value,topic_id:selected?.value||null,monitor_id:monitorInput.value.trim()||null,enabled:enabled.checked,publication_after:publicationCutoff.querySelector('input').value||null,screening_after:screeningCutoff.querySelector('input').value||null}});
      await loadRules();status.textContent="Sääntö tallennettu.";
    }catch(error){status.textContent="Tallennus epäonnistui: "+error.message}
    finally{save.disabled=false}
  });
  list.append(form);
  return form;
}
async function loadRules(){
  const data=await window.AiheseurainAccount.request("/v1/notifications/rules");
  list.replaceChildren();for(const rule of data.rules||[])editor(rule);
}
async function initialize(){
  try{
    const account=window.AiheseurainAccount;
    if(!account)return;
    const user=await account.initialize();
    if(!account.hasPermission("system.manage")){
      accessError.hidden=false;accessError.textContent="Ilmoitussääntöjen hallintaan tarvitaan ylläpitäjän oikeudet.";return;
    }
    const webhookData=await account.request("/v1/notifications/webhooks");
    webhookIdentifiers=Array.isArray(webhookData.webhooks)?webhookData.webhooks:[];
    if(!webhookIdentifiers.length)throw new Error("Asetustiedostossa ei ole määritelty Discord-webhookeja.");
    const topicResponse=await fetch("../../api/?r="+encodeURIComponent("/v1/valvomo/data")+"&name=topics",{cache:"no-store"});if(!topicResponse.ok)throw new Error("Aiheiden lataus epäonnistui (HTTP "+topicResponse.status+").");const topicData=await topicResponse.json();topics=Array.isArray(topicData.topics)?topicData.topics:[];try{const labelsResponse=await fetch("../../api/?r="+encodeURIComponent("/v1/topics/labels"),{cache:"no-store"});if(labelsResponse.ok)topicLabels=await labelsResponse.json()}catch{}
    section.hidden=false;
    await loadTemplates();
    await loadRules();
    await loadQueue();
  }catch(error){accessError.hidden=false;accessError.textContent="Ilmoitusten lataus epäonnistui: "+error.message}
}
addButton.addEventListener("click",()=>{
  const form=editor();
  form.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth",block:"start"});
});
window.addEventListener("aiheseurain:account-change",()=>{const account=window.AiheseurainAccount;if(account?.hasPermission("system.manage")){loadTemplates().then(loadRules).catch(error=>status.textContent=error.message);loadQueue().catch(error=>status.textContent="Ilmoitusten lataus epäonnistui: "+error.message)}else{list.replaceChildren();queueList.replaceChildren();section.hidden=true;accessError.hidden=false;accessError.textContent="Ilmoitusten hallintaan tarvitaan ylläpitäjän oikeudet."}});
initialize();

const queueList=document.querySelector("#notification-outgoing");
const sentList=document.querySelector("#notification-sent");
const resetQueue=document.querySelector("#notification-reset");
const refreshQueue=document.querySelector("#notification-queue-refresh");

async function loadQueue(){
  const data=await window.AiheseurainAccount.request("/v1/notifications/messages");
  queueList.replaceChildren();
  sentList.replaceChildren();
  const rows=data.messages||[];
  const outgoing=rows.filter(item=>item.status!=="sent");
  const sent=rows.filter(item=>item.status==="sent");
  function renderMessages(target,items,emptyText){
    if(!items.length){target.textContent=emptyText;return}
    for(const item of items){
      const details=document.createElement("details");
      details.className="notification-message";
      const summary=document.createElement("summary");
      const labels={pending:"Jonossa",test:"Testiesikatselu",failed:"Epäonnistunut"};
      const channel=String(item.channel||"").replace(/^discord:/,"");
      const when=item.sent_at||item.created_at||"";
      summary.textContent=[labels[item.status]||item.status,when,channel,item.topic_id?topicLabel(item.topic_id):"Kaikki aiheet",item.event_count+" tapahtumaa"].filter(Boolean).join(" · ");
      const metadata=document.createElement("p");
      metadata.className="muted";
      metadata.textContent="Tapahtumatyyppi: "+(kinds.find(([id])=>id===item.event_type)?.[1]||item.event_type||"")+" · Yrityksiä: "+(item.attempts||0);
      const body=document.createElement("pre");
      body.className="notification-message-content";
      body.textContent=item.content||"(Tyhjä viesti)";
      details.append(summary,metadata,body);
      if(["sent","failed","test"].includes(item.status)){
        const retry=document.createElement("button");
        retry.type="button";retry.className="notification-delete-button";retry.textContent="Poista ja lähetä uudelleen";
        retry.addEventListener("click",async()=>{
          if(!window.confirm("Poistetaanko viesti "+item.id+" lähetyshistoriasta ja palautetaanko sen tapahtumat jonoon? Viesti voidaan lähettää uudelleen Discordiin."))return;
          retry.disabled=true;
          try{
            const result=await window.AiheseurainAccount.request("/v1/notifications/messages/retry",{method:"POST",csrf:true,body:{id:Number(item.id)}});
            await loadQueue();status.textContent="Viesti palautettu jonoon. Tapahtumia: "+result.retried+".";
          }catch(error){status.textContent="Uudelleenyritys epäonnistui: "+error.message;retry.disabled=false}
        });
        details.append(retry);
      }
      target.append(details);
    }
  }
  renderMessages(queueList,outgoing,"Ei lähteviä viestejä.");
  renderMessages(sentList,sent,"Ei vielä lähetettyjä viestejä.");
  for(const [target,count,label] of [[queueList,outgoing.length,"Lähtevät viestit"],[sentList,sent.length,"Lähetetyt viestit"]]){
    let counter=target.previousElementSibling;
    if(!counter||!counter.classList.contains("notification-message-count")){
      counter=document.createElement("p");counter.className="muted notification-message-count";target.before(counter);
    }
    counter.textContent=label+": "+count;
  }
}
refreshQueue.addEventListener("click",()=>loadQueue().catch(e=>status.textContent="Lataus epäonnistui: "+e.message));

templateKind.addEventListener("change",()=>{templateSource.value=notificationTemplates[templateKind.value]||"";updateTemplatePreview()});
templateSource.addEventListener("input",updateTemplatePreview);
templateSave.addEventListener("click",async()=>{
  templateSave.disabled=true;
  try{
    await window.AiheseurainAccount.request("/v1/notifications/templates",{method:"POST",csrf:true,body:{event_type:templateKind.value,template:templateSource.value}});
    await loadTemplates();
    status.textContent="Ilmoituspohja tallennettu ja tallennus varmistettu.";
  }catch(error){status.textContent="Pohjan tallennus epäonnistui: "+error.message}
  finally{templateSave.disabled=false}
});
templateReset.addEventListener("click",()=>{
  templateSource.value=notificationTemplateDefaults[templateKind.value]||"";
  updateTemplatePreview();
});
resetQueue.addEventListener("click",async()=>{
  if(!window.confirm("Nollataanko jono ja havaintohistoria? Lähetetyt viestit säilytetään. Testitiedostot poistetaan."))return;
  resetQueue.disabled=true;
  try{
    const result=await window.AiheseurainAccount.request("/v1/notifications/queue/reset",{method:"POST",csrf:true,body:{}});
    await loadQueue();status.textContent="Jono ja havaintohistoria nollattu. Poistettuja ilmoituksia: "+result.deleted+", havaintoja: "+(result.seen_deleted??0)+", testitiedostoja: "+result.test_files_deleted+"."+(result.test_files_failed?" Testitiedostojen poisto epäonnistui: "+result.test_files_failed+".":"");
  }catch(e){status.textContent="Jonon nollaus epäonnistui: "+e.message}
  finally{resetQueue.disabled=false}
});

