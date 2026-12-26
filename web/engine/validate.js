// Data checks. Problems are listed on the Data Quality page, never skipped silently.
import { DISQUALIFIED, KNOWN_EXITS, KPI_STAGES, LEAD, QUALIFIED } from './config.js';
import { costCompleteThrough, daysIn, monthLabel } from './periods.js';
import { nameKey } from './keys.js';
import { groupBy, sum, uniq } from './core.js';

const MAX = 12, RANK = { error: 0, warning: 1, info: 2 };
const n0 = (x) => x.toLocaleString('en-US');
const money = (x) => `${x < 0 ? '-' : ''}$${Math.round(Math.abs(x)).toLocaleString('en-US')}`;
const day = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}/${d.slice(0, 4)}`;

export function validate(ds, st) {
  const out = [], { costs, revenues: revs, kpis, leads } = ds;
  const add = (severity, tab, code, title, count, examples = [], detail = '') => out.push({ severity, tab, code, title, detail, count, examples: examples.slice(0, MAX) });
  for (const [tab, n] of Object.entries(ds.before)) {
    if (n) add('info', { costs: 'Costs', revenues: 'Revenues', kpis: 'KPIs' }[tab], 'before_start', `${n0(n)} rows dated before ${ds.start} ignored`, n, [], 'Only data from the start date on is used anywhere in the tool.');
  }
  const blankCost = costs.filter((c) => c.blank);
  if (blankCost.length) add('warning', 'Costs', 'blank_cost', 'Blank costs counted as $0', blankCost.length, blankCost.map((r) => `${monthLabel(r.month)} · ${r.source}`));
  const off = costs.filter((c) => Number(c.date.slice(8, 10)) !== daysIn(c.month));
  if (off.length) add('info', 'Costs', 'not_month_end', "Dates that aren't the last day of the month (counted in their month)", off.length, uniq(off.map((r) => r.date.slice(0, 10))).sort().map((d) => `${day(d)} → ${monthLabel(d.slice(0, 7))}`));
  const dup = [...groupBy(costs, (c) => `${c.month}|${c.source}`)].filter(([, g]) => g.length > 1);
  if (dup.length) add('warning', 'Costs', 'duplicate_cost_lines', 'The same source appears more than once in a month (amounts are added)', dup.length, dup.map(([, g]) => `${monthLabel(g[0].month)} · ${g[0].source} ×${g.length}`));
  const [, missing] = costCompleteThrough(new Set(costs.map((c) => c.month)), ds.today, ds.start);
  if (costs.length && missing.length) add('warning', 'Costs', 'missing_cost_months', 'Completed months with no costs yet', missing.length, missing.map(monthLabel), 'Cost comparisons stop at the last month with costs posted.');
  const lines = Object.entries(ds.missingCostLines).sort();
  if (lines.length) add('warning', 'Costs', 'missing_cost_lines', "Months held back because an expected cost line isn't posted yet", sum(lines, ([, v]) => v.length), lines.map(([m, v]) => `${monthLabel(m)}: ${v.join(', ')}`),
    'A month counts once every payroll line and every active source that spent the month before has a row (post $0 if there was no charge), or once the month is 2 months old.');

  const names = new Map(), spaced = [];
  for (const [tab, rows] of [['Costs', costs], ['Revenues', revs], ['KPIs', kpis]]) for (const s of uniq(rows.map((r) => r.source))) {
    if (!s) continue;
    const k = nameKey(s);
    if (!names.has(k)) names.set(k, new Map());
    const g = names.get(k); g.set(s, [...(g.get(s) || []), tab]);
    if (s !== s.trim() || s.includes('  ')) spaced.push(`${tab}: "${s}"`);
  }
  if (spaced.length) add('warning', 'All', 'name_spaces', 'Source names with extra spaces', spaced.length, spaced, "Names are matched exactly, so these won't match their clean spelling.");
  const near = [...names.values()].filter((g) => g.size > 1);
  if (near.length) add('warning', 'All', 'near_duplicates', 'Near-duplicate source spellings', near.length, near.map((g) => [...g].map(([s, t]) => `"${s}" (${t.sort().join(', ')})`).join(' vs ')), 'Same name apart from capitals or spacing. Not merged automatically.');

  const ex = (rows) => rows.map((r) => `${day(r.date)} · ${r.address || '(no address)'} · ${r.exit || '?'} · ${r.source || '?'} · ${money(r.revenue)}`);
  for (const [sev, code, title, rows] of [
    ['info', 'zero_revenue', '$0 revenue rows (counted as deals)', revs.filter((r) => r.revenue === 0 && !r.blank)],
    ['info', 'negative_revenue', 'Negative revenue rows (losses, counted as deals)', revs.filter((r) => r.revenue < 0)],
    ['warning', 'blank_revenue', 'Blank revenue counted as $0', revs.filter((r) => r.blank)],
    ['warning', 'blank_source', 'Deals with no source', revs.filter((r) => !r.source.trim())],
    ['warning', 'blank_exit', 'Deals with no exit strategy', revs.filter((r) => !r.exit)],
    ['warning', 'unknown_exit', 'Exit strategies not in the known list', revs.filter((r) => r.exit && !KNOWN_EXITS.includes(r.exit))],
    ['warning', 'future_close', 'Date Closed after today', revs.filter((r) => r.date.slice(0, 10) > ds.today)],
  ]) if (rows.length) add(sev, 'Revenues', code, title, rows.length, ex(rows));
  const same = [...groupBy(revs.filter((r) => r.addr_key), (r) => r.addr_key).values()].filter((g) => g.length > 1);
  if (same.length) add('info', 'Revenues', 'duplicate_addresses', 'The same address appears more than once', same.length, same.map((g) => `${g[0].address}: ${g.map((r) => `${day(r.date)} ${r.exit} ${money(r.revenue)}`).join('; ')}`), 'Each row counts as a deal and revenue is added up. Check for staged payouts.');
  const leadSources = new Set([...kpis.filter((k) => k.kpi === LEAD), ...leads].map((r) => r.source));
  const hasKpis = kpis.length > 0 || leads.length > 0;  // KPIs may be put away: then nothing here asks for them
  const noLeads = !hasKpis ? [] : uniq(revs.map((r) => r.source)).filter((s) => s.trim() && !leadSources.has(s)).sort();
  if (noLeads.length) add('warning', 'Revenues', 'deals_without_leads', 'Deals from sources with no Lead KPIs since the start date', noLeads.length, noLeads, "Leads per deal and cost per lead can't be worked out for these.");

  const b = ds.blank;
  if (b.count) add('info', 'KPIs', 'blank_kpi_dates', `${n0(b.count)} rows with a blank Date (not triggered yet, excluded)`, b.count, [], `By Quality: ${Object.entries(b.byQuality).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k}: ${n0(v)}`).join(', ')}. ${n0(b.leadsCounted)} Pending leads still count in All Leads by Date Created.`);
  if (ds.leadNoCreated.length) add('warning', 'KPIs', 'lead_no_created', 'Lead rows without a Date Created (not counted in All Leads)', ds.leadNoCreated.length);
  const counts = groupBy(kpis, (k) => k.kpi);
  const unknown = [...counts].filter(([k]) => !KPI_STAGES.includes(k)).sort((x, y) => y[1].length - x[1].length);
  if (unknown.length) add('info', 'KPIs', 'unknown_kpi', "KPI values that aren't funnel stages", unknown.length, unknown.map(([k, g]) => `${k || '(blank)'}: ${n0(g.length)}`));
  const absent = KPI_STAGES.filter((s) => !counts.has(s));
  if (absent.length && kpis.length) add('info', 'KPIs', 'missing_stages', 'Funnel stages with no rows since the start date', absent.length, absent, "Expected while a stage simply hasn't happened yet (they show 0).");
  const other = kpis.filter((k) => k.kpi === LEAD && ![QUALIFIED, DISQUALIFIED].includes(k.quality));
  if (other.length) add('info', 'KPIs', 'lead_other_quality', 'Dated Lead rows that are still Pending', other.length, [], 'Counted in All Leads, not in Net Leads.');
  const fut = kpis.filter((k) => k.date.slice(0, 10) > ds.today);
  if (fut.length) add('warning', 'KPIs', 'future_kpi', 'KPI Date after today', fut.length, fut.map((r) => `${day(r.date)} ${r.kpi}`));

  const active = uniq(st.active_sources), seen = new Set([costs, revs, kpis, leads].flatMap((t) => t.map((r) => r.source)));
  const gone = active.filter((a) => !seen.has(a));
  if (gone.length) add('warning', 'All', 'active_not_found', 'Active sources with no rows under this exact name', gone.length, gone, "They still get a row on Projections, but no actuals can attach to them. Check the spelling.");
  const non = new Set(st.non_marketing), recent = new Set(uniq(costs.map((c) => c.month)).sort().slice(-3));
  const stray = [...groupBy(costs.filter((c) => recent.has(c.month) && !non.has(c.source) && !active.includes(c.source)), (c) => c.source)]
    .map(([s, g]) => [s, sum(g, (r) => r.cost)]).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
  if (active.length && stray.length) add('warning', 'Costs', 'spend_not_active', "Recent marketing spend on sources that aren't on the active list", stray.length, stray.map(([s, v]) => `${s}: ${money(v)}`), 'Shown as Other Marketing and not projected. Add them to the active list in Settings, or rename them.');
  const quiet = !hasKpis ? [] : uniq(costs.map((c) => c.source)).filter((s) => !non.has(s) && !leadSources.has(s)).sort();
  if (quiet.length) add('info', 'Costs', 'spend_without_leads', 'Marketing names with no Lead KPIs since the start date', quiet.length, quiet, "Cost per lead can't be worked out for these.");
  return out.sort((x, y) => RANK[x.severity] - RANK[y.severity] || (x.tab < y.tab ? -1 : x.tab > y.tab ? 1 : 0) || (x.code < y.code ? -1 : 1));
}
