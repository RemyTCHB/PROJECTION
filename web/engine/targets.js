// Working back from a profit target, and the backtest of what the base would have predicted.
import { FOLLOW_UP, blockOf } from './config.js';
import { bySource, costCompleteMonths, groupBy, inMonths, marketingNames, ratio, sum } from './core.js';
import { periodOf } from './periods.js';
import { historyMonths, monthsText, revenueOf } from './plan.js';

const EPS = 1e-9;
export function bestQuarterSpend(ds, source) {
  const done = new Set(costCompleteMonths(ds)), g = groupBy(ds.costs.filter((c) => c.source === source && done.has(c.month)), (c) => periodOf(c.month, 'quarter').key);
  return Math.max(0, ...[...g.values()].map((x) => sum(x, (c) => c.cost)));
}
/** Two ways to reach a profit target. Fixed: non-marketing costs, Follow Up, Fix & Flip and Buy & Hold.
 *  A: cheapest cost per deal first, up to the cap. B: the current mix, all scaled by one factor. */
export function profitPlans(ds, p, months, st, target) {
  const fixedCosts = sum(p.non_marketing, (c) => c.p_cost), fixedRevenue = sum(p.revenue.filter((r) => r.source === FOLLOW_UP || r.block !== 'main'), revenueOf), needed = target + fixedCosts - fixedRevenue;
  const hist = bySource(ds, months), main = groupBy(inMonths(ds.revenues, months).filter((r) => blockOf(r.exit) === 'main'), (r) => r.source);
  const econ = p.marketing.map(({ source }) => {
    const h = hist.get(source), g = main.get(source), cpd = h ? ratio(h.cost, h.deals) : null, avg = g ? sum(g, (r) => r.revenue) / g.length : null;
    return { source, cpd, contribution: cpd == null || avg == null ? null : avg - cpd, projected: sum(p.revenue.filter((r) => r.source === source && r.block === 'main'), (r) => r.p_deals), max: cpd ? (st.scale_cap * bestQuarterSpend(ds, source)) / cpd : 0 };
  });
  const plan = (name, lines, k = null) => { const achieved = sum(lines, (x) => x.contribution); return { name, k, lines, achieved, budget: sum(lines, (x) => x.budget), shortfall: Math.max(0, needed - achieved) }; };
  const row = (s, deals, over = false) => ({ source: s.source, deals, budget: deals * s.cpd, contribution: deals * s.contribution, over });
  const a = []; let left = needed;
  for (const s of econ.filter((x) => (x.contribution || 0) > 0).sort((x, y) => x.cpd - y.cpd)) {
    if (left <= EPS) break;
    const deals = Math.min(Math.ceil(left / s.contribution - EPS), Math.floor(s.max + EPS));
    if (deals > 0) { a.push(row(s, deals)); left -= deals * s.contribution; }
  }
  const usable = econ.filter((s) => s.contribution != null && s.projected > 0), base = sum(usable, (s) => s.projected * s.contribution), k = base > 0 ? Math.max(needed, 0) / base : null;
  return { needed, fixedCosts, fixedRevenue, plans: [plan('A: Most Efficient First', a), plan('B: Keep The Current Mix', k == null ? [] : usable.map((s) => row(s, k * s.projected, k * s.projected > s.max + EPS)), k)] };
}

export const METRICS = ['budget', 'leads', 'deals', 'revenue'];
/** Predict a finished quarter with only the months before it, then compare with what happened. */
export function backtest(ds, target, st, lookback, actualDeals = false) {
  const window = historyMonths(ds, target, { lookback }), hist = bySource(ds, window), act = bySource(ds, target.months), zero = { cost: 0, leads: 0, deals: 0, revenue: 0 }, q = window.length / 3;
  const rows = [...marketingNames(ds, st)].filter((s) => hist.get(s)?.cost > 0 || act.get(s)?.cost > 0).sort().map((source) => {
    const h = hist.get(source) || zero, a = act.get(source) || zero, actual = { budget: a.cost, leads: a.leads, deals: a.deals, revenue: a.revenue };
    if (!(h.deals > 0 && h.cost > 0 && q > 0)) return { source, actual, predicted: null, error: {}, note: h.cost <= 0 ? 'No spend in the window' : 'No closed deals in the window' };
    const deals = h.deals / q, predicted = { budget: ((actualDeals ? a.deals : deals) * h.cost) / h.deals, leads: (deals * h.leads) / h.deals, deals, revenue: (deals * h.revenue) / h.deals };
    return { source, actual, predicted, error: Object.fromEntries(METRICS.map((m) => [m, actual[m] ? (predicted[m] - actual[m]) / actual[m] : null])) };
  });
  const mape = Object.fromEntries(METRICS.map((m) => { const e = rows.map((r) => r.error[m]).filter((x) => x != null).map(Math.abs); return [m, e.length ? sum(e, (x) => x) / e.length : null]; }));
  return { window, windowLabel: monthsText(window), rows, mape };
}
