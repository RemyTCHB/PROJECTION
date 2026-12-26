import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRow, pack, parseDate, parseMoney, shardOf, unpack } from '../engine/rows.js';
import { leadKey } from '../engine/keys.js';
import { webConfig } from '../api/[op].js';
import { DEFAULT_ACCESS, NONE, cleanAccess, permsFor } from '../engine/access.js';

test('dates people and spreadsheets write', () => {
  for (const [a, b] of [['11/30/2026', '2026-11-30'], ['1/2/26', '2026-01-02'], ['2026-1-5', '2026-01-05'], ['11/30/2026 2:05 PM', '2026-11-30T14:05:00'], ['2026-11-30T00:00:00', '2026-11-30'], [46054, '2026-02-01'], ['46054.5', '2026-02-01T12:00:00'], ['', ''], ['2/30/2026', null], ['soon', null], ['13/1/2026', null]]) assert.equal(parseDate(a), b, String(a));
});
test('amounts', () => { for (const [a, b] of [['$1,234.56', 1234.56], ['(500)', -500], ['-12', -12], ['−3', -3], [0, 0], ['', ''], ['12k', null], ['1-2', null]]) assert.equal(parseMoney(a), b, String(a)); });
test('a cleaned row keeps only known fields and the exact source', () => {
  const { row, errors } = cleanRow('revenues', { date: '3/4/2026', source: 'PPC  A ', revenue: '-5', exit: 'Novation Deal', phone: '555' });
  assert.deepEqual(errors, {}); assert.equal(row.source, 'PPC  A '); assert.equal(row.exit, 'Novation'); assert.ok(!('phone' in row));
  assert.deepEqual(unpack('revenues', 'x', pack(row)), { ...row, id: 'x' });
  assert.ok(cleanRow('costs', { date: '3/4/2026', source: 'A' }).errors.cost); assert.deepEqual(cleanRow('costs', { date: '3/4/2026', source: 'A', cost: '0' }).errors, {});
  assert.ok(cleanRow('kpis', { kpi: 'Lead' }).errors.created); assert.equal(shardOf('kpis', { created: '2026-03-01', date: '2026-05-01' }), '2026-03');
});
test('access: person beats role, and no money means no cost pages', () => {
  const c = cleanAccess({ roles: { ...DEFAULT_ACCESS.roles, lead: { ...NONE, projections: 'view', revenues: 'edit', quality: 'view' } }, people: { 'A@x.com': { revenues: 'none', money: true } } });
  const role = permsFor(c, { email: 'b@x.com', role: 'lead' }), own = permsFor(c, { email: 'a@x.com', role: 'lead' });
  assert.deepEqual([role.projections, role.revenues, role.reads.costs], ['none', 'edit', false]); assert.deepEqual([own.projections, own.revenues, own.reads.costs], ['view', 'none', true]);
  assert.equal(permsFor(c, { email: 'o@x.com', owner: true }).manage, true); assert.throws(() => cleanAccess({ roles: { lead: { costs: 'all' } } }));
  assert.ok(!('kpis' in cleanAccess({ roles: { lead: { kpis: 'edit' } } }).roles.lead)); assert.equal(role.reads.kpis, false);
});
test('Firebase settings are read as Firebase shows them', () => {
  const shown = `// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIza-x_1",
  authDomain: "demo.firebaseapp.com",
  projectId: "demo",
  appId: "1:2:web:3"
};`;
  const want = { apiKey: 'AIza-x_1', authDomain: 'demo.firebaseapp.com', projectId: 'demo', appId: '1:2:web:3' };
  assert.deepEqual(webConfig(shown), want); assert.deepEqual(webConfig(JSON.stringify(want)), want); assert.throws(() => webConfig('{ apiKey: "x" }'), /not complete/);
});
test('a GHL link becomes a one-way key', async () => { const k = await leadKey('https://app.gohighlevel.com/v2/location/L/contacts/detail/AbC123?x=1'); assert.match(k, /^[0-9a-f]{16}$/); assert.equal(k, await leadKey('/contacts/AbC123')); assert.equal(await leadKey(''), ''); });
