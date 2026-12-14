import Anthropic from "@anthropic-ai/sdk";

const CLAUDE_MODEL = "claude-opus-5-5";
// Tried in order. Free keys may lack Google Search grounding on newer models or lack access to
// older ones, so we fall back until one answers.
const GEMINI_ATTEMPTS = [
  { model: "gemini-3.5-flash-lite", search: true },
  { model: "gemini-2.5-flash-lite", search: true },
  { model: "gemini-3.5-flash-lite", search: false },
];
const PROVIDER_STORE = "mcs_provider";
const KEY_STORE = { gemini: "mcs_gemini_api_key", claude: "mcs_anthropic_api_key" };
const CACHE_STORE = "mcs_cache_v2";
const SOURCE = "Online Publication";
const YEAR = 2026;
const VARIANTS = ["Low Cost", "Average Cost", "High Cost"];

const $ = (id) => document.getElementById(id);
const form = $("search-form");
const qInput = $("q");
const statusEl = $("status");
const noteEl = $("note");
const table = $("results");
const tbody = table.querySelector("tbody");
const keyInput = $("api-key");
const keyStatus = $("key-status");
const keyHelp = $("key-help");
const providerSel = $("provider");
const liveBtn = $("live-btn");

// ---------- Settings (browser only) ----------
function provider() {
  return localStorage.getItem(PROVIDER_STORE) || "gemini";
}
function getKey(p = provider()) {
  return localStorage.getItem(KEY_STORE[p]) || "";
}
function showKeyStatus() {
  const p = provider();
  providerSel.value = p;
  const k = getKey(p);
  const name = p === "gemini" ? "Gemini" : "Claude";
  keyStatus.textContent = k
    ? `${name} key saved in this browser (ends in ...${k.slice(-4)}).`
    : `No ${name} key saved. The price list still works without one.`;
  keyInput.placeholder = p === "gemini" ? "Paste your Gemini API key (starts with AIza...)" : "Paste your Anthropic API key (sk-ant-...)";
  keyHelp.innerHTML =
    p === "gemini"
      ? 'Get a free key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>. The free tier allows a few hundred live searches a day.'
      : 'Get a key at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>. Each live search costs a few cents.';
}
providerSel.addEventListener("change", () => {
  localStorage.setItem(PROVIDER_STORE, providerSel.value);
  showKeyStatus();
});
$("save-key").addEventListener("click", () => {
  const v = keyInput.value.trim();
  if (!v) return;
  localStorage.setItem(KEY_STORE[provider()], v);
  keyInput.value = "";
  showKeyStatus();
});
$("clear-key").addEventListener("click", () => {
  localStorage.removeItem(KEY_STORE[provider()]);
  showKeyStatus();
});
showKeyStatus();

// ---------- Built-in price list (data/catalog.json) ----------
let catalog = [];
const catalogReady = fetch("data/catalog.json")
  .then((r) => (r.ok ? r.json() : []))
  .then((d) => (catalog = Array.isArray(d) ? d : []))
  .catch(() => {});

const SYNONYMS = {
  countertop: "countertop", countertops: "countertop", counter: "countertop", butcher: "butcher block",
  sheetrock: "drywall", gypsum: "drywall", wallboard: "drywall",
  romex: "nm-b wire", wire: "wire", cable: "wire",
  lumber: "lumber stud", stud: "stud", studs: "stud", "2x4": "2x4", "2x6": "2x6",
  ply: "plywood", osb: "osb", sheathing: "sheathing",
  cement: "concrete cement mortar", concrete: "concrete", quikrete: "concrete",
  shingle: "shingles", roof: "roofing roof", roofing: "roofing",
  lvp: "vinyl plank", vinyl: "vinyl", laminate: "laminate", hardwood: "hardwood",
  tile: "tile", thinset: "thinset", grout: "thinset",
  pipe: "pipe", pvc: "pvc", pex: "pex", copper: "copper", conduit: "conduit emt",
  outlet: "outlets outlet receptacle", receptacle: "outlets outlet receptacle",
  breaker: "breaker", gfci: "gfci", insulation: "insulation", batt: "batt",
  foam: "foam", paint: "paint", primer: "paint", door: "door", window: "window",
  toilet: "toilet", faucet: "faucet", heater: "heater", nails: "nails", nail: "nails",
  screws: "screws", screw: "screws", adhesive: "adhesive", caulk: "caulk",
  gravel: "gravel", rock: "gravel", stone: "gravel", mulch: "mulch", paver: "pavers",
  pavers: "pavers", deck: "deck decking", decking: "decking", fence: "fence picket",
  rebar: "rebar", mortar: "mortar", baseboard: "baseboard", trim: "baseboard moulding",
  siding: "siding", underlayment: "underlayment", wrap: "wrap", tyvek: "wrap",
};

function tokens(s) {
  return String(s || "").toLowerCase().replace(/[()]/g, " ").match(/[a-z0-9./"-]+/g) || [];
}
function expand(q) {
  const out = new Set();
  for (const t of tokens(q)) {
    out.add(t);
    const singular = t.endsWith("s") ? t.slice(0, -1) : t;
    out.add(singular);
    if (SYNONYMS[t]) tokens(SYNONYMS[t]).forEach((x) => out.add(x));
    if (SYNONYMS[singular]) tokens(SYNONYMS[singular]).forEach((x) => out.add(x));
  }
  return [...out].filter((t) => t.length > 1 || /\d/.test(t));
}

function searchCatalog(q) {
  const qt = tokens(q);
  const ex = expand(q);
  if (!qt.length || !catalog.length) return [];
  const scored = catalog.map((row) => {
    const grp = tokens(row.group);
    const head = tokens(`${row.group} ${row.lineItem}`);
    const body = tokens(`${row.subcategory} ${row.category} ${row.description}`);
    let score = 0;
    for (const t of ex) {
      if (grp.some((h) => h === t || h === t + "s")) score += 2;
      if (head.some((h) => h === t)) score += 3;
      else if (head.some((h) => h.startsWith(t) || t.startsWith(h))) score += 2;
      else if (body.includes(t)) score += 1;
    }
    // reward matching every original word somewhere
    const hit = (t) => head.some((h) => h.startsWith(t)) || body.includes(t);
    const covered = qt.filter((t) => hit(t) || (SYNONYMS[t] && tokens(SYNONYMS[t]).some(hit))).length;
    score += covered === qt.length ? 3 : 0;
    return { row, score };
  });
  const max = Math.max(...scored.map((s) => s.score));
  if (max < 4) return [];
  const top = scored
    .filter((s) => s.score >= Math.max(4, max * 0.6))
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((s) => s.row);
  // Fewer than 5? Top up with related items from the same sub-category.
  if (top.length < 5) {
    const sub = top[0].subcategory;
    for (const row of catalog) {
      if (top.length >= 10) break;
      if (row.subcategory === sub && !top.includes(row)) top.push(row);
    }
  }
  return top;
}

// ---------- Live search ----------
const SYSTEM = `You are a construction cost researcher for a US material price search tool.
Given a material the user types, search the web for current US retail or supplier prices,
then return between 5 and 10 different items that closely match the request. Include a spread of
cheaper and more expensive options (different grades, sizes, brands or retailers).

Rules:
- Prices in US dollars, per unit as sold. Units must be English/US customary only
  (e.g. EA, LF, SF, SY, CY, CF, LB, TON, GAL, BAG, BOX, BDL, SHT, ROLL). Never metric.
- reference is the website or publication name the price came from (e.g. Home Depot, Lowe's,
  Menards, Amazon, Grainger, Ferguson). Use only prices you actually found in search results.
- url is the page the price came from, or "" if you do not have the exact page.
- variant is exactly one of "Low Cost", "Average Cost", "High Cost", relative to the other items you return.
- category is a broad construction category (e.g. Concrete, Masonry, Metals, Wood & Plastics,
  Thermal & Moisture Protection, Doors & Windows, Finishes, Plumbing, Electrical, HVAC, Sitework).
- subcategory is narrower (e.g. Framing Lumber, Gypsum Board, Ready-Mix).
- lineItem is a short item name; description gives size, grade, brand or other specifics.

After researching, reply with ONLY this, no other text:
<results>[{"category":"","subcategory":"","lineItem":"","variant":"","description":"","reference":"","unit":"","unitCost":0,"url":""}]</results>`;

function parseResults(text) {
  const m = text.match(/<results>([\s\S]*?)<\/results>/) || text.match(/(\[[\s\S]*\])/);
  if (!m) throw new Error("Live search returned no usable results. Please try again.");
  try {
    return normalize(JSON.parse(m[1]));
  } catch {
    throw new Error("Live search returned results in an unexpected format. Please try again.");
  }
}

const NO_SEARCH_NOTE = `
You cannot browse the web for this request. Use your best knowledge of typical late-2026 US retail
prices instead. Set url to "" for every item, and use the retailer you would expect to carry the item
as reference.`;

async function geminiCall(model, withSearch, query, apiKey) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: withSearch ? SYSTEM : SYSTEM + NO_SEARCH_NOTE }] },
        contents: [{ role: "user", parts: [{ text: `Material: ${query}` }] }],
        ...(withSearch ? { tools: [{ google_search: {} }] } : {}),
      }),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parseResults(parts.map((p) => p.text || "").join(""));
}

let lastGeminiUsedSearch = true;
async function geminiSearch(query, apiKey) {
  let lastErr;
  for (const { model, search } of GEMINI_ATTEMPTS) {
    try {
      const rows = await geminiCall(model, search, query, apiKey);
      lastGeminiUsedSearch = search;
      return rows;
    } catch (err) {
      lastErr = err;
      const msg = String(err.message || "");
      // A bad key will fail on every model; stop right away.
      if (/API key not valid|API_KEY_INVALID|permission denied/i.test(msg)) {
        throw new Error("Your Gemini key was rejected. Check it under Settings.");
      }
      // Otherwise (model retired, grounding not on free tier, quota for that model) try the next.
    }
  }
  if (lastErr?.status === 429) throw new Error("Gemini's free limit was reached. Try again later or tomorrow.");
  throw new Error(`Gemini error: ${lastErr?.message || "unknown error"}`);
}

async function claudeSearch(query, apiKey) {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const messages = [{ role: "user", content: `Material: ${query}` }];
  let response;
  try {
    // Web search can pause a long turn; continue it a few times if needed.
    for (let i = 0; i < 4; i++) {
      response = await client.beta.messages.create({
        model: CLAUDE_MODEL,
        max_tokens: 16000,
        system: SYSTEM,
        output_config: { effort: "medium" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        tools: [
          {
            type: "web_search_20260318",
            name: "web_search",
            max_uses: 6,
            user_location: { type: "approximate", country: "US" },
          },
        ],
        messages,
      });
      if (response.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: response.content });
    }
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error("Your Claude key was rejected. Check it under Settings.");
    if (err instanceof Anthropic.RateLimitError) throw new Error("Rate limit reached. Wait a moment and try again.");
    if (err instanceof Anthropic.APIConnectionError) throw new Error("Could not reach the Claude API. Check your connection.");
    throw err;
  }
  if (response.stop_reason === "refusal") throw new Error("Claude declined this search. Try rewording the material.");
  return parseResults(response.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
}

function normalize(items) {
  return (Array.isArray(items) ? items : [])
    .filter((x) => x && x.lineItem && Number.isFinite(Number(x.unitCost)))
    .slice(0, 10)
    .map((x) => ({
      category: String(x.category || ""),
      subcategory: String(x.subcategory || ""),
      lineItem: String(x.lineItem || ""),
      variant: VARIANTS.includes(x.variant) ? x.variant : "Average Cost",
      description: String(x.description || ""),
      reference: String(x.reference || ""),
      unit: String(x.unit || "EA"),
      unitCost: Number(x.unitCost),
      url: /^https?:\/\//.test(x.url || "") ? x.url : "",
    }));
}

// ---------- Cache (per browser, 7 days) ----------
function cacheGet(q) {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_STORE) || "{}")[q.toLowerCase()];
    if (c && Date.now() - c.t < 7 * 864e5) return c.rows;
  } catch {}
  return null;
}
function cacheSet(q, rows) {
  try {
    const all = JSON.parse(localStorage.getItem(CACHE_STORE) || "{}");
    all[q.toLowerCase()] = { t: Date.now(), rows };
    localStorage.setItem(CACHE_STORE, JSON.stringify(all));
  } catch {}
}

// ---------- Rendering ----------
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
function td(text, cls) {
  const el = document.createElement("td");
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function sortRows(rows) {
  return [...rows].sort(
    (a, b) => VARIANTS.indexOf(a.variant) - VARIANTS.indexOf(b.variant) || a.unitCost - b.unitCost
  );
}
function render(rows) {
  tbody.replaceChildren();
  for (const r of sortRows(rows)) {
    const tr = document.createElement("tr");
    const vcls = r.variant === "Low Cost" ? "v-low" : r.variant === "High Cost" ? "v-high" : "v-avg";
    tr.append(td(r.category), td(r.subcategory), td(r.lineItem), td(r.variant, vcls), td(r.description), td(SOURCE));
    const urlCell = document.createElement("td");
    urlCell.className = "url";
    if (r.url) {
      const a = document.createElement("a");
      a.href = r.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = r.url;
      urlCell.append(a);
    } else urlCell.textContent = "Not available";
    tr.append(td(r.reference), td(String(YEAR)), urlCell, td(r.unit), td(usd.format(r.unitCost), "num"));
    tbody.append(tr);
  }
  table.hidden = rows.length === 0;
}

// ---------- Search flow ----------
async function liveSearch(q) {
  const p = provider();
  const key = getKey(p);
  if (!key) {
    $("settings").open = true;
    statusEl.textContent = "Not in the built-in price list. Add a free Gemini key under Settings to search the web live.";
    return;
  }
  const cached = cacheGet(q);
  if (cached) {
    render(cached);
    statusEl.textContent = `${cached.length} matches (saved from an earlier live search).`;
    noteEl.textContent = "Live results are gathered by AI from retailer sites; click a reference to verify the price.";
    return;
  }
  const btn = form.querySelector("button");
  btn.disabled = true;
  liveBtn.hidden = true;
  render([]);
  statusEl.textContent = `Searching the web with ${p === "gemini" ? "Gemini" : "Claude"}. This can take up to a minute...`;
  try {
    const rows = p === "gemini" ? await geminiSearch(q, key) : await claudeSearch(q, key);
    if (!rows.length) throw new Error("No matching items found. Try a more specific material name.");
    const searched = p !== "gemini" || lastGeminiUsedSearch;
    if (searched) cacheSet(q, rows);
    render(rows);
    statusEl.textContent = `${rows.length} matches from live ${searched ? "web search" : "AI estimate"}.`;
    noteEl.textContent = searched
      ? "Live results are gathered by AI from retailer sites; click a reference to verify the price."
      : "Your free Gemini key could not search the web, so these are AI estimates of typical 2026 retail prices, not prices read from the retailer's site. Check them before using.";
  } catch (err) {
    statusEl.textContent = err?.message || String(err);
  } finally {
    btn.disabled = false;
  }
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = qInput.value.trim();
  if (!q) return;
  noteEl.textContent = "";
  liveBtn.hidden = true;
  await catalogReady;

  const local = searchCatalog(q);
  if (local.length >= 5) {
    render(local);
    statusEl.textContent = `${local.length} matches from the built-in price list (Home Depot prices, late 2026).`;
    noteEl.textContent = "Click a reference to see current prices on the retailer's site.";
    liveBtn.hidden = false;
    return;
  }
  await liveSearch(q);
});

liveBtn.addEventListener("click", () => {
  const q = qInput.value.trim();
  if (q) liveSearch(q);
});
