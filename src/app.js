import Anthropic from "@anthropic-ai/sdk";

const MODEL = "claude-opus-5-5";
const KEY_STORE = "mcs_anthropic_api_key";
const CACHE_STORE = "mcs_cache_v1";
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

// ---------- API key settings (browser only) ----------
function getKey() {
  return localStorage.getItem(KEY_STORE) || "";
}
function showKeyStatus() {
  const k = getKey();
  keyStatus.textContent = k
    ? `Key saved in this browser (ends in ...${k.slice(-4)}).`
    : "No key saved yet. Live search needs one.";
  if (!k) $("settings").open = true;
}
$("save-key").addEventListener("click", () => {
  const v = keyInput.value.trim();
  if (!v) return;
  localStorage.setItem(KEY_STORE, v);
  keyInput.value = "";
  showKeyStatus();
});
$("clear-key").addEventListener("click", () => {
  localStorage.removeItem(KEY_STORE);
  showKeyStatus();
});
showKeyStatus();

// ---------- Optional local catalog (data/catalog.json) ----------
let catalog = [];
fetch("data/catalog.json")
  .then((r) => (r.ok ? r.json() : []))
  .then((d) => (catalog = Array.isArray(d) ? d : []))
  .catch(() => {});

function tokens(s) {
  return String(s || "").toLowerCase().match(/[a-z0-9./"]+/g) || [];
}
function searchCatalog(q) {
  const qt = tokens(q);
  if (!qt.length || !catalog.length) return [];
  return catalog
    .map((row) => {
      const hay = tokens([row.category, row.subcategory, row.lineItem, row.description].join(" "));
      const score = qt.filter((t) => hay.some((h) => h.startsWith(t))).length / qt.length;
      return { row, score };
    })
    .filter((x) => x.score >= 0.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((x) => x.row);
}

// ---------- Live AI search ----------
const SYSTEM = `You are a construction cost researcher for a US material price search tool.
Given a material the user types, use web search to find current US retail or supplier prices,
then return between 5 and 10 different items that closely match the request. Include a spread of
cheaper and more expensive options (different grades, sizes, brands or retailers).

Rules:
- Prices in US dollars, per unit as sold. Units must be English/US customary only
  (e.g. EA, LF, SF, SY, CY, CF, LB, TON, GAL, BAG, BOX, BDL, SHT, ROLL). Never metric.
- Reference is the website or publication name the price came from (e.g. Home Depot, Lowe's,
  Menards, Amazon, Grainger, Ferguson, RSMeans). Use only prices you actually found in search results.
- variant is exactly one of "Low Cost", "Average Cost", "High Cost", relative to the other items you return.
- category is a broad construction category (e.g. Concrete, Masonry, Metals, Wood & Plastics,
  Thermal & Moisture Protection, Doors & Windows, Finishes, Plumbing, Electrical, HVAC, Sitework).
- subcategory is narrower (e.g. Framing Lumber, Gypsum Board, Ready-Mix).
- lineItem is a short item name; description gives size, grade, brand or other specifics.

After researching, reply with ONLY this, no other text:
<results>[{"category":"","subcategory":"","lineItem":"","variant":"","description":"","reference":"","unit":"","unitCost":0,"url":""}]</results>`;

async function aiSearch(query) {
  const apiKey = getKey();
  if (!apiKey) throw new Error("Add your Claude API key under Settings to use live search.");

  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const messages = [{ role: "user", content: `Material: ${query}` }];
  let response;

  // Web search can pause a long turn; continue it a few times if needed.
  for (let i = 0; i < 4; i++) {
    response = await client.beta.messages.create({
      model: MODEL,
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

  if (response.stop_reason === "refusal") {
    throw new Error("Claude declined this search. Try rewording the material.");
  }
  const text = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
  const m = text.match(/<results>([\s\S]*?)<\/results>/) || text.match(/(\[[\s\S]*\])/);
  if (!m) throw new Error("Live search returned no usable results. Please try again.");
  let items;
  try {
    items = JSON.parse(m[1]);
  } catch {
    throw new Error("Live search returned results in an unexpected format. Please try again.");
  }
  return normalize(items);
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
function render(rows) {
  tbody.replaceChildren();
  for (const r of rows) {
    const tr = document.createElement("tr");
    const vcls = r.variant === "Low Cost" ? "v-low" : r.variant === "High Cost" ? "v-high" : "v-avg";
    tr.append(
      td(r.category),
      td(r.subcategory),
      td(r.lineItem),
      td(r.variant, vcls),
      td(r.description),
      td(SOURCE)
    );
    const ref = document.createElement("td");
    if (r.url) {
      const a = document.createElement("a");
      a.href = r.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = r.reference || "Link";
      ref.append(a);
    } else ref.textContent = r.reference;
    tr.append(ref, td(String(YEAR)), td(r.unit), td(usd.format(r.unitCost), "num"));
    tbody.append(tr);
  }
  table.hidden = rows.length === 0;
}

// ---------- Search flow ----------
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = qInput.value.trim();
  if (!q) return;
  const btn = form.querySelector("button");
  noteEl.textContent = "";

  const local = searchCatalog(q);
  if (local.length >= 5) {
    render(local);
    statusEl.textContent = `${local.length} matches from the saved catalog.`;
    return;
  }

  const cached = cacheGet(q);
  if (cached) {
    render(cached);
    statusEl.textContent = `${cached.length} matches (saved from an earlier live search).`;
    return;
  }

  btn.disabled = true;
  render([]);
  statusEl.textContent = "Searching the web for current prices. This can take up to a minute...";
  try {
    const rows = await aiSearch(q);
    if (!rows.length) throw new Error("No matching items found. Try a more specific material name.");
    rows.sort((a, b) => VARIANTS.indexOf(a.variant) - VARIANTS.indexOf(b.variant) || a.unitCost - b.unitCost);
    cacheSet(q, rows);
    render(rows);
    statusEl.textContent = `${rows.length} matches from live search.`;
    noteEl.textContent = "Live results are gathered by AI from retailer sites; click a reference to verify the price.";
  } catch (err) {
    let msg = err?.message || String(err);
    if (err instanceof Anthropic.AuthenticationError) msg = "Your API key was rejected. Check it under Settings.";
    else if (err instanceof Anthropic.RateLimitError) msg = "Rate limit reached. Wait a moment and try again.";
    else if (err instanceof Anthropic.APIConnectionError) msg = "Could not reach the Claude API. Check your connection.";
    statusEl.textContent = msg;
  } finally {
    btn.disabled = false;
  }
});
