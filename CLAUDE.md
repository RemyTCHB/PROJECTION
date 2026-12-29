# CLAUDE.md — Projection Tool (Total Cash Home Buyers)

**The app is `web/`** (Vercel + Firebase), live at https://tchb-projections.totalchb.com; start with "The web app" section below.
The Streamlit app is retired (owner, 2026-12-26): `app.py` only points to the new address. The rest of the Python code is kept as the reference
behind `web/tests/parity.test.js`, and its rules below still define the numbers. It read the Google Sheet "Projection"
(ID `19RJ-hCH0rlOXJpHrnjDY_j_cDu_N4nA2uUuVxagQues`), which is now an archive.
The approved plan, with full metric definitions, is the source of truth for scope; keep this file in
sync when a rule changes.

## Non-negotiables
- **Read-only sheet.** Only the `spreadsheets.readonly` scope; the service account is a Viewer. Never add
  write calls. App data (projections, overrides, settings) goes in the app database (`projection/storage.py`).
- **Privacy.** KPIs columns K (Full Name) and L (Phone) are never fetched in bulk. Column M (GHL Link) is
  hashed into `lead_key` in memory and discarded. Personal details appear only on an explicit drill-down
  (`sheets.fetch_contact_details`), never cached, logged or stored. Never commit data or secrets.
- **Never** print names/phones in reports, logs, tests or commit messages.

## Date rules
- One setting: `start_date` (default 2026-01-01). Nothing before it is used anywhere (no lookback either).
  Filter at load time, row by row (`projection/data/clean.py`).
- COSTS: Date ≥ start. Each row is a **month total**; bucket by calendar month (dates can be the 27th/30th).
- REVENUES: Date Closed ≥ start, grouped by month closed.
- KPIs: **Date** (trigger date) ≥ start. Blank Date = not triggered yet → excluded and counted.
- Except **All Leads**: every KPI = Lead row (any Quality, incl. Pending/blank Date) counts once by
  **Date Created** ≥ start. Net Leads (Qualified) count by Date, which on Lead rows is the Quality-change date.
- KPI and Stage names match funnel stages case-insensitively ("No-Show" = No-show).
- Quality applies only to Lead rows: Qualified, Disqualified, anything else (incl. blank) = Pending (owner, 2026-10-19).
- Monthly grain first, then roll up (`projection/periods.py` GRAINS: month, quarter, half, year).
- A month in progress has no costs. Cost comparisons run through the last cost-complete month and say so;
  revenue and KPIs run to today. A month is **cost-complete** once every payroll line and every active source that
  spent the month before has a COSTS row ($0 is fine), or once it is 2 months old (owner, 2026-10-19;
  `data.load.cost_completeness`); missing lines show on Data Quality.
- Lead cohorts from the last `cohort_immature_months` months are flagged "still maturing" (Funnel, PTA).

## Marketing vs non-marketing
- Non-marketing (setting `non_marketing`): ACQ Payroll, OPS Payroll, TC Payroll, DISPO Payroll, CONSULTING,
  General Expenses. Everything else in COSTS is a marketing source (incl. OctaTech, CALL (ReadyMode),
  SEO (NW WordPress)). New names default to marketing and are flagged.
- Non-marketing lines: manual projections only, no suggestions, not in the reverse-engineering logic.
- Sources join on the **exact** name across tabs. Near-duplicates are reported, never merged.

## Revenue rules
- Every REVENUES row is a deal (incl. $0 and negative rows). Revenue = sum.
- Blocks: main (Novation (renamed from "Novation Deal" 2026-10-21; old saves convert on load), Wholesale, Retail Listing), Fix & Flip, Buy & Hold.
- **Follow Up** (per block): actuals = rows whose Source is not on the quarter's projection at all (no marketing
  line, no revenue row in any block). A projected source closing under an exit it has no row for gets an auto
  "(unprojected)" row under that source, never Follow Up (owner correction, 2026-10-18).
- P.% and A.% use one revenue base: total minus `pct_base_excluded_exits` (default Fix & Flip, Buy & Hold).

## Projecting a quarter (owner's model, 2026-10-18; `projection/plan.py`)
- Built at the start of the quarter on a **projection base** (code: `backbone`): the actuals of the quarter before (switchable: last 2
  quarters, all since start, custom). A new quarter is pre-filled as the backbone repeated, so it starts equal to it.
- A **finished** quarter with nothing saved starts as a copy of its own actuals (`plan.prefill_actuals`: every source
  with spend or deals Manual at its actual spend/deals/revenue, exit rows at actual deals and avg, non-marketing at
  actual cost; projected = actual), for the owner to edit back to what was projected (owner, 2026-10-21).
  "Reset To Actuals" redoes it. Original projections are loaded with Settings → Import Projections (a backup-format
  JSON; each becomes a new saved version; `Store.import_revisions`). Import files hold company data: never commit them. Manual edits keep each exit's own avg (a revenue change scales them).
- Per source, type ONE of spend / revenue / deals; the rest follows from the base's cost per deal and avg deal.
  Deals are **whole**: a typed spend/revenue rounds to the nearest deal and spend = deals × cost per deal (owner,
  2026-10-19). A source's deals follow onto its Source × Exit rows in their current mix (largest remainder; empty rows
  take the base mix); editing an exit row makes the rows set the source. New sources with no history are **Manual**
  (spend, deals, revenue each typed; exit avg = revenue ÷ deals). Avg deal is editable per exit row.
- A quarter opened with exit rows out of step with their source (saved before whole/linked deals) is re-placed by
  `plan.relink` (once per change; the owner saves it). "Revenue · No Exit Row Yet" should only ever be ≥ 0.
- Table edits are collected and applied together (Apply Changes bar); Save is blocked while edits are pending.
- UI says **Projection Base** (never "backbone"). ROAS = revenue ÷ marketing spend (tile, per source, per exit:
  exit revenue ÷ deals × cost per deal). "View ROAS Breakdown" opens overall / per source / per exit, projected next
  to actual (`metrics/roas.py`; actuals over cost-complete months, off-projection spend grouped as Follow Up).
  Tables show every row (`ui.layout.fit`). "View Deals" (under table 2) and a click on a Totals revenue line (`ui/clicktable.py`) list the
  REVENUES deals behind a number (actual to date or projection base): date, address, source, ACQ, FUS, DISPO,
  DISPO LM, AGENT, revenue (`metrics/deals.py`).
- The **active sources** (setting `active_sources`, owner's list) are projected on their own, no-cost ones (SELF GEN,
  Referral) by revenue or deals; every other source is projected as one **Follow Up** group (e.g. "3 deals").
  The list's order is the default row order (dragged in Settings → Source Order); each quarter can be dragged into its
  own order (Reorder Sources, `plan.reorder`); exit rows follow and Follow Up stays last.
- A source with spend but no backbone deals uses the longer window's cost per deal, only for numbers you type.
- Non-marketing lines start at the backbone cost and are typed. "Work Back From A Profit Target" is optional.

## Suggestions (key formulas)
- Suggested budget = target deals × leads per deal × CPL = target deals × cost per deal. Identical on an
  All Leads or Net Leads (Qualified) basis; show both chains and the implied leads.
- Test that must pass: $30,000 spend, CPL $150 (200 leads), 20 deals (LPD 10); 25 target deals → $37,500.
- Deals and revenue come from REVENUES (the KPI Closed Deal count is shown beside it, gaps flagged). Leads per
  deal and cost per deal use the source's deals across all exits. Default lookback: last completed quarter.
  Conversions default to same-period (cohort is the alternative view).
- Guardrails: insufficient data (0 leads or 0 deals), low confidence (< 30 leads or < 3 deals), scale flag
  (> 1.5× the source's best quarter since start).

## Conventions
- Engine (`projection/`: `data/` load+clean, `metrics/`, `suggest/`, `model.py` projection payload) has no Streamlit
  imports; Streamlit code lives in `app.py`, `views/`, `ui/`.
- Ratios are recomputed from summed parts, never averaged across months.
- Problems are surfaced as `Issue`s (Data Quality page), never skipped silently.
- UI: Total Cash Home Buyers brand (indigo #4D458A, red #BD2239, green #109648; Baloo 2 + Nunito Sans),
  frosted-glass style, Title Case UI text, light/dark toggle, no hover layout shifts. Tokens in `ui/brand.py`,
  rules in `ui/brand.css`, read-only sheet-style tables via `ui/html.py`; Streamlit's light/dark themes in
  `.streamlit/config.toml`. Works on phones: the `@media (max-width:640px)` block in `ui/brand.css` (one-row tabs,
  wrapping pickers, sticky first column on sheet tables, full-width Apply bar); editors pin Source/Exit/Line.
  Escape `$` in markdown text (it starts math); HTML via `st.html` is safe.
- The sheet is read once per `cache_ttl_minutes` (or Refresh Data) with GHL links already hashed (`data.load.scrub`);
  a settings change rebuilds the data from that read without reading the sheet again (`ui/state.py`).
- Streamlit Cloud's daily preview screenshot (shown on its loading / wake-up screen) is taken by a headless browser:
  `app.py` shows it the logo alone (`?splash=1` to check); the first data load of a session also shows the logo.
- Every push to this branch redeploys the live web app: test before pushing.
- Run `uv run pytest` and `uv run ruff check .` before committing. Regenerate `requirements.txt` when
  dependencies change.

## The web app (`web/`; owner's decision, 2026-12-25)
- Replaces the Streamlit app and the Google Sheet: data is entered in the app (Vercel + Firebase, tchb-projections.totalchb.com),
  following the Hub's `docs/APP-STANDARD.md`. The switch was made 2026-12-26.
- 2026 was loaded once from the sheet in December 2026; the sheet is no longer read. KPIs are typed or uploaded for now; GoHighLevel direct comes later (add an endpoint that calls `rows` save).
- The rules above still hold: `web/engine/` is a port of `projection/` and `web/tests/parity.test.js` keeps them equal.
- Members are added by hand on Team Members (owner, 2026-12-27; `web/app/team.js`, `engine/access.js`): each page is Hidden, View or Edit per person
  (owner, 2026-12-29), with starting points, plus Manage Team Members. `SOON` pages can be given before they are built. Any Gmail address that was added gets in (owner, 2026-12-29), besides company ones (`ALLOWED_DOMAINS`); dots in a Gmail don't matter. No Hub, no roles. The owner is `OWNER_EMAILS` in Vercel. Setup: `web/SETUP.md`.
- Top tabs are Projections, Costs, Revenues, PTA only; Data Quality, Settings, Team Members, Change History and Help are in the photo menu.
- Every source, exit and cost line has a color (`engine/colors.js`: suggestions, overridden by the `colors` setting); show names with `Chip` so a change
  reaches everywhere. Settings has one Sources list with an active switch per row (inactive = `inactive_sources` plus any other source in the data) and Download Backup; no load, import or clear.
- Rename (Settings; `engine/rename.js`, `/api/rename`) changes a source or cost category, an exit strategy, or a person (every role on
  Revenues and KPIs) in every row, setting and saved plan version in one transaction; a name in use is refused (never merged). The `renames` setting
  lets unsaved drafts in browsers follow. `exitNow` gives the current name of one of the app's own exits.
- Projections is a live planner (`web/engine/planner.js`, `web/app/projections.js`): one plan per quarter. Rules (owner, 2026-12-28), which replace the
  one-driver-per-source model, Apply Changes and the profit-target plans above (those stay only to open older saves (`fromClassic`), Backtest and parity tests):
  - A typed number is never changed by another one. `hints` shows what the other would usually be (usual cost per deal, usual average deal); a click takes it.
    Deals are whole. Cost / Deal shown = spend ÷ deals; typing it sets the spend. Typed revenue keeps the deals and moves the average.
  - The quarter has its own totals; months split them evenly until a month is typed. `mismatches` must be empty to save (page and server check it).
  - A new plan is the base (any run of finished months, scaled to a quarter). Every active source has a row; Follow Up = every inactive source, no cost.
  - `isFixedCost` (setting `cost_type`; SEO sources start fixed): no spend hint, and Close The Gap leaves it alone.
  - Opens on the newest saved plan from the current quarter on; quarters are grouped by year. Check The Base flags one-time deals and costs, each with a fix.
- Costs say "category", never "line" (owner, 2026-12-29; the CSV column is still Source). Costs and Revenues have average tiles that follow the filters, and one
  toolbar line (`.toolbar`; less-used buttons under More).
- Fix & Flip has a Purchase and a Sale (owner, 2026-12-29; `engine/flips.js`): plain Fix & Flip rows are sorted by address (older = purchase, newer = sale; a single
  one from 2027 = purchase; a single 2026 one is asked about in Data Quality). A picked part is saved as the exit. `split_flips` turns it off (parity tests).
- Every list in Settings can be reordered. Save settings with `saveSettings` (data.js): it shows at once and keeps quick changes in order.
- `engine/lists.js`: `cost_order` (cost lines, same order every month), `dropdowns` (Revenues names offered; removing never changes a deal; an unlisted name asks first).
- Tables are centred and never scroll sideways (owner, 2026-12-27): cards take over on small screens (`data-w`, end of `web/css/app.css`; give
  every new table cell a `data-l` label; a browser test checks every page at seven widths). Dates use `DateField` (glass calendar).
- Data Quality (`web/engine/quality.js`): every check carries its own fix, or "It's Right" (kept in the `quality_done` setting).
- Help is `web/app/help.js`; its worked example is tested. Keep it in step with any change to how projecting works.
- KPIs (as a page), Funnel and Backtest are put away (owner, 2026-12-26/27): `ARCHIVED` in `web/engine/access.js`; their code and data stay. Projections, Costs and
  Revenues must not depend on KPIs.
- **PTA** is back (owner, 2026-12-29; `engine/team.js`, `app/pta.js`, `app/charts.js`): Overview, Trends, Scorecards, Who Works Together, One Person. Counts come from KPIs,
  deals and revenue from Revenues. A deal with no FUS had no FUS on it. ACQ share = of all revenue; FUS share = of deals that have a FUS; the two are never added.
  "Share In %" must show no dollars anywhere on the page. AI agents are one group, unranked, never part of the team average. Everyone with PTA access sees everything.
  The header shows the last KPI triggered. `engine/pta.js` is the old leaderboard, kept for the parity test only.
  ACQ numbers always read appointments, offers, signed, closed (owner, 2026-12-29), with rejected and cancelled as losses. Ratios are same-period, so they can pass 100%; the page explains why.
- **Goals** (PTA tab; `engine/goals.js`, `app/goals.js`, `/api/goals`, setting `goals`; needs Edit on the PTA): per quarter, worked back from the saved plan's deals, split by who closed
  them in the last 5 finished months; the rest follows each person's own rates. Under 3 deals there = newcomer: a tenth of the plan and the others' rates. Whoever did the job in the last 2 months
  starts with goals. A typed goal is never changed by another, saved goals never change on their own, and months must add up to the quarter to save. No dollars here.
- KPI import (`engine/kpis.js`, `app/kpis.js`; Settings and the PTA page; needs Edit on the PTA): adds new rows, updates changed leads, skips the rest; blanks never wipe data.
  KPI rows are only read once a page that needs them is opened (`needKpis`).
- Vercel (root directory `web`) deploys from the default branch.
- The repository is public: no real names, emails, rows or keys in `web/`; tests and screenshots use made-up data.
