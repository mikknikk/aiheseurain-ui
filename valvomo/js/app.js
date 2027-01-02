import { api } from "./api.js?v=__ASSET_VERSION__";

const metricsElement=document.querySelector("#metrics"),tasksBody=document.querySelector("#tasks-body"),topicFilterList=document.querySelector("#topic-filter-list"),topicFilterDisclosure=document.querySelector("#topic-filter-disclosure"),topicFilterSummary=document.querySelector("#topic-filter-summary"),taskCount=document.querySelector("#task-count"),updatedAt=document.querySelector("#updated-at"),errorMessage=document.querySelector("#error-message"),detailSection=document.querySelector("#task-detail"),detailContent=document.querySelector("#detail-content"),refreshButton=document.querySelector("#refresh-button");
let allTasks=[];let displayLabels={topics:{},taskTypes:{}};
const typeFilter=document.querySelector("#task-type-filter"),typeDisclosure=document.querySelector("#type-filter-disclosure"),typeSummary=document.querySelector("#type-filter-summary");
const initialParams=new URLSearchParams(location.search);
let selectedTopic=initialParams.get("topic")||"";
let selectedType=initialParams.get("type")||"";
let selectedMonitor=initialParams.get("monitor")||"";
const monitorFilter=document.querySelector("#monitor-filter"),monitorDisclosure=document.querySelector("#monitor-filter-disclosure"),monitorSummary=document.querySelector("#monitor-filter-summary");
function syncFilters(){const url=new URL(location.href);for(const [key,value] of [["topic",selectedTopic],["type",selectedType],["monitor",selectedMonitor]]){if(value)url.searchParams.set(key,value);else url.searchParams.delete(key)}history.replaceState(null,"",url);}
function populateTypes(){const types=[...new Set(allTasks.map(t=>t.task_type_id).filter(Boolean))].sort();if(selectedType&&!types.includes(selectedType))types.push(selectedType);typeFilter.replaceChildren();for(const id of ["",...types]){const button=document.createElement("button");button.type="button";button.className="topic-filter-option";button.dataset.type=id;button.textContent=id?(displayLabels.taskTypes[id]||id):"Kaikki tehtävätyypit";button.setAttribute("aria-pressed",String(id===selectedType));button.addEventListener("click",()=>{selectedType=id;typeSummary.textContent="Tehtävätyyppi: "+(id?(displayLabels.taskTypes[id]||id):"Kaikki tehtävätyypit");typeFilter.querySelectorAll("button").forEach(item=>item.setAttribute("aria-pressed",String(item.dataset.type===selectedType)));typeDisclosure.open=false;syncFilters();renderTasks()});typeFilter.append(button)}typeSummary.textContent="Tehtävätyyppi: "+(selectedType?(displayLabels.taskTypes[selectedType]||selectedType):"Kaikki tehtävätyypit");}
let loading=false;
function formatDate(value){if(!value)return "—";const date=new Date(value);if(Number.isNaN(date.getTime()))return value;return new Intl.DateTimeFormat("fi-FI",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Helsinki"}).format(date)}
function addMetric(label,value){const card=document.createElement("article");card.className="metric";const name=document.createElement("p");name.className="metric-label";name.textContent=label;const number=document.createElement("p");number.className="metric-value";number.textContent=String(value??0);card.append(name,number);metricsElement.append(card)}
function renderOverview(data){metricsElement.replaceChildren();addMetric("Tehtäviä",data.task_count);addMetric("Valmistuneita",data.completed_count);addMetric("Raportteja",data.report_count);addMetric("Ei raporttia",data.no_report_count);addMetric("Aiheita",data.topic_count);addMetric("Keskeneräisiä",data.incomplete_count);addMetric("Epäonnistuneita",data.failed_count);updatedAt.textContent=`Tiedot päivitetty ${formatDate(data.generated_at)}`}
function populateTopics(topics){topicFilterList.replaceChildren();const choices=[{topic_id:"",label:"Kaikki aiheet"},...topics.map(topic=>({topic_id:topic.topic_id,label:displayLabels.topics[topic.topic_id]||topic.topic_id}))];if(!choices.some(topic=>topic.topic_id===selectedTopic))selectedTopic="";for(const topic of choices){const button=document.createElement("button");button.type="button";button.className="topic-filter-option";button.dataset.topic=topic.topic_id;button.textContent=topic.label;button.setAttribute("aria-pressed",String(topic.topic_id===selectedTopic));button.addEventListener("click",()=>{selectedTopic=topic.topic_id;topicFilterSummary.textContent="Aihe: "+topic.label;topicFilterList.querySelectorAll("button").forEach(item=>item.setAttribute("aria-pressed",String(item.dataset.topic===selectedTopic)));topicFilterDisclosure.open=false;syncFilters();renderTasks()});topicFilterList.append(button)}topicFilterSummary.textContent="Aihe: "+(choices.find(topic=>topic.topic_id===selectedTopic)?.label||"Kaikki aiheet")}
function populateMonitors(){const ids=[...new Set(allTasks.map(t=>t.monitor_id).filter(Boolean))].sort();if(selectedMonitor&&!ids.includes(selectedMonitor))ids.push(selectedMonitor);monitorFilter.replaceChildren();for(const id of ["",...ids]){const button=document.createElement("button");button.type="button";button.className="topic-filter-option";button.dataset.monitor=id;button.textContent=id||"Kaikki seurannat";button.setAttribute("aria-pressed",String(id===selectedMonitor));button.addEventListener("click",()=>{selectedMonitor=id;monitorSummary.textContent="Seuranta: "+(id||"Kaikki seurannat");monitorFilter.querySelectorAll("button").forEach(item=>item.setAttribute("aria-pressed",String(item.dataset.monitor===selectedMonitor)));monitorDisclosure.open=false;syncFilters();renderTasks()});monitorFilter.append(button)}monitorSummary.textContent="Seuranta: "+(selectedMonitor||"Kaikki seurannat");}
function statusLabel(task){if(task.status==="failed")return["Epäonnistunut","status-failed"];if(task.status!=="completed")return["Kesken","status-warn"];if(task.result==="report")return["Raportti valmis","status-ok"];if(task.result==="no-report")return["Ei raporttia","status"];return["Tulos tuntematon","status-warn"]}
function renderTasks(){const visible=allTasks.filter(task=>(!selectedTopic||task.topic_id===selectedTopic)&&(!selectedType||task.task_type_id===selectedType)&&(!selectedMonitor||task.monitor_id===selectedMonitor));tasksBody.replaceChildren();if(!visible.length){const row=document.createElement("tr"),cell=document.createElement("td");cell.colSpan=6;cell.textContent="Ei tehtäviä valitulla rajauksella.";row.append(cell);tasksBody.append(row)}for(const task of visible){const row=document.createElement("tr"),topicCell=document.createElement("td"),monitorCell=document.createElement("td"),topicButton=document.createElement("button");topicButton.className="task-link";topicButton.type="button";topicButton.textContent=displayLabels.topics[task.topic_id]||task.topic_id||"Tuntematon aihe";topicButton.addEventListener("click",()=>showTask(task));topicCell.append(topicButton);monitorCell.textContent=task.monitor_id||"—";const typeCell=document.createElement("td");typeCell.textContent=displayLabels.taskTypes[task.task_type_id]||task.task_type_id||"—";const dateCell=document.createElement("td");dateCell.textContent=formatDate(task.published_at||task.period_end||task.period_start);const resultCell=document.createElement("td");resultCell.textContent=task.result==="report"?"Raportti":task.result==="no-report"?"Ei raporttia":task.result==="failed"?"Epäonnistui":"Tuntematon";const statusCell=document.createElement("td"),[label,className]=statusLabel(task),badge=document.createElement("span");badge.className=className;badge.textContent=label;statusCell.append(badge);row.append(topicCell,monitorCell,typeCell,dateCell,resultCell,statusCell);tasksBody.append(row)}taskCount.textContent=`Näytetään ${visible.length} / ${allTasks.length} tehtävää.`}
function showTask(task){detailSection.hidden=false;detailContent.replaceChildren();const values=[["Seurantatunniste",task.monitor_id],["Tehtävätunniste",task.task_id],["Aihe",displayLabels.topics[task.topic_id]||task.topic_id],["Tehtävätyyppi",displayLabels.taskTypes[task.task_type_id]||task.task_type_id],["Tila",task.status],["Tulos",task.result],["Ajanjakso alkaa",task.period_start],["Ajanjakso päättyy",task.period_end],["Julkaisuaika",task.pubDate||task.published_at],["GUID",task.guid],["Arkistopolku",task.archive_path],["Näytöksiä",task.screening_count],["Epäonnistumisen syy",task.failure_reason],["Odotettu tehtävätunniste",task.expected_task_id],["Epäonnistumisaika",task.failed_at]];for(const [label,value] of values){const wrapper=document.createElement("div"),term=document.createElement("dt"),description=document.createElement("dd");term.textContent=label;description.textContent=value===null||value===undefined||value===""?"—":String(value);wrapper.append(term,description);detailContent.append(wrapper)}if(task.result==="report"&&task.guid&&task.topic_id&&task.task_type_id){const wrapper=document.createElement("div"),term=document.createElement("dt"),description=document.createElement("dd"),link=document.createElement("a"),params=new URLSearchParams({topic:task.topic_id,type:task.task_type_id,guid:String(task.guid)});if(task.monitor_id)params.set("monitor",task.monitor_id);term.textContent="Raportti";link.href="https://aiheseurain.mikko.click/lukija/?"+params.toString();link.textContent="Avaa raportti Lukijassa";description.append(link);wrapper.append(term,description);detailContent.append(wrapper)}detailSection.scrollIntoView({behavior:"smooth",block:"start"})}
async function start(){
  if(loading)return;
  loading=true;
  if(refreshButton)refreshButton.disabled=true;
  if(refreshButton)refreshButton.setAttribute("aria-busy","true");
  if(errorMessage){errorMessage.hidden=true;errorMessage.textContent="";}
  if(updatedAt&&metricsElement)updatedAt.textContent="Päivitetään tietoja…";
  metricsElement?.setAttribute("aria-busy","true");
  tasksBody?.setAttribute("aria-busy","true");
  try{
    const requests=[];
    if(metricsElement)requests.push(api.getOverview());
    if(tasksBody){requests.push(api.getTasks(),api.getTopics());}
    if(tasksBody){requests.push(fetch("../api/?r="+encodeURIComponent("/v1/topics/labels"),{cache:"no-store"}),fetch("../api/?r="+encodeURIComponent("/v1/task-types/labels"),{cache:"no-store"}));}
    const values=await Promise.all(requests);
    let i=0;
    if(metricsElement)renderOverview(values[i++]);
    if(tasksBody){
      const tasksData=values[i++],topicsData=values[i++];
      const topicLabelsResponse=values[i++],typeLabelsResponse=values[i++];
      displayLabels.topics=topicLabelsResponse.ok?await topicLabelsResponse.json():{};
      displayLabels.taskTypes=typeLabelsResponse.ok?await typeLabelsResponse.json():{};
      allTasks=Array.isArray(tasksData.tasks)?tasksData.tasks:[];
      populateTopics(Array.isArray(topicsData.topics)?topicsData.topics:[]);
      populateTypes();populateMonitors();syncFilters();renderTasks();
    }
  }catch(error){
    if(errorMessage){errorMessage.hidden=false;errorMessage.textContent=error instanceof Error?error.message:"Tietojen latauksessa tapahtui virhe.";}
    if(updatedAt)updatedAt.textContent="Tietojen päivitys epäonnistui";
    metricsElement?.replaceChildren();tasksBody?.replaceChildren();
    if(tasksBody){const row=document.createElement("tr"),cell=document.createElement("td");cell.colSpan=6;cell.textContent="Tehtäviä ei voitu ladata.";row.append(cell);tasksBody.append(row);}
  }finally{
    loading=false;
    if(refreshButton){refreshButton.disabled=false;refreshButton.removeAttribute("aria-busy");}
    metricsElement?.removeAttribute("aria-busy");tasksBody?.removeAttribute("aria-busy");
  }
}


refreshButton?.addEventListener("click",start);if(metricsElement||tasksBody)start();


// GitHub Actions overview: read-only status for the project's public repositories.
const workflowRepos = [
  ["aiheseurain", "Aiheseurain"],
  ["aiheseurain-inbox", "Saapuneet"],
  ["aiheseurain-archive", "Arkisto"],
  ["aiheseurain-publications", "Julkaisut"],
  ["aiheseurain-ui", "Käyttöliittymä"]
];
const workflowContainer = document.querySelector("#workflow-status");
const workflowSummary = document.querySelector("#workflow-summary");
function workflowState(run) {
  if (run.status !== "completed") return ["Käynnissä", "workflow-running"];
  if (run.conclusion === "success") return ["Onnistui", "workflow-success"];
  if (run.conclusion === "failure") return ["Epäonnistui", "workflow-failure"];
  if (run.conclusion === "cancelled") return ["Peruttu", "workflow-neutral"];
  if (run.conclusion === "skipped") return ["Ohitettu", "workflow-neutral"];
  return [run.conclusion || "Valmis", "workflow-neutral"];
}
function workflowDate(value) {
  if (!value) return "Aika ei tiedossa";
  return new Intl.DateTimeFormat("fi-FI", {dateStyle:"medium", timeStyle:"short", timeZone:"Europe/Helsinki"}).format(new Date(value));
}
async function loadWorkflowStatuses() {
  if(!workflowContainer||!workflowSummary)return;
  workflowSummary.textContent = "Päivitetään…";
  workflowContainer.replaceChildren();
  const results = await Promise.all(workflowRepos.map(async ([repo, label]) => {
    try {
      const response = await fetch("https://api.github.com/repos/mikknikk/" + repo + "/actions/runs?per_page=30", {
        headers: {Accept:"application/vnd.github+json"},
        cache: "no-store"
      });
      if (!response.ok) throw new Error("GitHub API HTTP " + response.status);
      const data = await response.json();
      const latest = new Map();
      for (const run of data.workflow_runs || []) {
        const previous = latest.get(run.workflow_id);
        if (!previous || new Date(run.updated_at) > new Date(previous.updated_at)) latest.set(run.workflow_id, run);
      }
      return {repo, label, runs:[...latest.values()].sort((a,b)=>a.name.localeCompare(b.name,"fi")), error:null};
    } catch (error) {
      return {repo, label, runs:[], error:error instanceof Error ? error.message : "Lataus epäonnistui"};
    }
  }));
  workflowContainer.replaceChildren();
  let failures = 0, running = 0, errors = 0;
  for (const result of results) {
    const card = document.createElement("article");
    card.className = "workflow-repo";
    const heading = document.createElement("div");
    heading.className = "workflow-repo-heading";
    const title = document.createElement("h3");
    title.textContent = result.label;
    const repoLink = document.createElement("a");
    repoLink.href = "https://github.com/mikknikk/" + result.repo + "/actions";
    repoLink.target = "_blank";
    repoLink.rel = "noopener noreferrer";
    repoLink.textContent = "Kaikki ajot ↗";
    heading.append(title, repoLink);
    card.append(heading);
    if (result.error) {
      errors++;
      const message = document.createElement("p");
      message.className = "workflow-error";
      message.textContent = "Tilaa ei voitu hakea: " + result.error;
      card.append(message);
    } else if (!result.runs.length) {
      const message = document.createElement("p");
      message.className = "muted";
      message.textContent = "Ei workflow-ajoja.";
      card.append(message);
    } else {
      const list = document.createElement("ul");
      list.className = "workflow-list";
      for (const run of result.runs) {
        const [label, stateClass] = workflowState(run);
        if (run.status !== "completed") running++;
        if (run.conclusion === "failure") failures++;
        const item = document.createElement("li");
        const line = document.createElement("div");
        line.className = "workflow-run-line";
        const name = document.createElement("a");
        name.href = run.html_url;
        name.target = "_blank";
        name.rel = "noopener noreferrer";
        name.textContent = run.name;
        const badge = document.createElement("span");
        badge.className = "workflow-badge " + stateClass;
        badge.textContent = label;
        line.append(name, badge);
        const date = document.createElement("p");
        date.className = "workflow-date";
        date.textContent = workflowDate(run.updated_at);
        item.append(line, date);
        list.append(item);
      }
      card.append(list);
    }
    workflowContainer.append(card);
  }
  const attention = failures + running + errors;
  workflowSummary.textContent = attention
    ? failures + " epäonnistunutta · " + running + " käynnissä · " + errors + " latausvirhettä"
    : "Kaikkien näkyvien workflow’iden viimeisimmät ajot kunnossa";
}
const workflowRefresh = document.querySelector("#refresh-button");
workflowRefresh?.addEventListener("click", loadWorkflowStatuses);
if(workflowContainer)loadWorkflowStatuses();
