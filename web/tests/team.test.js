// The PTA's numbers, and importing KPIs again without counting twice. All names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDataset } from '../engine/dataset.js';
import { matchKpis, sameTime } from '../engine/kpis.js';
import { AI, ANY, K, teamOf } from '../engine/team.js';
import { DEFAULT_SETTINGS } from '../engine/config.js';

const st = { ...DEFAULT_SETTINGS }, k = (kpi, date, more = {}) => ({ kpi, date, created: date.slice(0, 10), source: 'Web', acq: 'Pat Lane', fus: 'Sam Reed', quality: '', address: '1 Test Way', lk: 'a1', ...more }), deal = (revenue, fus, date = '2026-05-20') => ({ date, source: 'Web', exit: 'Wholesale', revenue, acq: 'Pat Lane', fus, address: '1 Test Way' });
const May = ['2026-05'];
test('PTA: each department has its own pool, and AI agents never count as people', () => {
  const raw = { costs: [], revenues: [deal(30000, 'Sam Reed'), deal(10000, ''), deal(5000, 'AI Caller')], kpis: [...Array(6)].map((_, i) => k('Offer Made', `2026-05-0${i + 1}T09:00:00`, { lk: `x${i}` })).concat([k('Contract Signed', '2026-05-09T10:28:25'), k('Appointment Set', '2026-05-08T08:00:00', { fus: 'AI Caller' })]) };
  const T = teamOf(buildDataset(raw, st, '2026-06-01'), st);
  assert.equal(T.count('acq', 'Pat Lane', K.offer, May), 6); assert.equal(T.count('acq', 'Pat Lane', K.signed, May), 1); assert.deepEqual(T.deals('acq', ANY, May), { deals: 3, revenue: 45000 }); assert.deepEqual(T.deals('fus', ANY, May), { deals: 2, revenue: 35000 });
  assert.deepEqual(T.deals('fus', AI, May), { deals: 1, revenue: 5000 }); assert.equal(T.count('fus', null, K.set, May), 0); assert.equal(T.count('fus', AI, K.set, May), 1); assert.deepEqual(T.pairDeals('Sam Reed', 'Pat Lane', May), { deals: 1, revenue: 30000 });
  assert.deepEqual(T.last, { kpi: K.signed, at: '2026-05-09T10:28:25' }); assert.equal(T.lastOf('acq', 'Pat Lane'), '2026-05-09T10:28:25');
});
test('importing again adds only what is new and updates what changed', () => {
  const have = [k('Lead', '2026-05-01T09:15:30', { created: '2026-05-01T09:15:30', id: '1', v: 3 }), k('Offer Made', '2026-05-02T09:15:30', { id: '2', v: 1 })], bare = ({ id, v, ...r }) => r, files = have.map(bare);
  const again = matchKpis(have, files); assert.deepEqual([again.fresh.length, again.changed.length, again.same], [0, 0, 2]);
  const next = matchKpis(have, [{ ...files[0], quality: 'Qualified', date: '2026-05-03T11:00:00', acq: '' }, files[1], k('Offer Made', '2026-05-02T14:00:00')]);
  assert.deepEqual([next.fresh.length, next.changed.length, next.same], [1, 1, 1]); assert.deepEqual([next.changed[0].id, next.changed[0].v, next.changed[0].quality, next.changed[0].acq], ['1', 3, 'Qualified', 'Pat Lane']);
  assert.ok(sameTime('2026-05-01', '2026-05-01T09:15:30')); assert.ok(sameTime('2026-05-01T09:15:00', '2026-05-01T09:15:30')); assert.ok(!sameTime('2026-05-01T09:15:10', '2026-05-01T09:15:30'));
});
import * as G from '../engine/goals.js';
test('goals: split the plan, follow each person\'s rates, and keep what was typed', () => {
  const kp = [], rev = []; let n = 0; const many = (count, kpi, name, month) => { for (let i = 0; i < count; i += 1) kp.push(k(kpi, `${month}-10T09:00:00`, { lk: `g${n += 1}`, acq: name })); }, closed = (count, name, month) => { for (let i = 0; i < count; i += 1) rev.push({ ...deal(1000, 'Sam Reed', `${month}-15`), acq: name, address: `${n += 1} Test Way` }); };
  for (const m of ['2026-03', '2026-04', '2026-05']) { many(20, 'Appointment Held', 'Pat Lane', m); many(10, 'Offer Made', 'Pat Lane', m); many(5, 'Contract Signed', 'Pat Lane', m); many(5, 'Appointment Set', 'Pat Lane', m); closed(3, 'Pat Lane', m); many(10, 'Appointment Held', 'Kim Vale', m); many(4, 'Offer Made', 'Kim Vale', m); closed(1, 'Kim Vale', m); }
  many(5, 'Offer Made', 'New Rep', '2026-05'); many(1, 'Offer Made', 'Pat Lane', '2026-06'); closed(5, 'Gone Rep', '2026-03');
  const ds = buildDataset({ costs: [], revenues: rev, kpis: kp }, st, '2026-06-20'), T = teamOf(ds, st), base = G.defaultBase(T, ds, '2026-Q3'); assert.equal(base[1], '2026-05'); const g0 = G.suggest(T, ['2026-03', '2026-05'], '2026-Q3', 20), by = (g, w) => g.rows.find((r) => r.role === 'acq' && r.name === w);
  assert.equal(G.dealsGiven(g0), 20); assert.equal(by(g0, 'Gone Rep'), undefined); assert.equal(by(g0, 'New Rep').goals.deals, 2); assert.deepEqual(by(g0, 'Pat Lane').goals, { held: 87, offer: 44, signed: 22, deals: 13 });  // 18 left, 9 to 3
  let g = G.setGoal(T, g0, by(g0, 'Pat Lane'), 'offer', 60); g = G.setGoal(T, g, by(g, 'Pat Lane'), 'deals', 9); assert.deepEqual(by(g, 'Pat Lane').goals, { held: 60, offer: 60, signed: 15, deals: 9 }); assert.equal(G.usual(T, g, by(g, 'Pat Lane'), 'offer'), 30); assert.equal(by(G.takeUsual(T, g, by(g, 'Pat Lane'), 'offer'), 'Pat Lane').goals.offer, 30);
  g = G.setMonth(g, by(g, 'Pat Lane'), 'deals', 0, 5); assert.equal(G.mismatched(g)[0].months, 11); assert.throws(() => G.cleanGoals(g), /add up/); assert.equal(by(G.matchQuarter(g, by(g, 'Pat Lane'), 'deals', 'months'), 'Pat Lane').goals.deals, 11); G.cleanGoals(G.matchQuarter(g, by(g, 'Pat Lane'), 'deals', 'even'));
  assert.deepEqual(G.evenly(16).reduce((a, b) => a + b), 16); assert.deepEqual(G.passed('2027-Q1', 0, '2027-01-31'), { share: 1, left: 0 }); assert.equal(G.passed('2027-Q1', null, '2026-12-30').share, 0); assert.equal(G.standing(40, 100, 0.5)[1], 'Close'); assert.equal(G.standing(30, 100, 0.5)[1], 'Behind');
});
