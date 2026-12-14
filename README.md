# Material Cost Search

A one-page website: type a construction material and get 5 to 10 close matches in a table with
Construction Category, Sub-category, Description (Line Item), Variant (Low / Average / High Cost),
Description, Source ("Online Publication"), Reference (site name), Year (2026), Unit (English units)
and Unit Cost (USD).

Results come from a live search: the page asks Claude (`claude-opus-5-5`) to search the web for
current US prices and return them in that format. Results are cached in your browser for 7 days.

## Using it

1. Open the site and expand **Settings**.
2. Paste your Anthropic API key (from https://console.anthropic.com/settings/keys) and click **Save key**.
   The key is stored only in your browser's localStorage and is sent only to `api.anthropic.com`.
   It is never part of this repository. Each search costs a few cents of API usage.
3. Type a material and press **Search**.

## Editing

`index.html`, `style.css` and `app.js` are what GitHub Pages serves. `app.js` is built from
`src/app.js` (it bundles the Anthropic SDK):

```
npm install
npm run build
```

`data/catalog.json` is an optional list of your own items in the same shape as the results
(`category, subcategory, lineItem, variant, description, reference, unit, unitCost, url`).
When it has 5 or more matches for a search, those are shown instead of a live search.
Only add data you have the right to publish.
