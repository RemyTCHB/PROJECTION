import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRow, pack, parseDate, parseMoney, shardOf, unpack } from '../engine/rows.js';
import { checkColors, cleanHex, colorOf, suggested } from '../engine/colors.js';
import { leadKey } from '../engine/keys.js';
import { webConfig } from '../api/[op].js';
import { FULL, NONE, PRESETS, cleanGrant, membersOf, permsFor, presetOf } from '../engine/access.js';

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
test('access: what each choice gives, and no money means no cost pages', () => {
  const people = { 'v@x.com': { name: 'V', ...PRESETS.view.grant }, 'e@x.com': { name: 'E', ...PRESETS.edit.grant }, 'n@x.com': { name: 'N', ...PRESETS.edit.grant, money: false }, 'old@x.com': { ...FULL, pta: 'view', odd: 1 } }, of = (email) => permsFor({ people }, { email });
  assert.deepEqual([of('v@x.com').costs, of('v@x.com').settings, of('v@x.com').manage], ['view', 'none', false]); assert.deepEqual([of('e@x.com').projections, of('e@x.com').manage], ['edit', false]); assert.deepEqual([of('n@x.com').projections, of('n@x.com').revenues, of('n@x.com').reads.costs], ['none', 'edit', false]);
  assert.equal(of('stranger@x.com').any, false); assert.equal(permsFor(null, { email: 'o@x.com', owner: true }).manage, true); assert.deepEqual(membersOf({ people }).map((m) => presetOf(m.grant)).sort(), ['custom', 'custom', 'edit', 'view']); assert.equal(presetOf({ ...NONE, revenues: 'edit' }), 'custom');
  assert.throws(() => cleanGrant({ costs: 'all' })); assert.ok(!('kpis' in cleanGrant({ kpis: 'edit' }))); assert.equal(of('old@x.com').reads.kpis, true);
});
test('access: every page on its own; the PTA brings its KPIs and deals, never the costs', () => {
  const of = (g) => permsFor({ people: { 'a@x.com': { name: 'A', ...NONE, ...g } } }, { email: 'a@x.com' }), books = of({ projections: 'view', costs: 'edit', revenues: 'edit' }), goals = of({ pta: 'view' });
  assert.deepEqual([books.projections, books.costs, books.revenues, books.settings, books.money, books.reads.projections], ['view', 'edit', 'edit', 'none', true, true]); assert.deepEqual([goals.any, goals.pta, goals.money, goals.reads], [true, 'view', false, { costs: false, revenues: true, kpis: true, projections: false }]); assert.equal(goals.kpis, 'none'); assert.equal(of({ pta: 'edit' }).kpis, 'edit'); assert.equal(books.reads.kpis, false);; assert.equal(presetOf({ ...NONE, pta: 'view' }), 'pta');
});
test('colors: suggestions are steady, and a picked one wins', () => { assert.equal(suggested('source', 'Brand New'), suggested('source', 'Brand New')); assert.equal(colorOf({ colors: {} }, 'exit', 'Wholesale'), '#109648'); assert.equal(colorOf({ colors: { 'exit|Wholesale': '#112233' } }, 'exit', 'Wholesale'), '#112233'); assert.deepEqual(['#ABC', 'a1b2c3', 'red', ''].map(cleanHex), ['#aabbcc', '#a1b2c3', '', '']); assert.ok(checkColors({ 'source|A': '#112233' }) && !checkColors({ 'source|A': 'x' })); });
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
