const DATA_BASE = "./data";

async function getJson(filename) {
  const response = await fetch(`${DATA_BASE}/${filename}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`Tietojen lataus epäonnistui (${filename}): HTTP ${response.status}`);
  return response.json();
}

async function request(route, options = {}) {
  const account = window.AiheseurainAccount;
  if (!account) throw new Error("Käyttäjätilipalvelu ei ole käytettävissä.");
  return account.request(route, options);
}

export const api = {
  getMonitors: () => request("/v1/monitors"),
  getMonitorOptions: () => request("/v1/monitor-options"),
  createMonitor: body => request("/v1/monitors", { method: "POST", body, csrf: true }),
  updateMonitor: (id, body) => request("/v1/monitors/" + encodeURIComponent(id), { method: "PUT", body, csrf: true }),
  setMonitorActive: (id, active) => request("/v1/monitors/" + encodeURIComponent(id), { method: "PATCH", body: { active }, csrf: true }),
  queueMonitorFirst: id => request("/v1/monitors/" + encodeURIComponent(id) + "/queue-first", { method: "POST", csrf: true }),
  removeMonitorFromQueue: id => request("/v1/monitors/" + encodeURIComponent(id) + "/queue-remove", { method: "POST", csrf: true }),
  getOverview: () => getJson("overview.json"),
  getTasks: () => getJson("tasks.json"),
  getTopics: () => getJson("topics.json"),
};
