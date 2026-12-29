// The rows people keep in the app -> one dataset the metrics read. The start-date filter comes first, row by row.
//   costs    {id, date, source, cost}
//   revenues {id, date, address, source, revenue, exit, agent, fus, acq, dispo, dispo_lm}
//   kpis     {id, date, created, kpi, quality, stage, acq, source, fus, lead_agent, address, lk}
import { DISQUALIFIED, KPI_STAGES, LEAD, PENDING, QUALIFIED } from './config.js';
import { addMonths, monthOf, monthsAgo } from './periods.js';
import { sortFlips } from './flips.js';
import { addrKey } from './keys.js';
import { groupBy } from './core.js';

const SPELLING = Object.fromEntries(KPI_STAGES.map((s) => [s.toLowerCase(), s]));
export const canonicalKpi = (k) => SPELLING[(k || '').trim().toLowerCase()] || (k || '').trim();
/** Quality of a Lead row: Qualified or Disqualified (any case), otherwise Pending. */
export function leadQuality(q) { const t = (q || '').trim().toLowerCase(); return [QUALIFIED, DISQUALIFIED].find((x) => x.toLowerCase() === t) || PENDING; }
const full = (d) => (d && d.length === 10 ? `${d}T00:00:00` : d || '');
const SETTLED_AFTER_MONTHS = 2;

/** A month's costs are complete once every payroll line and every active source that spent the month before has a row
 *  ($0 counts), or once the month is 2 months old. A month with no rows is never complete. */
export function costCompleteness(costs, st, today) {
  const expected = new Set([...st.active_sources, ...st.payroll]), complete = new Set(), missing = {};
  const posted = groupBy(costs, (c) => c.month);
  for (const [m, rows] of posted) {
    const have = new Set(rows.map((r) => r.source));
    const spent = new Set((posted.get(addMonths(m, -1)) || []).filter((r) => r.cost > 0).map((r) => r.source));
    const gaps = [...spent].filter((s) => expected.has(s) && !have.has(s)).sort();
    if (!gaps.length || monthsAgo(m, today) >= SETTLED_AFTER_MONTHS) complete.add(m); else missing[m] = gaps;
  }
  return [complete, missing];
}

export function buildDataset(raw, st, today) {
  const start = st.start_date, before = { costs: 0, revenues: 0, kpis: 0 };
  const blank = { count: 0, byQuality: {}, createdSinceStart: 0, leadsCounted: 0 };
  const keep = (tab) => (r) => { if (r.date >= start) return true; before[tab] += 1; return false; };
  const costs = raw.costs.filter(keep('costs')).map((r) => ({ ...r, month: monthOf(r.date), blank: r.cost == null, cost: r.cost ?? 0 }));
  const parts = st.split_flips ? sortFlips(raw.revenues, st) : new Map();
  const revenues = raw.revenues.filter(keep('revenues')).map((r) => ({ ...r, exit: parts.get(r) || r.exit, month: monthOf(r.date), blank: r.revenue == null,
    revenue: r.revenue ?? 0, addr_key: addrKey(r.address) }));
  const kpis = [], leads = [], leadNoCreated = [];
  for (const r of raw.kpis) {
    const kpi = canonicalKpi(r.kpi), quality = kpi === LEAD ? leadQuality(r.quality) : '', addr_key = addrKey(r.address);
    const row = { ...r, kpi, quality, addr_key, lead_key: r.lk || (addr_key ? `addr:${addr_key}` : ''), when: full(r.date), created: full(r.created) };
    const createdIn = Boolean(r.created) && r.created >= start;
    if (kpi === LEAD) { if (!r.created) leadNoCreated.push(r); else if (createdIn) leads.push({ ...row, month: monthOf(r.created) }); }
    if (!r.date) {
      blank.count += 1; blank.byQuality[quality || '(blank)'] = (blank.byQuality[quality || '(blank)'] || 0) + 1;
      if (createdIn) { blank.createdSinceStart += 1; if (kpi === LEAD) blank.leadsCounted += 1; }
    } else if (r.date < start) before.kpis += 1;
    else kpis.push({ ...row, month: monthOf(r.date) });
  }
  const [completeCostMonths, missingCostLines] = costCompleteness(costs, st, today);
  return { costs, revenues, kpis, leads, start, today, before, blank, leadNoCreated, completeCostMonths, missingCostLines };
}
