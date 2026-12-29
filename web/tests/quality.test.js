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

test('Fix & Flip splits into a purchase and a sale; only a single 2026 deal is asked about', async () => {
  const { sortFlips, exitChoices } = await import('../engine/flips.js'), { DEFAULT_SETTINGS } = await import('../engine/config.js'), { buildDataset: build } = await import('../engine/dataset.js'), { qualityChecks: check } = await import('../engine/quality.js'), { renamePlan, renameSettings } = await import('../engine/rename.js');
  const d = (id, date, address, exit = 'Fix & Flip', revenue = 1) => ({ id, date, address, exit, revenue, source: 'S' }), rows = [d('a', '2026-03-01', '1 Oak Street, X'), d('b', '2026-06-01', '1 Oak St'), d('c', '2026-04-01', '2 Elm St'), d('d', '2027-02-01', '3 Fir St'), d('e', '2026-02-01', '4 Bay Rd', 'Wholesale'), d('f', '2026-09-01', '4 Bay Rd'), d('g', '2026-05-01', '5 Ash St', 'Fix & Flip Sale')], st = DEFAULT_SETTINGS;
  const got = Object.fromEntries([...sortFlips(rows, st)].map(([r, e]) => [r.id, e])); assert.deepEqual(got, { a: 'Fix & Flip Purchase', b: 'Fix & Flip Sale', c: 'Fix & Flip', d: 'Fix & Flip Purchase', f: 'Fix & Flip Sale' });
  const raw = { costs: [], revenues: rows, kpis: [] }, ds = build(raw, st, '2027-03-01'), found = check(raw, ds, st), of = (c) => found.find((g) => g.code === c)?.items || []; assert.equal(ds.revenues.find((r) => r.id === 'g').exit, 'Fix & Flip Sale');
  assert.deepEqual(of('flip_part').map((i) => i.id), ['flip_part|c']); assert.equal(of('flip_part')[0].fixes[1].ops.save.revenues[0].exit, 'Fix & Flip Sale'); assert.deepEqual(of('flip_before').map((i) => i.id), ['flip_before|e|f']); assert.equal(of('same_address').length, 0); assert.equal(of('unknown_exit').length, 0);
  assert.deepEqual(exitChoices(st, []).slice(3, 6), ['Fix & Flip', 'Fix & Flip Purchase', 'Fix & Flip Sale']);
  const now = { ...st, ...renameSettings(st, 'Fix & Flip', 'Flips', 'exit', rows) }; assert.deepEqual(exitChoices(now, []).slice(3, 6), ['Flips', 'Flips Purchase', 'Flips Sale']); assert.equal(renamePlan({ sources: [{ source: 'S', exits: [{ exit: 'Fix & Flip Sale' }] }] }, 'Fix & Flip', 'Flips', 'exit').sources[0].exits[0].exit, 'Flips Sale');
});
