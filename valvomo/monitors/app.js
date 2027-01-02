import { api } from "../js/api.js?v=__ASSET_VERSION__";

const monitorSection=document.querySelector("#monitor-management");
const accessError=document.querySelector("#monitor-page-access-error");
const monitorStatus=document.querySelector("#monitor-management-status");
const monitorBody=document.querySelector("#monitor-management-body");
const monitorForm=document.querySelector("#monitor-form");
const monitorFormHeading=document.querySelector("#monitor-form-heading");
const monitorCancel=document.querySelector("#monitor-form-cancel");
let monitorDefinitions=[];
let monitorOptions={topics:[],task_types:[],profiles:[],topic_labels:{},task_type_labels:{},profile_labels:{}};
let monitorQueuePositions={};
let currentTaskMonitorId=null;
let queueAvailable=false;
let editingMonitorId="";

function monitorError(error){
  if(error.status===503||error.message==="monitor_repository_unavailable")return "Monitor-rekisterin GitHub-yhteyttä ei ole määritetty palvelimelle.";
  if(error.status===401)return "Kirjaudu sisään hallitaksesi seurantoja.";
  if(error.status===403)return "Käyttäjätilillä ei ole seurantojen hallintaan tarvittavaa oikeutta.";
  if(error.status===409)return "Rekisteri tai tehtäväjono muuttui samanaikaisesti. Päivitä tiedot ja yritä uudelleen.";
  return error.message||"Seurannan käsittely epäonnistui.";
}

function setSelectOptions(select,values,{placeholder=null,selected=[],keepUnknown=false}={}){
  if(!select)throw new Error("Seurantalomakkeen valintakenttä puuttuu. Päivitä sivu.");
  const wanted=new Set(Array.isArray(selected)?selected:[selected]);
  const options=[...values];
  if(keepUnknown)for(const value of wanted)if(value&&!options.includes(value))options.push(value);
  select.replaceChildren();
  if(placeholder!==null){
    const option=document.createElement("option");
    option.value="";
    option.textContent=placeholder;
    select.append(option);
  }
  for(const value of options){
    const option=document.createElement("option");
    option.value=value;
    option.textContent=(monitorOptions.topic_labels[value]||monitorOptions.task_type_labels[value]||monitorOptions.profile_labels[value]||value)+(monitorOptions.topics.includes(value)||monitorOptions.task_types.includes(value)||monitorOptions.profiles.includes(value)?"":" (ei nykyisessä tunnisteluettelossa)");
    option.selected=wanted.has(value);
    select.append(option);
  }
  if(!select.multiple&&wanted.size)select.value=[...wanted][0];
}

function selectedProfileValues(){
  return [...monitorForm.querySelectorAll('input[name="profiles"]:checked')].map(input=>input.value);
}

function updateProfileSelectionCount(){
  const count=selectedProfileValues().length;
  const label=count===1?"profiili":"profiilia";
  monitorForm.querySelector("#monitor-profiles-count").textContent=count+" "+label+" valittu";
}

function populateProfileOptions(selected=[]){
  const wanted=new Set(Array.isArray(selected)?selected:[selected]);
  const values=[...monitorOptions.profiles];
  for(const value of wanted)if(value&&!values.includes(value))values.push(value);
  const container=monitorForm.querySelector("#monitor-profiles-options");
  container.replaceChildren();
  for(const value of values){
    const label=document.createElement("label");
    label.className="monitor-profile-option";
    const checkbox=document.createElement("input");
    checkbox.type="checkbox";
    checkbox.name="profiles";
    checkbox.value=value;
    checkbox.checked=wanted.has(value);
    const text=document.createElement("span");
    text.textContent=(monitorOptions.profile_labels[value]||value)+(monitorOptions.profiles.includes(value)?"":" (ei nykyisessä tunnisteluettelossa)");
    label.append(checkbox,text);
    container.append(label);
  }
  if(!values.length){
    const message=document.createElement("p");
    message.textContent="Profiileja ei saatu ladattua. Päivitä sivu ja yritä uudelleen.";
    message.setAttribute("role","alert");
    container.append(message);
  }
  updateProfileSelectionCount();
}

function populateMonitorOptionFields(monitor=null){
  setSelectOptions(monitorForm.querySelector('select[name="topic_id"]'),monitorOptions.topics,{
    placeholder:"Valitse aihe",
    selected:monitor?.topic_id||""
  });
  setSelectOptions(monitorForm.querySelector('select[name="task_type_id"]'),monitorOptions.task_types,{
    placeholder:"Valitse tehtävätyyppi",
    selected:monitor?.task_type_id||""
  });
  populateProfileOptions(monitor?.profiles||[]);
}

function toHelsinkiDateTimeInput(value){
  if(!value)return "";
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return "";
  const parts=new Intl.DateTimeFormat("en-CA",{
    timeZone:"Europe/Helsinki",year:"numeric",month:"2-digit",day:"2-digit",
    hour:"2-digit",minute:"2-digit",hourCycle:"h23"
  }).formatToParts(date);
  const fields=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  return fields.year+"-"+fields.month+"-"+fields.day+"T"+fields.hour+":"+fields.minute;
}

function helsinkiDateTimeInputToIso(value){
  if(!value)return "";
  const match=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if(!match)throw new Error("Tarkista ensimmäisen jakson alkuaika.");
  const parts=match.slice(1).map(Number);
  const [year,month,day,hour,minute]=parts;
  const targetUtc=Date.UTC(year,month-1,day,hour,minute);
  let timestamp=targetUtc;
  const formatter=new Intl.DateTimeFormat("en-CA",{
    timeZone:"Europe/Helsinki",year:"numeric",month:"2-digit",day:"2-digit",
    hour:"2-digit",minute:"2-digit",hourCycle:"h23"
  });
  let localParts;
  for(let attempt=0;attempt<4;attempt++){
    const formatted=Object.fromEntries(formatter.formatToParts(new Date(timestamp)).map(part=>[part.type,part.value]));
    localParts=[Number(formatted.year),Number(formatted.month),Number(formatted.day),Number(formatted.hour),Number(formatted.minute)];
    const representedUtc=Date.UTC(localParts[0],localParts[1]-1,localParts[2],localParts[3],localParts[4]);
    const difference=targetUtc-representedUtc;
    if(difference===0)break;
    timestamp+=difference;
  }
  if(!localParts||localParts.some((part,index)=>part!==parts[index])){
    throw new Error("Valittu kellonaika ei ole mahdollinen Suomen aikavyöhykkeellä.");
  }
  const offsetMinutes=(Date.UTC(localParts[0],localParts[1]-1,localParts[2],localParts[3],localParts[4])-timestamp)/60000;
  const sign=offsetMinutes>=0?"+":"-";
  const absolute=Math.abs(offsetMinutes);
  const offset=sign+String(Math.floor(absolute/60)).padStart(2,"0")+":"+String(absolute%60).padStart(2,"0");
  return value+offset;
}

function resetMonitorForm(){
  editingMonitorId="";
  monitorForm.reset();
  populateMonitorOptionFields();
  monitorForm.elements.monitor_id.disabled=false;
  monitorForm.elements.topic_id.disabled=false;
  monitorForm.elements.task_type_id.disabled=false;
  monitorForm.elements.initial_period_start.disabled=false;
  monitorForm.querySelector("#monitor-initial-period-clear").disabled=false;
  monitorForm.elements.active.checked=true;
  monitorFormHeading.textContent="Luo uusi seuranta";
  monitorCancel.hidden=true;
}

function editMonitor(monitor){
  editingMonitorId=monitor.monitor_id;
  populateMonitorOptionFields(monitor);
  monitorForm.elements.monitor_id.value=monitor.monitor_id;
  monitorForm.elements.display_name.value=monitor.display_name;
  monitorForm.elements.initial_period_start.value=toHelsinkiDateTimeInput(monitor.initial_period_start);
  monitorForm.elements.active.checked=Boolean(monitor.active);
  monitorForm.elements.monitor_id.disabled=true;
  monitorForm.elements.topic_id.disabled=true;
  monitorForm.elements.task_type_id.disabled=true;
  monitorForm.elements.initial_period_start.disabled=true;
  monitorForm.querySelector("#monitor-initial-period-clear").disabled=true;
  monitorFormHeading.textContent="Muokkaa seurantaa";
  monitorCancel.hidden=false;
  monitorForm.scrollIntoView({behavior:"smooth",block:"center"});
}

function renderMonitorDefinitions(){
  monitorBody.replaceChildren();
  if(!monitorDefinitions.length){
    const row=document.createElement("tr"),cell=document.createElement("td");
    cell.colSpan=7;cell.textContent="Seurantoja ei löytynyt.";row.append(cell);monitorBody.append(row);return;
  }
  for(const monitor of monitorDefinitions){
    const row=document.createElement("tr");
    for(const value of [
      monitor.display_name,monitor.monitor_id,(monitorOptions.topic_labels[monitor.topic_id]||monitor.topic_id)+" / "+(monitorOptions.task_type_labels[monitor.task_type_id]||monitor.task_type_id),
      (monitor.profiles||[]).map(id=>monitorOptions.profile_labels[id]||id).join(", ")||"—",monitor.active?"Aktiivinen":"Tauotettu",
      queueAvailable?(currentTaskMonitorId===monitor.monitor_id?"#0 (käynnissä)":(monitorQueuePositions[monitor.monitor_id]?"#"+monitorQueuePositions[monitor.monitor_id]:"Ei jonossa")):"Ei saatavilla"
    ]){
      const cell=document.createElement("td");cell.textContent=value;row.append(cell);
    }
    const actions=document.createElement("td"),edit=document.createElement("button"),toggle=document.createElement("button"),queue=document.createElement("button"),removeQueue=document.createElement("button");
    edit.type=toggle.type="button";edit.className="task-link";edit.textContent="Muokkaa";
    edit.addEventListener("click",()=>editMonitor(monitor));
    toggle.type="button";toggle.className="notification-delete-button";toggle.textContent=monitor.active?"Tauota":"Aktivoi";
    toggle.addEventListener("click",async()=>{
      toggle.disabled=true;
      try{await api.setMonitorActive(monitor.monitor_id,!monitor.active);await loadMonitorDefinitions();monitorStatus.textContent="Seurannan tila päivitetty."}
      catch(error){monitorStatus.textContent=monitorError(error)}
      finally{toggle.disabled=false}
    });
    queue.type="button";queue.className="task-link";queue.textContent="Aseta jonon kärkeen";queue.disabled=!queueAvailable;
    queue.title=queueAvailable?"Lisää tehtävä jonon kärkeen tai siirrä nykyinen tehtävä sinne":"Tehtäväjonon tietoja ei voitu hakea";
    queue.addEventListener("click",async()=>{
      queue.disabled=true;
      try{await api.queueMonitorFirst(monitor.monitor_id);await loadMonitorDefinitions();monitorStatus.textContent="Monitorin tehtävä on nyt jonon ensimmäisenä."}
      catch(error){monitorStatus.textContent=monitorError(error)}
      finally{queue.disabled=!queueAvailable}
    });
    removeQueue.type="button";removeQueue.className="notification-delete-button";
    removeQueue.textContent=monitorQueuePositions[monitor.monitor_id]?"Poista jonosta":"Ei jonossa";
    removeQueue.disabled=!queueAvailable||!monitorQueuePositions[monitor.monitor_id];
    removeQueue.title="Poistaa tehtävän task-queuesta. Ei muuta käynnissä olevaa current-task-tehtävää eikä monitorin aktiivisuustilaa.";
    removeQueue.addEventListener("click",async()=>{
      removeQueue.disabled=true;
      try{await api.removeMonitorFromQueue(monitor.monitor_id);await loadMonitorDefinitions();monitorStatus.textContent="Monitorin tehtävä poistettiin jonosta."}
      catch(error){monitorStatus.textContent=monitorError(error)}
      finally{removeQueue.disabled=!queueAvailable||!monitorQueuePositions[monitor.monitor_id]}
    });
    actions.append(edit,document.createTextNode(" "),toggle,document.createTextNode(" "),queue,document.createTextNode(" "),removeQueue);
    row.append(actions);monitorBody.append(row);
  }
}

async function loadMonitorDefinitions(){
  monitorStatus.textContent="Haetaan rekisteriä…";
  const data=await api.getMonitors();
  monitorDefinitions=Array.isArray(data.monitors)?data.monitors:[];
  monitorQueuePositions=data.queue_positions&&typeof data.queue_positions==="object"?data.queue_positions:{};
  currentTaskMonitorId=typeof data.current_task_monitor_id==="string"?data.current_task_monitor_id:null;
  queueAvailable=data.queue_available===true;
  // Include profiles already used by monitors if the options endpoint omits them.
  const knownProfiles=monitorDefinitions.flatMap(monitor=>Array.isArray(monitor.profiles)?monitor.profiles:[]);
  monitorOptions.profiles=[...new Set([...monitorOptions.profiles,...knownProfiles])].sort();
  populateProfileOptions(selectedProfileValues());
  renderMonitorDefinitions();
  monitorForm.hidden=!data.can_edit;
  monitorStatus.textContent="Rekisterissä "+monitorDefinitions.length+" seurantaa."+(data.can_edit?"":" Muokkaus edellyttää palvelimelle määritettyä GitHub-kirjoitustunnistetta.");
}

async function initMonitorManager(){
  let account;
  try{
    await window.AiheseurainAccount.initialize();
    account=window.AiheseurainAccount.getCurrentUser();
  }catch(error){
    accessError.hidden=false;accessError.textContent="Kirjautumistietojen tarkistaminen epäonnistui: "+error.message;return;
  }
  if(!account){
    accessError.hidden=false;accessError.textContent="Kirjaudu sisään hallitaksesi seurantoja.";return;
  }
  if(!window.AiheseurainAccount.hasPermission("tasks.edit")){
    accessError.hidden=false;accessError.textContent="Käyttäjätilillä ei ole seurantojen hallintaan tarvittavaa oikeutta.";return;
  }
  monitorSection.hidden=false;
  try{
    monitorOptions={...monitorOptions,...await api.getMonitorOptions()};
    for(const key of ["topics","task_types","profiles"]){
      if(!Array.isArray(monitorOptions[key]))throw new Error("Seurantalomakkeen tunnisteluettelo on virheellinen.");
    }
    populateMonitorOptionFields();
    await loadMonitorDefinitions();
  }catch(error){
    monitorForm.hidden=true;monitorStatus.textContent=monitorError(error);
    monitorBody.replaceChildren();
    const row=document.createElement("tr"),cell=document.createElement("td");
    cell.colSpan=7;cell.textContent=monitorError(error);row.append(cell);monitorBody.append(row);
  }
}

monitorForm.addEventListener("submit",async event=>{
  event.preventDefault();
  const button=monitorForm.querySelector('button[type="submit"]');
  button.disabled=true;monitorStatus.textContent="Tallennetaan…";
  const profiles=selectedProfileValues();
  const body={display_name:monitorForm.elements.display_name.value.trim(),profiles};
  try{
    if(editingMonitorId){
      await api.updateMonitor(editingMonitorId,body);
    }else{
      body.monitor_id=monitorForm.elements.monitor_id.value.trim();
      body.topic_id=monitorForm.elements.topic_id.value;
      body.task_type_id=monitorForm.elements.task_type_id.value;
      body.active=monitorForm.elements.active.checked;
      body.feed_description=monitorForm.elements.feed_description.value.trim();
      const initial=monitorForm.elements.initial_period_start.value;
      if(initial)body.initial_period_start=helsinkiDateTimeInputToIso(initial);
      await api.createMonitor(body);
    }
    resetMonitorForm();await loadMonitorDefinitions();
    monitorStatus.textContent="Seuranta tallennettu. Muutos käynnistää repositorion käyttöönoton.";
  }catch(error){monitorStatus.textContent=monitorError(error)}
  finally{button.disabled=false}
});

monitorForm.querySelector("#monitor-profiles-options").addEventListener("change",updateProfileSelectionCount);
monitorCancel.addEventListener("click",resetMonitorForm);
monitorForm.querySelector("#monitor-initial-period-clear").addEventListener("click",()=>{
  monitorForm.elements.initial_period_start.value="";
  monitorForm.elements.initial_period_start.focus();
});
window.addEventListener("aiheseurain:account-change",()=>{
  const account=window.AiheseurainAccount.getCurrentUser();
  if(account&&window.AiheseurainAccount.hasPermission("tasks.edit")){
    accessError.hidden=true;monitorSection.hidden=false;
    void loadMonitorDefinitions().catch(error=>monitorStatus.textContent=monitorError(error));
  }else{
    monitorSection.hidden=true;accessError.hidden=false;
    accessError.textContent=account?"Käyttäjätilillä ei ole seurantojen hallintaan tarvittavaa oikeutta.":"Kirjaudu sisään hallitaksesi seurantoja.";
  }
});
void initMonitorManager();
