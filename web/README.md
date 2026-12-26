# Projection Tool (Web App)

Quarter projections, costs, revenues, KPIs, PTA, funnel and backtest for Total Cash Home Buyers. Data is typed or uploaded
in the app and everyone sees each change at once. Setup: [SETUP.md](SETUP.md).

| Folder | What it holds |
| --- | --- |
| `engine/` | Every calculation, no page code. Shared by the page, the server and the tests |
| `app/`, `css/`, `index.html` | The page (Preact + htm, no build step). `css/tokens.css`, `css/glass.css`, `vendor/glass.js` are the Hub's app kit; the only change is that fonts come from `css/fonts/` |
| `api/[op].js`, `api/_lib/` | The server: one Vercel function. Every change goes through it and is checked against the person's access |
| `firebase/firestore.rules` | People only read, and only what their access allows |
| `vendor/` | Preact and Firebase, bundled by `tools/vendor.sh` |

## How Data Is Kept
- `costs/{year}`, `revenues/{year}`, `kpis/{month}`: `rows` maps a row id to the row as text. A row stays in its document when its date changes. A full month (2,000 rows) continues in `2026-03.2`.
- Each row has a version `v`; an edit made on an old version is refused, so nobody overwrites anybody.
- `projections/{quarter}` is the latest version, `…/versions/{n}` every version. `audit/` is the Change History, `trash/` copies of cleared tables.
- `meta/access` is the Access Panel, `access/{email}` what the rules read (valid an hour, renewed every 10 minutes).
- KPI names and phones are never read. A GHL link becomes a one-way key in the browser.

## Tests
```
npm ci
node --test tests/rows.test.js tests/parity.test.js
firebase emulators:exec --project demo-projection "node --test tests/server.test.js"
firebase emulators:exec --project demo-projection "node --test tests/pages.test.cjs"
```
`parity.test.js` checks the engine against answers from the Python engine it replaced (`tests/parity_dump.py`, made-up data).
See it locally with made-up data: `firebase emulators:exec --project demo-projection "node tools/demo.js"`.

## Never Commit
Real rows, names, emails, load files, backups or keys.
