import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDataset } from '../engine/dataset.js';
import { DEFAULT_SETTINGS } from '../engine/config.js';
import { cleanRow } from '../engine/rows.js';
import { qualityChecks } from '../engine/quality.js';

const today = '2026-12-10', st0 = { ...DEFAULT_SETTINGS, active_sources: ['PPC A', 'Ghost', 'SEO B'], quality_done: [] };
let n = 0; const id = () => `2026~${String(n += 1).padStart(12, '0')}`, C = (date, source, cost) => ({ id: id(), v: 1, date, source, cost }), R = (date, source, revenue, exit = 'Wholesale', address = '') => ({ id: id(), v: 1, date, address, source, revenue, exit, agent: '', fus: '', acq: '', dispo: '', dispo_lm: '' });
const raw0 = () => ({ kpis: [], costs: [...['2026-10-31', '2026-11-30'].flatMap((d) => [C(d, 'ACQ Payroll', 100), C(d, 'SEO B', 5)]), C('2026-10-31', 'PPC A', 50), C('2026-11-27', 'Stray', 9), C('2026-11-30', 'Stray', 1)], revenues: [R('2026-11-02', 'PPC A', 10, 'Rental Sale'), R('2026-11-03', '', 10), R('2026-11-04', 'PPC A', 10, ''), R('2026-11-05', 'ppc a', 0), R('2026-11-06', 'SEO B ', -5), R('2027-01-01', 'SEO B', 7), R('2026-11-08', 'SEO B', 7, 'Novation', '1 A St, X'), R('2026-11-09', 'SEO B', 7, 'Wholesale', '1 A Street')] });
/** What the server and the live listener do with a fix. */
function apply(raw, st, ops) {
  const out = structuredClone(raw), s = { ...st, ...(ops.settings || {}) };
  for (const t of ['costs', 'revenues']) { for (const r of ops.save?.[t] || []) { const { row, errors } = cleanRow(t, r, r.id ? out[t].find((x) => x.id === r.id) : null); assert.deepEqual(errors, {}, JSON.stringify(r)); const i = out[t].findIndex((x) => x.id === r.id); if (i >= 0) out[t][i] = { ...row, id: r.id, v: r.v + 1 }; else out[t].push({ ...row, id: id(), v: 1 }); } for (const r of ops.remove?.[t] || []) out[t] = out[t].filter((x) => x.id !== r.id); }
  return [out, s];
}
const run = (raw, st) => qualityChecks(raw, buildDataset(raw, st, today), st), open = (g) => g.flatMap((x) => x.items.filter((i) => !i.done));

test('finds each problem', () => { const codes = run(raw0(), st0).map((g) => g.code); for (const c of ['missing_cost_lines', 'duplicate_cost', 'not_month_end', 'spend_not_active', 'blank_source', 'blank_exit', 'future_close', 'unknown_exit', 'active_not_found', 'name_spaces', 'near_duplicates', 'negative_revenue', 'zero_revenue', 'same_address']) assert.ok(codes.includes(c), c); });
test('every offered fix makes its own check go away', () => {
  const raw = raw0(); for (const g of run(raw, st0)) for (const i of g.items) {
    const tries = [...i.fixes.map((f) => [f.label, f.ops]), ...(i.input ? [[i.input.button, i.input.ops({ money: 1234, pick: i.input.options?.[0], date: '2026-11-15' }[i.input.type])]] : [])];
    for (const [label, ops] of tries) { const [r, s] = apply(raw, st0, ops); assert.ok(!open(run(r, s)).some((x) => x.id === i.id), `${g.code}: ${label}`); }
  }
});
test('saying it is right hides it, until the data changes', () => {
  const raw = raw0(), all = open(run(raw, st0)).map((i) => i.id), st = { ...st0, quality_done: all }; assert.equal(new Set(all).size, all.length); assert.equal(open(run(raw, st)).length, 0);
  raw.revenues[4].revenue = -9; assert.deepEqual(open(run(raw, st)).map((i) => i.id.split('|')[0]), ['negative_revenue']);
});
test('people who cannot see costs get no cost checks', () => { const codes = qualityChecks(raw0(), buildDataset(raw0(), st0, today), st0, false).map((g) => g.code); assert.ok(!codes.some((c) => /cost|spend|month_end/.test(c))); });
