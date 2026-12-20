import { api } from "./api.js?v=__ASSET_VERSION__";

const metricsElement=document.querySelector("#metrics"),tasksBody=document.querySelector("#tasks-body"),topicFilter=document.querySelector("#topic-filter"),taskCount=document.querySelector("#task-count"),updatedAt=document.querySelector("#updated-at"),errorMessage=document.querySelector("#error-message"),detailSection=document.querySelector("#task-detail"),detailContent=document.querySelector("#detail-content"),refreshButton=document.querySelector("#refresh-button");
let allTasks=[];
let loading=false;
function formatDate(value){if(!value)return "—";const date=new Date(value);if(Number.isNaN(date.getTime()))return value;return new Intl.DateTimeFormat("fi-FI",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Helsinki"}).format(date)}
function addMetric(label,value){const card=document.createElement("article");card.className="metric";const name=document.createElement("p");name.className="metric-label";name.textContent=label;const number=document.createElement("p");number.className="metric-value";number.textContent=String(value??0);card.append(name,number);metricsElement.append(card)}
function renderOverview(data){metricsElement.replaceChildren();addMetric("Tehtäviä",data.task_count);addMetric("Valmistuneita",data.completed_count);addMetric("Raportteja",data.report_count);addMetric("Ei raporttia",data.no_report_count);addMetric("Aiheita",data.topic_count);addMetric("Keskeneräisiä",data.incomplete_count);addMetric("Epäonnistuneita",data.failed_count);updatedAt.textContent=`Tiedot päivitetty ${formatDate(data.generated_at)}`}
function populateTopics(topics){const selected=topicFilter.value;topicFilter.replaceChildren();const allOption=document.createElement("option");allOption.value="";allOption.textContent="Kaikki aiheet";topicFilter.append(allOption);for(const topic of topics){const option=document.createElement("option");option.value=topic.topic_id;option.textContent=topic.topic_id;topicFilter.append(option)}topicFilter.value=topics.some(topic=>topic.topic_id===selected)?selected:""}
function statusLabel(task){if(task.status==="failed")return["Epäonnistunut","status-failed"];if(task.status!=="completed")return["Kesken","status-warn"];if(task.result==="report")return["Raportti valmis","status-ok"];if(task.result==="no-report")return["Ei raporttia","status"];return["Tulos tuntematon","status-warn"]}
function renderTasks(){const selectedTopic=topicFilter.value,visible=allTasks.filter(task=>!selectedTopic||task.topic_id===selectedTopic);tasksBody.replaceChildren();if(!visible.length){const row=document.createElement("tr"),cell=document.createElement("td");cell.colSpan=5;cell.textContent="Ei tehtäviä valitulla rajauksella.";row.append(cell);tasksBody.append(row)}for(const task of visible){const row=document.createElement("tr"),topicCell=document.createElement("td"),topicButton=document.createElement("button");topicButton.className="task-link";topicButton.type="button";topicButton.textContent=task.topic_id||"Tuntematon aihe";topicButton.addEventListener("click",()=>showTask(task));topicCell.append(topicButton);const typeCell=document.createElement("td");typeCell.textContent=task.task_type_id||"—";const dateCell=document.createElement("td");dateCell.textContent=formatDate(task.published_at||task.period_end||task.period_start);const resultCell=document.createElement("td");resultCell.textContent=task.result==="report"?"Raportti":task.result==="no-report"?"Ei raporttia":task.result==="failed"?"Epäonnistui":"Tuntematon";const statusCell=document.createElement("td"),[label,className]=statusLabel(task),badge=document.createElement("span");badge.className=className;badge.textContent=label;statusCell.append(badge);row.append(topicCell,typeCell,dateCell,resultCell,statusCell);tasksBody.append(row)}taskCount.textContent=`Näytetään ${visible.length} / ${allTasks.length} tehtävää.`}
function showTask(task){detailSection.hidden=false;detailContent.replaceChildren();const values=[["Tehtävätunniste",task.task_id],["Aihe",task.topic_id],["Tehtävätyyppi",task.task_type_id],["Tila",task.status],["Tulos",task.result],["Ajanjakso alkaa",task.period_start],["Ajanjakso päättyy",task.period_end],["Julkaisuaika",task.pubDate||task.published_at],["GUID",task.guid],["Arkistopolku",task.archive_path],["Näytöksiä",task.screening_count],["Epäonnistumisen syy",task.failure_reason],["Odotettu tehtävätunniste",task.expected_task_id],["Epäonnistumisaika",task.failed_at]];for(const [label,value] of values){const wrapper=document.createElement("div"),term=document.createElement("dt"),description=document.createElement("dd");term.textContent=label;description.textContent=value===null||value===undefined||value===""?"—":String(value);wrapper.append(term,description);detailContent.append(wrapper)}if(task.result==="report"&&task.guid&&task.topic_id&&task.task_type_id){const wrapper=document.createElement("div"),term=document.createElement("dt"),description=document.createElement("dd"),link=document.createElement("a"),params=new URLSearchParams({topic:task.topic_id,type:task.task_type_id,guid:String(task.guid)});term.textContent="Raportti";link.href="https://aiheseurain.mikko.click/lukija/?"+params.toString();link.textContent="Avaa raportti Lukijassa";description.append(link);wrapper.append(term,description);detailContent.append(wrapper)}detailSection.scrollIntoView({behavior:"smooth",block:"start"})}
async function start(){if(loading)return;loading=true;refreshButton.disabled=true;refreshButton.setAttribute("aria-busy","true");errorMessage.hidden=true;errorMessage.textContent="";updatedAt.textContent="Päivitetään tietoja…";metricsElement.setAttribute("aria-busy","true");tasksBody.setAttribute("aria-busy","true");try{const[overview,tasksData,topicsData]=await Promise.all([api.getOverview(),api.getTasks(),api.getTopics()]);renderOverview(overview);allTasks=Array.isArray(tasksData.tasks)?tasksData.tasks:[];populateTopics(Array.isArray(topicsData.topics)?topicsData.topics:[]);renderTasks()}catch(error){errorMessage.hidden=false;errorMessage.textContent=error instanceof Error?error.message:"Tietojen latauksessa tapahtui virhe.";updatedAt.textContent="Tietojen päivitys epäonnistui";metricsElement.replaceChildren();tasksBody.replaceChildren();const row=document.createElement("tr"),cell=document.createElement("td");cell.colSpan=5;cell.textContent="Tehtäviä ei voitu ladata.";row.append(cell);tasksBody.append(row)}finally{loading=false;refreshButton.disabled=false;refreshButton.removeAttribute("aria-busy");metricsElement.removeAttribute("aria-busy");tasksBody.removeAttribute("aria-busy")}}
topicFilter.addEventListener("change",renderTasks);refreshButton.addEventListener("click",start);start();

/* Shared notification rules, managed by administrators. */
const notificationSection=document.querySelector("#notification-settings");
const notificationList=document.querySelector("#notification-rules");
const notificationStatus=document.querySelector("#notification-status");
const notificationKinds=[["publication-created","Uusi julkaisu"],["screening-created","Uusi näytös"],["movie-first-screening","Uuden elokuvan ensimmäinen näytös"]];
function notificationSelect(options,value){
  const select=document.createElement("select");
  for(const [id,label] of options){const option=document.createElement("option");option.value=id;option.textContent=label;select.append(option)}
  select.value=value;return select;
}
function notificationEditor(rule={}){
  const form=document.createElement("form"), fields=document.createElement("fieldset"), legend=document.createElement("legend");
  legend.textContent=rule.id?"Ilmoitussääntö "+rule.id:"Uusi ilmoitussääntö";fields.append(legend);
  const kind=notificationSelect(notificationKinds,rule.event_type||"publication-created");
  const channel=document.createElement("input");channel.type="text";channel.required=true;channel.pattern="[a-z0-9_-]{1,64}";channel.placeholder="esim. elokuvat";channel.value=(rule.channel||"discord:").replace(/^discord:/,"");
  const topic=document.createElement("input");topic.type="text";topic.value=rule.topic_id||"";topic.placeholder="Kaikki aiheet";topic.pattern="[a-z0-9_-]+";
  const enabled=document.createElement("input");enabled.type="checkbox";enabled.checked=rule.enabled===undefined||Boolean(Number(rule.enabled));
  for(const [name,control] of [["Tapahtuma",kind],["Aihe (tyhjä = kaikki)",topic],["Discord-webhookin tunnus",channel],["Käytössä",enabled]]){
    const label=document.createElement("label");label.append(document.createTextNode(name+" "),control);fields.append(label);
  }
  const save=document.createElement("button");save.type="submit";save.textContent="Tallenna";fields.append(save);form.append(fields);
  form.addEventListener("submit",async e=>{e.preventDefault();save.disabled=true;try{
    await window.AiheseurainAccount.request("/v1/notifications/rules",{method:"POST",csrf:true,body:{id:rule.id?Number(rule.id):null,event_type:kind.value,channel:"discord:"+channel.value.trim(),topic_id:topic.value.trim()||null,enabled:enabled.checked}});
    await loadNotificationRules();notificationStatus.textContent="Sääntö tallennettu.";
  }catch(error){notificationStatus.textContent="Tallennus epäonnistui: "+error.message}finally{save.disabled=false}});
  notificationList.append(form);
}
async function loadNotificationRules(){
  const data=await window.AiheseurainAccount.request("/v1/notifications/rules");
  notificationList.replaceChildren();for(const rule of data.rules||[])notificationEditor(rule);
}
async function updateNotificationAccess(){
  const account=window.AiheseurainAccount;if(!account)return;
  const allowed=account.hasPermission("system.manage");notificationSection.hidden=!allowed;
  if(allowed){try{await loadNotificationRules()}catch(error){notificationStatus.textContent="Ilmoitusten lataus epäonnistui: "+error.message}}
  else notificationList.replaceChildren();
}
document.querySelector("#notification-add").addEventListener("click",()=>notificationEditor());
window.addEventListener("aiheseurain:account-change",updateNotificationAccess);
if(window.AiheseurainAccount)window.AiheseurainAccount.initialize().then(updateNotificationAccess).catch(()=>{});
