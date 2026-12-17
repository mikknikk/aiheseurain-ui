const DATA_BASE = "./data";

async function getJson(filename) {
  const response = await fetch(`${DATA_BASE}/${filename}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`Tietojen lataus epäonnistui (${filename}): HTTP ${response.status}`);
  return response.json();
}

export const api = {
  getOverview: () => getJson("overview.json"),
  getTasks: () => getJson("tasks.json"),
  getTopics: () => getJson("topics.json"),
};
