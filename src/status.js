// Reads a public Uptime Kuma status page and summarises it for the landing page.
// Failures are silent: without fresh data the status pill simply is not shown.
const FRESH_MS = 60_000;
const MAX_AGE_MS = 10 * 60_000;
const TIMEOUT_MS = 4000;

// Our resource name (lower case) -> Kuma monitor names. Resources without an
// entry (MORTAR) have no monitor and show no dot.
export const monitorsByResource = {
  coconut: ["COCONUT"],
  lotus: ["Lotus"],
  decimer: ["DECIMER.ai"],
  watermelon: ["Watermelon"],
  sugar: ["Sugar Removal Utility"],
  naples: ["Naples"],
  "cheminformatics api": ["Cheminformatics Microservice - Public API"],
  "cheminformatics app": ["Cheminformatics App"],
  chemaudit: ["Chem Audit"],
  marcus: ["Marcus", "Marcus-API"],
  nmrxiv: ["nmrXiv - https://nmrxiv.org"],
  orthonym: ["Orthonym"],
  sherlock: ["Sherlock"],
  nmrkit: ["NMRKIT-PROD"],
};

export function resourceStatuses(summary, resources) {
  const result = {};
  if (!summary) return result;
  for (const r of resources) {
    const names = monitorsByResource[r.name.toLowerCase()] ?? [];
    const found = names
      .map((n) => summary.monitors[n.toLowerCase()])
      .filter(Boolean);
    if (!found.length) continue;
    const state = found.some((m) => m.status === 0)
      ? "down"
      : found.some((m) => m.status === 3)
        ? "maintenance"
        : "up";
    const uptimes = found.map((m) => m.uptime).filter((u) => u != null);
    result[r.id] = {
      state,
      uptime: uptimes.length ? Math.min(...uptimes) : null,
    };
  }
  return result;
}

export function summarise(page, heartbeats) {
  const monitors = (page.publicGroupList ?? []).flatMap((g) => g.monitorList);
  let up = 0;
  let maintenance = 0;
  const down = [];
  const detail = {};
  for (const m of monitors) {
    const beats = heartbeats.heartbeatList?.[String(m.id)] ?? [];
    const status = beats.at(-1)?.status;
    if (status !== undefined)
      detail[m.name.toLowerCase()] = {
        status,
        uptime: heartbeats.uptimeList?.[`${m.id}_24`] ?? null,
      };
    if (status === 0) down.push(m.name);
    else if (status === 3) maintenance++;
    else if (status !== undefined) up++;
  }
  const total = up + maintenance + down.length;
  if (!total) return null;
  const state = down.length
    ? down.length === total
      ? "down"
      : "degraded"
    : maintenance
      ? "maintenance"
      : "ok";
  return { state, total, up, down, maintenance, monitors: detail };
}

export function createStatusMonitor(pageUrl, fetchImpl = fetch) {
  const url = new URL(pageUrl);
  const slug = url.pathname.split("/").filter(Boolean).at(-1);
  const api = `${url.origin}/api/status-page`;
  let cache = null;
  let inflight = null;

  async function getJson(endpoint) {
    const response = await fetchImpl(endpoint, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: "application/json" },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  function refresh() {
    inflight ??= Promise.all([
      getJson(`${api}/${slug}`),
      getJson(`${api}/heartbeat/${slug}`),
    ])
      .then(([page, beats]) => {
        const summary = summarise(page, beats);
        cache = summary ? { summary, at: Date.now() } : null;
      })
      .catch(() => {})
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  return {
    url: pageUrl,
    async current() {
      const age = cache ? Date.now() - cache.at : Infinity;
      if (age > FRESH_MS) {
        const pending = refresh();
        if (!cache || age > MAX_AGE_MS) await pending;
      }
      return cache && Date.now() - cache.at <= MAX_AGE_MS
        ? cache.summary
        : null;
    },
  };
}
