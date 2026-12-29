// One quarter's projection next to its actuals, pacing, ROAS, the deals behind a number, and the add-up check.
import { BLOCKS, FOLLOW_UP, blockOf } from './config.js';
import { completeIn, groupBy, inMonths, marketingNames, pctBase, ratio, sortedGroups, sum, uniq } from './core.js';
import { elapsedDays, monthLabel } from './periods.js';
import { projectedSources, revenueOf } from './plan.js';

/** Revenue rows laid onto the projection's rows. A source not on the projection goes to Follow Up; a projected source
 *  closing under an exit it has no row for gets its own "unprojected" row. The lines add up to all revenue. */
export function revenueActuals(ds, p, months) {
  const lines = new Map(), named = projectedSources(p);
  const at = (source, exit, kind) => { const block = blockOf(exit), k = JSON.stringify([block, source, exit]); if (!lines.has(k)) lines.set(k, { block, source, exit, kind, p_deals: 0, p_revenue: 0, a_deals: 0, a_revenue: 0, contributors: {} }); return lines.get(k); };
  for (const r of p.revenue) { const x = at(r.source, r.exit, r.source === FOLLOW_UP ? 'follow_up' : 'projected'); x.p_deals += r.p_deals; x.p_revenue += revenueOf(r); }
  for (const r of inMonths(ds.revenues, months)) {
    const x = named.has(r.source) ? at(r.source, r.exit, 'unprojected') : at(FOLLOW_UP, r.exit, 'follow_up');
    x.a_deals += 1; x.a_revenue += r.revenue;
    if (x.kind === 'follow_up') { const c = (x.contributors[r.source] ||= [0, 0]); c[0] += 1; c[1] += r.revenue; }
  }
  const kinds = { projected: 0, unprojected: 1, follow_up: 2 };
  return [...lines.values()].sort((a, b) => BLOCKS.indexOf(a.block) - BLOCKS.indexOf(b.block) || kinds[a.kind] - kinds[b.kind]);
}

export function quarterView(ds, p, period, st) {
  const costMonths = completeIn(period, ds), ex = new Set(st.pct_base_excluded_exits), mkt = marketingNames(ds, st);
  const pBase = sum(p.revenue.filter((r) => !ex.has(r.exit)), revenueOf), aBase = pctBase(ds, costMonths, st);
  const actual = new Map(sortedGroups(inMonths(ds.costs, costMonths), (c) => c.source).map(([s, g]) => [s, sum(g, (r) => r.cost)]));
  const costs = [], seen = new Set();
  for (const [kind, group] of [['marketing', p.marketing], ['non_marketing', p.non_marketing]]) for (const c of group) { costs.push({ source: c.source, kind, p_cost: c.p_cost, a_cost: actual.get(c.source) || 0 }); seen.add(c.source); }
  const left = [...actual].filter(([s]) => !seen.has(s)), other = left.filter(([s]) => mkt.has(s));
  costs.push({ source: 'Other Marketing (Unprojected)', kind: 'other_marketing', p_cost: 0, a_cost: sum(other, (x) => x[1]), contributors: Object.fromEntries(other) });
  for (const [s, v] of left) if (!mkt.has(s)) costs.push({ source: s, kind: 'non_marketing', p_cost: 0, a_cost: v });
  const revenue = revenueActuals(ds, p, period.months), a_cost = sum(costs, (c) => c.a_cost);
  const a_revenue_cost_months = sum(inMonths(ds.revenues, costMonths), (r) => r.revenue);
  return {
    period, costMonths, costs, revenue, a_cost, a_revenue_cost_months, a_revenue: sum(revenue, (r) => r.a_revenue),
    a_profit: a_revenue_cost_months - a_cost, a_pct: ratio(a_cost, aBase), p_pct: ratio(sum(costs, (c) => c.p_cost), pBase),
    a_marketing: sum(costs.filter((c) => c.kind !== 'non_marketing'), (c) => c.a_cost),
    costsLabel: costMonths.length === period.months.length ? 'costs for the full period' : costMonths.length ? `costs through ${monthLabel(costMonths.at(-1))}` : 'no cost month complete yet',
  };
}

export function reconcile(ds, view) {
  const revs = inMonths(ds.revenues, view.period.months), cost = sum(inMonths(ds.costs, view.costMonths), (c) => c.cost), revenue = sum(revs, (r) => r.revenue);
  return { cost, revenue, deals: revs.length, ok: Math.abs(cost - view.a_cost) < 0.005 && Math.abs(revenue - view.a_revenue) < 0.005 && revs.length === sum(view.revenue, (x) => x.a_deals) };
}

/** Revenue and deals to today: expected = projected × days elapsed ÷ days; forecast at the current daily rate. */
export function dailyPace(period, today, projected, actual) {
  const days = elapsedDays(period, today), expected = (projected * days) / period.days;
  return { expected, forecast: days ? (actual / days) * period.days : 0, pace: ratio(actual, expected), basis: `${days} of ${period.days} days` };
}
/** Costs only exist for complete months: forecast = the average complete month × the months, else the projection. */
export function costPace(period, complete, projected, actual) {
  const n = complete.length, t = period.months.length;
  return n ? { expected: (projected * n) / t, forecast: (actual / n) * t, basis: `costs through ${monthLabel(complete.at(-1))}` } : { expected: 0, forecast: projected, basis: 'no cost month complete yet; forecast = projected' };
}

// ROAS = revenue ÷ marketing spend. Per exit, a source's spend is shared by deals.
const line = (source, exit, deals, revenue, spend) => ({ source, exit, deals, revenue, spend, roas: spend ? ratio(revenue, spend) : null });
const exitLines = (source, spend, deals, parts) => { const cpd = spend && deals ? spend / deals : null; return parts.map(([e, d, r]) => line(source, e, d, r, cpd == null ? null : d * cpd)); };
export function projectedRoas(p, rows) {
  const sources = [], exits = [];
  for (const r of rows) {
    const spend = r.kind === 'follow_up' ? null : r.spend || null, parts = p.revenue.filter((x) => x.source === r.source).map((x) => [x.exit, x.p_deals, revenueOf(x)]);
    sources.push(line(r.source, '', r.deals ?? r.allocated_deals, r.revenue ?? r.allocated_revenue, spend));
    exits.push(...exitLines(r.source, spend, sum(parts, (x) => x[1]), parts));
  }
  const spend = sum(sources, (s) => s.spend || 0), revenue = sum(sources, (s) => s.revenue);
  return { spend, revenue, roas: ratio(revenue, spend), sources, exits };
}
export function actualRoas(ds, p, months, st) {
  const mkt = marketingNames(ds, st), named = projectedSources(p), group = (s) => (named.has(s) ? s : FOLLOW_UP);
  const costs = inMonths(ds.costs, months).filter((c) => mkt.has(c.source)), revs = groupBy(inMonths(ds.revenues, months), (r) => group(r.source)), spent = groupBy(costs, (c) => group(c.source));
  const on = p.marketing.map((c) => c.source), sources = [], exits = [];
  for (const s of [...on, ...[...revs.keys()].filter((x) => !on.includes(x) && x !== FOLLOW_UP).sort(), FOLLOW_UP]) {
    const g = revs.get(s) || [], spend = sum(spent.get(s) || [], (c) => c.cost);
    if (!g.length && !spend) continue;
    sources.push(line(s, '', g.length, sum(g, (r) => r.revenue), spend || null));
    exits.push(...exitLines(s, spend || null, g.length, sortedGroups(g, (r) => r.exit).map(([e, x]) => [e || '(no exit)', x.length, sum(x, (r) => r.revenue)])));
  }
  const spend = sum(costs, (c) => c.cost), revenue = sum([...revs.values()].flat(), (r) => r.revenue);
  return { spend, revenue, roas: ratio(revenue, spend), sources, exits };
}

/** The deals behind a revenue number, newest first. */
export function dealList(ds, months, p, exit = null, source = null) {
  const named = p ? projectedSources(p) : new Set();
  return inMonths(ds.revenues, months).filter((r) => (exit == null || [exit].flat().includes(r.exit)) && (source == null || (source === FOLLOW_UP ? !named.has(r.source) : r.source === source)))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}
export const allExits = (...lists) => uniq(lists.flat()).filter(Boolean);
