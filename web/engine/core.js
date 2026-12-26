// Sums over the dataset. Parts are summed first and ratios always recomputed from the summed parts.
//   All Leads = Lead rows by Date Created (any Quality) · Net Leads = Qualified Lead rows by Date
//   Deals = revenue rows (every row is a deal), across all exits
import { costCompleteThrough, monthOf, monthRange } from './periods.js';
import { LEAD, QUALIFIED } from './config.js';

export const ratio = (n, d) => (d && n != null ? n / d : null);
export const sum = (rows, f) => { let s = 0; for (const r of rows) s += f(r); return s; };
/** To the cent; an exact half-cent goes to the even cent, as the Python engine rounded. */
export function round2(x) { const y = x * 8; return Number.isInteger(y) && Math.abs(y % 2) === 1 ? 2 * Math.round(x * 50) / 100 : Number(x.toFixed(2)); }
export const uniq = (xs) => [...new Set(xs)];
export function groupBy(rows, f) {
  const out = new Map();
  for (const r of rows) { const k = f(r); const g = out.get(k); if (g) g.push(r); else out.set(k, [r]); }
  return out;
}
export const sortedGroups = (rows, f) => [...groupBy(rows, f)].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
export const inMonths = (rows, months) => { const s = new Set(months); return rows.filter((r) => s.has(r.month)); };
export const marketingNames = (ds, st) => { const non = new Set(st.non_marketing); return new Set(ds.costs.map((c) => c.source).filter((s) => !non.has(s))); };
export const isNetLead = (k) => k.kpi === LEAD && k.quality === QUALIFIED;

/** Completed months since the start with costs posted, up to the first gap. */
export function costCompleteMonths(ds) {
  const [last] = costCompleteThrough(ds.completeCostMonths, ds.today, ds.start);
  return last ? monthRange(monthOf(ds.start), last) : [];
}
export const completeIn = (p, ds) => { const done = new Set(costCompleteMonths(ds)); return p.months.filter((m) => done.has(m)); };

/** source -> {cost, leads, net_leads, deals, revenue} over the months. */
export function bySource(ds, months) {
  const out = new Map();
  const at = (s) => { if (!out.has(s)) out.set(s, { cost: 0, leads: 0, net_leads: 0, deals: 0, revenue: 0 }); return out.get(s); };
  for (const r of inMonths(ds.costs, months)) at(r.source).cost += r.cost;
  for (const r of inMonths(ds.leads, months)) at(r.source).leads += 1;
  for (const r of inMonths(ds.kpis, months)) if (isNetLead(r)) at(r.source).net_leads += 1;
  for (const r of inMonths(ds.revenues, months)) { const p = at(r.source); p.deals += 1; p.revenue += r.revenue; }
  return out;
}
export function pctBase(ds, months, st) {
  const ex = new Set(st.pct_base_excluded_exits);
  return sum(inMonths(ds.revenues, months).filter((r) => !ex.has(r.exit)), (r) => r.revenue);
}
