// Production Trend Analysis: per-rep KPI counts, lead quality, deals and conversion.
import { DISQUALIFIED, LEAD, QUALIFIED } from './config.js';
import { inMonths, ratio } from './core.js';
import { streetMatches } from './keys.js';
import { applyFilters } from './funnel.js';

export const BLANK_REP = '(blank)';
export const LEADERBOARD = ['Leads', 'Net Leads', 'Qual. Rate', 'Appts Set', 'Appts Held', 'Offers', 'Contracts Signed', 'Deals', 'Revenue', 'Avg Deal', 'Lead→Deal'];

/** rep -> {leads, qualified, disqualified, deals, revenue, kpis: {KPI: n}}. dim: 'acq' | 'fus'. */
export function repTable(ds, months, dim, sources = null) {
  const f = { sources }, out = new Map(), at = (r) => { const k = r[dim] || BLANK_REP; if (!out.has(k)) out.set(k, { rep: k, leads: 0, qualified: 0, disqualified: 0, deals: 0, revenue: 0, kpis: {} }); return out.get(k); };
  for (const r of applyFilters(inMonths(ds.leads, months), f)) at(r).leads += 1;
  for (const r of applyFilters(inMonths(ds.kpis, months), f)) {
    if (r.kpi !== LEAD) { const k = at(r).kpis; k[r.kpi] = (k[r.kpi] || 0) + 1; } else if (r.quality === QUALIFIED) at(r).qualified += 1; else if (r.quality === DISQUALIFIED) at(r).disqualified += 1;
  }
  for (const r of applyFilters(inMonths(ds.revenues, months), f)) { const x = at(r); x.deals += 1; x.revenue += r.revenue; }
  return [...out.values()].sort((a, b) => b.deals - a.deals || b.leads - a.leads || (a.rep < b.rep ? -1 : 1));
}

/** rep -> share of the period's leads (by address) whose street later closed. */
function cohortRates(ds, months, dim, sources) {
  const firsts = new Map(), revs = ds.revenues.filter((r) => r.addr_key), per = new Map();
  for (const l of applyFilters(inMonths(ds.leads, months), { sources })) {
    if (!l.addr_key) continue;
    const k = JSON.stringify([l[dim] || BLANK_REP, l.addr_key]);
    if (!firsts.has(k) || l.created < firsts.get(k)) firsts.set(k, l.created);
  }
  for (const [k, created] of firsts) {
    const [rep, addr] = JSON.parse(k), day = created.slice(0, 10), x = per.get(rep) || [0, 0];
    x[1] += 1; if (revs.some((r) => r.date.slice(0, 10) >= day && streetMatches(r.addr_key, addr))) x[0] += 1;
    per.set(rep, x);
  }
  return (rep) => (per.has(rep) ? ratio(...per.get(rep)) : null);
}

/** rep -> the leaderboard metrics. Lead→Deal: deals ÷ leads in the period, or the cohort share. */
export function leaderboard(ds, months, dim, sources = null, conversion = 'period') {
  const rate = conversion === 'cohort' ? cohortRates(ds, months, dim, sources) : null;
  return new Map(repTable(ds, months, dim, sources).map((t) => [t.rep, {
    Leads: t.leads, 'Net Leads': t.qualified, 'Qual. Rate': ratio(t.qualified, t.leads), 'Appts Set': t.kpis['Appointment Set'] || 0,
    'Appts Held': t.kpis['Appointment Held'] || 0, Offers: t.kpis['Offer Made'] || 0, 'Contracts Signed': t.kpis['Contract Signed'] || 0,
    Deals: t.deals, Revenue: t.revenue, 'Avg Deal': ratio(t.revenue, t.deals), 'Lead→Deal': rate ? rate(t.rep) : ratio(t.deals, t.leads),
  }]));
}
