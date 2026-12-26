// The web engine gives the same answers as the Python engine it replaces. PARITY_FILE points at another dump (live data).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDataset } from '../engine/dataset.js';
import { costCompleteMonths } from '../engine/core.js';
import { monthOf, parsePeriod, periodOf } from '../engine/periods.js';
import * as pl from '../engine/plan.js';
import * as qt from '../engine/quarter.js';
import { conversionRates, stageTable } from '../engine/funnel.js';
import { leaderboard, LEADERBOARD } from '../engine/pta.js';
import { backtest, METRICS, profitPlans } from '../engine/targets.js';

const X = JSON.parse(readFileSync(process.env.PARITY_FILE || new URL('./parity-fixture.json', import.meta.url)));
const st = X.settings, ds = buildDataset(X.raw, st, X.today);

/** Same shape and values, numbers within a cent (or 1e-9 of their size). */
function same(got, want, at) {
  if (typeof want === 'number' && typeof got === 'number') { assert.ok(Math.abs(got - want) <= Math.max(0.011, Math.abs(want) * 1e-9), `${at}: got ${got}, want ${want}`); return; }
  if (want && typeof want === 'object') {
    assert.ok(got && typeof got === 'object', `${at}: got ${got}`);
    assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), `${at}: keys`);
    for (const k of Object.keys(want)) same(got[k], want[k], `${at}.${k}`);
    return;
  }
  assert.equal(got ?? null, want ?? null, at);
}
const state = (p, bb) => {
  const rows = pl.sourceRows(p, bb);
  return {
    p: { marketing: p.marketing.map((c) => [c.source, c.p_cost]), non_marketing: p.non_marketing.map((c) => [c.source, c.p_cost]),
      revenue: p.revenue.map((r) => [r.block, r.source, r.exit, r.p_deals, r.p_avg]),
      drivers: Object.fromEntries(Object.entries(p.drivers).map(([k, d]) => [k, [d.kind, d.value, d.typed, d.spend, d.deals, d.revenue]])) },
    rows: rows.map((r) => [r.source, r.kind, r.spend, r.deals, r.revenue, r.unit.cpd, r.unit.avg, r.unit.cost, r.unit.leads, r.unit.deals, r.unit.revenue, r.unit.fallback]),
    totals: pl.totals(p, rows),
  };
};
const roasOut = (x) => ({ spend: x.spend, revenue: x.revenue, roas: x.roas, sources: x.sources.map((s) => [s.source, s.deals, s.revenue, s.spend, s.roas]), exits: x.exits.map((s) => [s.source, s.exit, s.deals, s.revenue, s.spend, s.roas]) });

test('rows kept, complete cost months and data checks', () => {
  same({ costs: ds.costs.length, revenues: ds.revenues.length, kpis: ds.kpis.length, leads: ds.leads.length }, X.counts, 'counts');
  same(costCompleteMonths(ds), X.complete, 'complete months');
  const got = Object.fromEntries(ds.issues.map((i) => [i.code, i.count])), want = { ...X.issues };
  delete want.blank_rows; delete want.unparseable_cells; delete want.undated_rows; // sheet-only checks
  same(got, want, 'issues');
});
test('quarters: start, view, pace, ROAS, plans', () => {
  for (const q of X.quarters) {
    const at = `${q.quarter} ${q.lookback} ${q.start}`, period = parsePeriod(q.quarter), base = { ...pl.newProjection(q.quarter, st), lookback: q.lookback };
    const p = (q.start === 'prefill' ? pl.prefill : pl.prefillActuals)(ds, period, st, base), bb = pl.backbone(ds, p, period);
    same(bb.months, q.base, `${at} base`); same(state(p, bb), q.state, at);
    same(pl.normalize(JSON.parse(JSON.stringify(p))), p, `${at} saved copy`);
    const v = qt.quarterView(ds, p, period, st), rec = qt.reconcile(ds, v);
    const pRev = v.revenue.reduce((s, r) => s + r.p_revenue, 0), pCost = v.costs.reduce((s, c) => s + c.p_cost, 0);
    same({ cost_months: v.costMonths, costs: Object.fromEntries(v.costs.map((c) => [c.source.toLowerCase(), [c.p_cost, c.a_cost]])),
      revenue: v.revenue.map((r) => [r.block, r.source, r.exit, r.kind, r.p_deals, r.p_revenue, r.a_deals, r.a_revenue]), a_profit: v.a_profit, a_pct: v.a_pct, p_pct: v.p_pct }, q.view, `${at} view`);
    same([rec.ok, rec.cost, rec.revenue, rec.deals], q.reconcile, `${at} reconcile`);
    const rp = qt.dailyPace(period, ds.today, pRev, v.a_revenue), cp = qt.costPace(period, v.costMonths, pCost, v.a_cost);
    same([rp.expected, rp.forecast, cp.expected, cp.forecast], q.pace, `${at} pace`);
    same(roasOut(qt.projectedRoas(p, pl.sourceRows(p, bb))), q.p_roas, `${at} projected ROAS`);
    if (q.a_roas) same(roasOut(qt.actualRoas(ds, p, v.costMonths, st)), q.a_roas, `${at} actual ROAS`);
    const pp = profitPlans(ds, p, bb.months, st, 400000);
    same(pp.plans.map((x) => [pp.needed, x.k, x.shortfall, x.lines.map((y) => [y.source, y.deals, y.budget, y.contribution, y.over])]), q.plans, `${at} plans`);
    const third = qt.quarterView(ds, pl.scaleProjection(p, 1 / 3), periodOf(period.months[0], 'month'), st);
    same([third.a_revenue, third.a_cost, third.costs.reduce((s, c) => s + c.p_cost, 0)], q.month, `${at} month`);
    for (const [i, e] of (q.edits || []).entries()) {
      const a = e.args;
      if (e.op === 'driver') pl.setDriver(p, a[0], a[1], a[2], bb);
      else if (e.op === 'exit') pl.editExit(p, p.revenue[a[0]], bb, { deals: a[1], avg: a[2] });
      else if (e.op === 'manual') pl.setManual(p, a[0], bb, { spend: a[1], deals: a[2], revenue: a[3] });
      else pl.splitByMix(p, a[0], bb);
      same(state(p, bb), e.after, `${at} edit ${i} ${e.op}`);
    }
  }
});
test('funnel counts, money and conversions', () => {
  for (const x of X.funnels) {
    const f = !x.filter ? {} : x.filter[0] === 'source' ? { sources: new Set([x.filter[1]]) } : { repCol: 'acq', rep: x.filter[1] }, at = `${x.months} ${x.filter} ${x.method}`;
    same(stageTable(ds, x.months, st, f, x.method).rows.map((r) => [r.stage, r.count, r.from_previous, r.from_lead, r.revenue_per, r.cost_per, r.profit_per, r.all_in_cost_per, r.all_in_profit_per]), x.rows, at);
    same(conversionRates(ds, x.months, f, x.method).map((r) => [r.from, r.to, r.rate]), x.rates, `${at} rates`);
  }
});
test('PTA leaderboards', () => {
  for (const x of X.boards) same(Object.fromEntries([...leaderboard(ds, x.months, x.dim.toLowerCase(), null, x.conv)].map(([r, v]) => [r, LEADERBOARD.map((c) => v[c])])), x.rows, `${x.months} ${x.dim} ${x.conv}`);
});
test('backtests', () => {
  for (const x of X.backtests) {
    const b = backtest(ds, parsePeriod(x.quarter), st, x.lookback, x.actual), at = `${x.quarter} ${x.lookback} ${x.actual}`;
    same(b.rows.map((r) => [r.source, ...METRICS.map((m) => r.predicted?.[m] ?? null), ...METRICS.map((m) => r.actual[m])]), x.rows, at);
    same(METRICS.map((m) => b.mape[m]), x.mape, `${at} mape`);
  }
});
test('today is inside the data window', () => assert.ok(monthOf(X.today) >= monthOf(st.start_date)));
