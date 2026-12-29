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
