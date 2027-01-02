const $ = s => document.querySelector(s);
const editor = $("#editor"), form = $("#topic-form"), id = $("#topic-id"), displayName = $("#display-name"), content = $("#content"), message = $("#message"), save = $("#save");
let editing = null, sha = null, busy = false, labels = {};
async function request(path, options = {}) {
  const account = window.AiheseurainAccount;
  if (!account) throw new Error("Käyttäjätilipalvelu ei ole käytettävissä.");
  return account.request("/v1/topics" + path, options);
}
function report(error) { message.textContent = error instanceof Error ? error.message : String(error); }
function close() { editor.hidden = true; editing = null; sha = null; form.reset(); id.readOnly = false; }
async function load() {
  const data = await request("");
  const list = $("#topics"); list.replaceChildren();
  const topics = Array.isArray(data.topics) ? data.topics : [];
  if (!topics.length) { list.textContent = "Ei aiheita."; return; }
  labels = await request("/labels");
  for (const topic of topics.sort((a,b) => a.topic_id.localeCompare(b.topic_id, "fi"))) {
    const row = document.createElement("p"), button = document.createElement("button");
    button.type = "button"; button.textContent = "Muokkaa: " + (labels[topic.topic_id] || topic.topic_id);
    button.addEventListener("click", async () => {
      if (busy) return;
      busy = true; message.textContent = "";
      try {
        const data = await request("/" + encodeURIComponent(topic.topic_id));
        editing = topic.topic_id; sha = data.sha; id.value = editing; id.readOnly = true;
        content.value = data.content; displayName.value = labels[topic.topic_id] || ""; $("#editor-title").textContent = "Muokkaa aihetta";
        editor.hidden = false; editor.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" }); content.focus();
      } catch (e) { report(e); } finally { busy = false; }
    });
    row.append(button);
    const label = document.createElement("span");
    label.textContent = " — " + (labels[topic.topic_id] || "Ei näyttönimeä");
    row.append(label);
    list.append(row);
  }
}
$("#new").addEventListener("click", () => {
  if (busy) return;
  close(); message.textContent = ""; $("#editor-title").textContent = "Uusi aihe";
  editor.hidden = false; id.focus();
});
$("#cancel").addEventListener("click", () => { if (!busy) { close(); message.textContent = ""; } });
form.addEventListener("submit", async event => {
  event.preventDefault(); if (busy) return;
  busy = true; save.disabled = true; message.textContent = "";
  try {
    const topic = id.value.trim();
    const name = displayName.value.trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(topic)) throw new Error("Virheellinen aiheen tunniste.");
    if (!name) throw new Error("Näyttönimi on pakollinen.");
    await request("/" + encodeURIComponent(topic), { method: "POST", csrf: true,
      body: { content: content.value, ...(editing ? { sha } : {}) } });
    try {
      await request("/labels", { method: "POST", csrf: true, body: { topic_id: topic, name } });
    } catch (labelError) {
      close(); message.textContent = "Aiheohje tallennettiin, mutta näyttönimen tallennus epäonnistui: " + (labelError.message || labelError);
      await load(); return;
    }
    close(); message.textContent = "Aihe ja näyttönimi tallennettu."; await load();
  } catch (e) { report(e); } finally { busy = false; save.disabled = false; }
});
load().catch(report);
