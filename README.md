# Material Cost Search

A one-page website: type a construction material and get 5 to 10 close matches in a table with
Construction Category, Sub-category, Description (Line Item), Variant (Low / Average / High Cost),
Description, Source ("Online Publication"), Reference (site name), Year (2026), Unit (English units)
and Unit Cost (USD).

Searches check a built-in price list first: about 300 common materials (lumber, sheathing,
concrete, drywall, insulation, roofing, flooring, paint, plumbing, electrical, doors, windows,
fasteners, landscaping) with prices collected from Home Depot's website in late 2026. Variants are
assigned by price within each material: the cheapest third is Low Cost, the middle Average Cost and
the most expensive third High Cost. These searches are free and instant.

For materials not in the list, the page can search the web live with AI, using a key you add in
**Settings**:

- **Google Gemini (free):** get a key at https://aistudio.google.com/apikey. The free tier includes
  daily searches. If Google does not allow web search on your free key, the page falls back to AI
  price estimates and labels them as such.
- **Claude (paid):** an Anthropic API key from https://console.anthropic.com/settings/keys.
  Uses `claude-opus-5-5` with web search; each search costs a few cents.

Keys are stored only in your browser's localStorage and are sent only to Google or Anthropic.
They are never part of this repository. Live results are cached in your browser for 7 days.

## Editing

`index.html`, `style.css` and `app.js` are what GitHub Pages serves. `app.js` is built from
`src/app.js` (it bundles the Anthropic SDK):

```
npm install
npm run build
```

`data/catalog.json` holds the built-in price list. Each entry has `group, category, subcategory,
lineItem, variant, description, reference, unit, unitCost, url`. Retail prices change, so refresh it
from time to time. Only add data you have the right to publish.
