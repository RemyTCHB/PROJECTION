import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDataset } from '../engine/dataset.js';
import { parsePeriod, quarterOptions } from '../engine/periods.js';
import * as classic from '../engine/plan.js';
import * as pn from '../engine/planner.js';

const X = JSON.parse(readFileSync(new URL('./parity-fixture.json', import.meta.url))), st = X.settings, ds = buildDataset(X.raw, st, X.today), Q4 = parsePeriod('2026-Q4');
const near = (a, b, tol = 0.02, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} got ${a}, want ${b}`);
/** The rules that must hold after every edit. */
function sound(p, at = '') {
  pn.normalizePlan(JSON.parse(JSON.stringify(p)));
  for (const s of p.sources) { assert.ok(s.deals.every((d) => Number.isInteger(d) && d >= 0) && s.spend.every((x) => x >= 0), `${at} ${s.source}`); if (s.cpd) near(pn.spendOf(s), pn.dealsOf(s) * s.cpd, 0.02, `${at} ${s.source} spend`); near(pn.revenueOf(s), pn.dealsOf(s) * (pn.avgOf(s) || 0), 0.05, at); }
  const t = pn.planTotals(p), m = [0, 1, 2].map((i) => pn.planTotals(p, i)); for (const k of ['revenue', 'marketing', 'non', 'cost', 'profit', 'deals']) near(m[0][k] + m[1][k] + m[2][k], t[k], 0.05, `${at} months ${k}`);
  const c = pn.toClassic(p); near(c.revenue.reduce((s, r) => s + r.p_deals * r.p_avg, 0), t.revenue, 0.05, at); near([...c.marketing, ...c.non_marketing].reduce((s, r) => s + r.p_cost, 0), t.cost, 0.05, at);
}
const edit = (p, name, f) => { const q = structuredClone(p); f(q.sources.find((s) => s.source === name), q); return q; }, row = (p, n) => p.sources.find((s) => s.source === n);

test('a new quarter repeats its base, as a full quarter', () => {
  const three = pn.startPlan(ds, st, Q4); assert.deepEqual(three.base, { from: '2026-07', to: '2026-09' }); sound(three);
  assert.deepEqual([pn.dealsOf(row(three, 'PPC A')), pn.spendOf(row(three, 'PPC A'))], [20, 30000]); assert.equal(pn.planTotals(three).non, 60000);
  const two = pn.startPlan(ds, st, Q4, { from: '2026-08', to: '2026-09' }); sound(two); assert.equal(pn.spendOf(row(two, 'PPC A')), 30000); assert.equal(pn.dealsOf(row(two, 'PPC A')), 30);  // two months count for three
  assert.deepEqual(two.sources.map((s) => s.source), ['PPC A', 'SEO B', 'SELF GEN']);
});
test('a month still running is never in the base; an unfinished quarter before uses its finished months', () => {
  const q1 = parsePeriod('2027-Q1'), later = buildDataset({ ...X.raw, costs: [...X.raw.costs, ...['2026-10-31', '2026-11-30', '2026-12-31'].map((date) => ({ date, source: 'PPC A', cost: 9000 }))] }, st, '2026-12-26');
  assert.deepEqual(pn.defaultBase(later, q1), { from: '2026-10', to: '2026-11' }); assert.ok(!pn.baseChoices(later, q1).includes('2026-12'));
});
test('quarters saved before the planner keep their totals', () => {
  for (const period of quarterOptions(ds.start, ds.today)) for (const lb of ['last_quarter', 'all']) for (const make of [classic.prefill, classic.prefillActuals]) {
    const p = make(ds, period, st, { ...classic.newProjection(period.key, st), lookback: lb }), t = classic.totals(p, classic.sourceRows(p, classic.backbone(ds, p, period))), n = pn.openPlan(JSON.parse(JSON.stringify(p)), ds, period), u = pn.planTotals(n), at = `${period.key} ${lb} ${make.name}`;
    sound(n, at); near(u.revenue, t.revenue, 0.05, at); near(u.cost, t.cost, 0.05, at); near(u.deals, t.deals, 0, at);
  }
});
test('edits: every number follows, and they always add up', () => {
  const p = pn.startPlan(ds, st, Q4), cpd = row(p, 'PPC A').cpd, avg = pn.avgOf(row(p, 'PPC A'));
  let q = edit(p, 'PPC A', (s) => pn.setDeals(s, 25)); sound(q); near(pn.spendOf(row(q, 'PPC A')), 37500);  // the owner's test: 25 deals -> $37,500
  q = edit(p, 'PPC A', (s) => pn.setSpend(s, 40000)); sound(q); assert.equal(pn.dealsOf(row(q, 'PPC A')), Math.round(40000 / cpd)); near(pn.spendOf(row(q, 'PPC A')), 27 * cpd);
  q = edit(p, 'PPC A', (s) => pn.setAvg(s, avg * 2)); sound(q); near(pn.revenueOf(row(q, 'PPC A')), 20 * avg * 2, 0.05); assert.equal(pn.spendOf(row(q, 'PPC A')), 30000);
  q = edit(p, 'PPC A', (s) => pn.setCpd(s, 2000)); sound(q); assert.equal(pn.spendOf(row(q, 'PPC A')), 40000); assert.equal(pn.dealsOf(row(q, 'PPC A')), 20);
  q = edit(p, 'PPC A', (s) => pn.setRevenue(s, avg * 30)); sound(q); assert.equal(pn.dealsOf(row(q, 'PPC A')), 30);
  q = edit(p, 'PPC A', (s) => { pn.setMonthDeals(s, 0, 12); }); sound(q); assert.equal(row(q, 'PPC A').deals[0], 12); near(row(q, 'PPC A').spend[0], 10000 + 5 * cpd, 0.02);
  q = edit(p, 'PPC A', (s) => pn.setMonthSpend(s, 1, 0)); sound(q); q = edit(p, 'PPC A', (s) => { pn.setDeals(s, 0); pn.setDeals(s, 4); }); sound(q); assert.equal(pn.dealsOf(row(q, 'PPC A')), 4); near(pn.spendOf(row(q, 'PPC A')), 4 * cpd);
  q = edit(p, 'PPC A', (s) => { pn.setExitDeals(s, 0, 9); pn.setExitAvg(s, 0, 1234); pn.addExit(s, 'Buy & Hold'); pn.removeExit(s, 1); }); sound(q);
  q = edit(p, 'PPC A', (s, all) => { pn.addSource(all, 'New X', null); const x = row(all, 'New X'); pn.setSpend(x, 9000); pn.setDeals(x, 3); pn.setAvg(x, 20000); }); sound(q); assert.deepEqual([pn.spendOf(row(q, 'New X')), pn.revenueOf(row(q, 'New X'))], [9000, 60000]);
});
test('a thousand random edits never break the plan', () => {
  let seed = 11; const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; }; let p = pn.startPlan(ds, st, Q4);
  for (let i = 0; i < 1000; i += 1) { const s = p.sources[rnd(p.sources.length)], n = rnd(40); [() => pn.setDeals(s, n), () => pn.setSpend(s, n * 1700), () => pn.setAvg(s, n * 900), () => pn.setCpd(s, n * 200), () => pn.setRevenue(s, n * 9000), () => pn.setMonthDeals(s, rnd(3), n % 9), () => pn.setMonthSpend(s, rnd(3), n * 500), () => s.exits.length && pn.setExitDeals(s, rnd(s.exits.length), n % 7), () => s.exits.length > 1 && pn.removeExit(s, rnd(s.exits.length)), () => pn.addExit(s, 'Novation'), () => pn.setNon(p.non[rnd(p.non.length)], n * 1000)][rnd(11)](); sound(p, `edit ${i}`); }
});
test('checks: one huge deal, a high month, spend with no revenue, each fixed in one click', () => {
  const raw = structuredClone(X.raw); raw.revenues.push({ id: 'big', date: '2026-09-20', address: 'x', source: 'PPC A', revenue: 245901, exit: 'Wholesale' }); raw.costs.find((c) => c.source === 'ACQ Payroll' && c.date.startsWith('2026-09')).cost = 60000; raw.costs.push({ id: 'n', date: '2026-09-30', source: 'New D', cost: 4000 });
  const d = buildDataset(raw, st, X.today), p = pn.startPlan(d, st, Q4), found = pn.checkBase(d, st, p, Q4), ids = found.map((c) => c.id.split('|')[0]); for (const k of ['deal', 'cost', 'spend', 'few']) assert.ok(ids.includes(k), k);
  const q = structuredClone(p); for (const c of found) { c.apply(q); q.fixed.push(c.id); } sound(q); assert.equal(row(q, 'PPC A').exits.find((e) => e.exit === 'Wholesale').avg, 15000); assert.equal(pn.planTotals(q).non, 60000); assert.equal(row(q, 'New D'), undefined);
  assert.ok(pn.checkBase(d, st, q, Q4).every((c) => c.done));
});
test('close the gap: reaches the target, respects locks and caps, says what is left', () => {
  const p = pn.startPlan(ds, st, Q4), now = pn.planTotals(p); p.target = { kind: 'profit', value: Math.round(now.profit + 60000) };
  for (const how of ['mix', 'best']) { const r = pn.closeGap(p, ds, st, how); sound(r.plan); assert.equal(r.left, 0); assert.ok(r.totals.profit >= p.target.value); assert.ok(r.extra <= 0.5 * 33000 + 1); }
  const locked = structuredClone(p); row(locked, 'PPC A').locked = true; const r = pn.closeGap(locked, ds, st); assert.equal(pn.dealsOf(row(r.plan, 'PPC A')), 20); assert.ok(r.left > 0);
  p.target.value = 9e6; assert.ok(pn.closeGap(p, ds, st).left > 0); p.target = { kind: 'deals', value: now.deals + 3 }; assert.equal(pn.closeGap(p, ds, st).totals.deals, now.deals + 3); assert.equal(pn.closeGap({ ...p, target: { kind: 'profit', value: null } }, ds, st).lines.length, 0);
});
test('a malformed plan is refused', () => { const p = pn.startPlan(ds, st, Q4); for (const f of [(x) => { x.sources[0].deals = [1, 2]; }, (x) => { x.sources[0].exits[0].deals += 1; }, (x) => { x.non[0].cost[0] = NaN; }, (x) => { x.sources.push(x.sources[0]); }, (x) => { x.quarter_id = 'Q9'; }]) { const q = structuredClone(p); f(q); assert.throws(() => pn.normalizePlan(q)); } });
test('the worked example in Help is what the planner really does', () => {
  const rows = readFileSync(new URL('../app/help.js', import.meta.url), 'utf8').match(/export const EXAMPLE = (\[[\s\S]*?\]);\n/)[1], usd = (x) => `$${Math.round(x).toLocaleString('en-US')}`;
  const edits = { Deals: (s) => pn.setDeals(s, 15), Spend: (s) => pn.setSpend(s, 110000), 'Cost Per Deal': (s) => pn.setCpd(s, 7000), 'Average Deal': (s) => pn.setAvg(s, 22000), Revenue: (s) => pn.setRevenue(s, 300000) };
  for (const r of Function(`return ${rows}`)()) { const s = { source: 'S', kind: 'marketing', cpd: 8000, deals: [4, 4, 4], spend: [32000, 32000, 32000], exits: [{ exit: 'Wholesale', deals: 12, avg: 20000 }] }; edits[r[0]](s); assert.deepEqual(r.slice(2), [String(pn.dealsOf(s)), usd(pn.spendOf(s)), usd(s.cpd), usd(pn.avgOf(s)), usd(pn.revenueOf(s))], r[0]); }
  const s = { source: 'S', kind: 'marketing', cpd: 1, deals: [0, 0, 0], spend: [0, 0, 0], exits: [] }; pn.setDeals(s, 13); assert.deepEqual(s.deals, [5, 4, 4]);
});
