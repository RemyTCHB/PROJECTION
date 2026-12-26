// Projecting a quarter from its projection base: the actuals of the quarter before (or a longer window).
// Per source you type ONE number and the rest follows from the base's cost per deal and average deal, in whole deals:
//   spend -> deals = round(spend ÷ cost per deal) · revenue -> deals = round(revenue ÷ avg deal) · deals -> as typed
//   exits -> deals = the sum of its exit rows · manual -> spend, deals and revenue each typed
// then spend = deals × cost per deal. The deals go onto the source's exit rows in their current mix.
import { BLOCKS, FOLLOW_UP, RENAMED_EXITS, blockOf } from './config.js';
import { costCompleteMonths, inMonths, ratio, round2, sortedGroups, sum, uniq } from './core.js';
import { lastDay, monthLabel, monthRange, periodOf } from './periods.js';

// ---------- the saved payload (same shape the Streamlit version saved, so its backups import as they are)
export const clone = (x) => structuredClone(x);
export const revenueOf = (r) => r.p_deals * r.p_avg;
export const driver = (kind = 'exits', value = 0, typed = false, more = {}) => ({ kind, value, typed, spend: 0, deals: 0, revenue: 0, ...more });
const costLine = (source, p_cost = 0) => ({ source, p_cost });
const exitLine = (source, exit, p_deals = 0, p_avg = 0) => ({ block: blockOf(exit), source, exit, p_deals, p_avg });
export function newProjection(quarter_id, st) {
  return { quarter_id, marketing: [], non_marketing: st.non_marketing.map((s) => costLine(s)), revenue: [], lookback: st.lookback_default || 'last_quarter',
    lookback_from: null, lookback_to: null, profit_target: null, drivers: {} };
}
const finite = (v, what) => { const n = Number(v ?? 0); if (!Number.isFinite(n)) throw new Error(`${what} isn't a number.`); return n; };
const str = (v, what) => { if (typeof v !== 'string' || !v || v.length > 200) throw new Error(`${what} is missing or too long.`); return v; };
/** A clean copy of a saved or imported payload; throws on anything malformed. */
export function normalize(x) {
  if (!x || typeof x !== 'object' || !/^\d{4}-Q[1-4]$/.test(x.quarter_id || '')) throw new Error('Not a projection: no quarter.');
  const list = (v) => { if (v != null && !Array.isArray(v)) throw new Error('Not a projection: bad list.'); return v || []; };
  const costs = (v) => list(v).map((c) => costLine(str(c.source, 'Source'), finite(c.p_cost, 'Cost')));
  const kinds = ['spend', 'revenue', 'deals', 'exits', 'manual'], month = (v) => (v == null ? null : /^\d{4}-\d\d$/.test(v) ? v : (() => { throw new Error('Bad month.'); })());
  const drivers = {};
  for (const [s, d] of Object.entries(x.drivers || {})) {
    if (!kinds.includes(d.kind)) throw new Error('Bad driver.');
    drivers[str(s, 'Source')] = driver(d.kind, finite(d.value, 'Value'), Boolean(d.typed), { spend: finite(d.spend, 'Spend'), deals: finite(d.deals, 'Deals'), revenue: finite(d.revenue, 'Revenue') });
  }
  const lookback = x.lookback || 'last_quarter';
  if (!['last_quarter', 'last_2_quarters', 'all', 'custom'].includes(lookback)) throw new Error('Bad projection base.');
  return { quarter_id: x.quarter_id, marketing: costs(x.marketing), non_marketing: costs(x.non_marketing),
    revenue: list(x.revenue).map((r) => { const e = RENAMED_EXITS[r.exit] || r.exit; return exitLine(str(r.source, 'Source'), str(e, 'Exit'), finite(r.p_deals, 'Deals'), finite(r.p_avg, 'Avg')); }),
    lookback, lookback_from: month(x.lookback_from), lookback_to: month(x.lookback_to), profit_target: x.profit_target == null ? null : finite(x.profit_target, 'Target'), drivers };
}
export const projectedSources = (p) => new Set([...p.marketing.map((c) => c.source), ...p.revenue.map((r) => r.source).filter((s) => s !== FOLLOW_UP)]);
export const hasNumbers = (p) => [...p.marketing, ...p.non_marketing].some((c) => c.p_cost) || p.revenue.some((r) => r.p_deals) || Object.values(p.drivers).some((d) => d.typed && d.value);
export const isEmpty = (p) => !p.marketing.length && !p.revenue.length && !Object.keys(p.drivers).length;

// ---------- the base
export function monthsText(months) { return !months.length ? 'no complete months' : months.length === 1 ? monthLabel(months[0]) : `${monthLabel(months[0])} – ${monthLabel(months.at(-1))}`; }
/** Only cost-complete months before the quarter starts, so a quarter never learns from itself. */
export function historyMonths(ds, period, p) {
  const before = costCompleteMonths(ds).filter((m) => lastDay(m) < period.start), have = new Set(before);
  if (p.lookback === 'custom') return p.lookback_from && p.lookback_to ? monthRange(p.lookback_from, p.lookback_to).filter((m) => have.has(m)) : [];
  if (p.lookback === 'all') return before;
  const quarters = uniq(before.map((m) => periodOf(m, 'quarter').key)).map((k) => before.filter((m) => periodOf(m, 'quarter').key === k)).filter((g) => g.length === 3);
  return quarters.slice(p.lookback === 'last_2_quarters' ? -2 : -1).flat();
}
function unitOf(ds, source, months, longer, pick) {
  const q = months.length / 3 || 1, take = (rows, ms) => inMonths(rows, ms).filter((r) => pick(r.source));
  const revs = take(ds.revenues, months), own = source !== FOLLOW_UP;
  let cost = sum(take(ds.costs, months), (r) => r.cost); const deals = revs.length, revenue = sum(revs, (r) => r.revenue);
  const exits = Object.fromEntries(sortedGroups(revs.filter((r) => r.exit), (r) => r.exit).map(([e, g]) => [e, [g.length / q, sum(g, (r) => r.revenue) / g.length]]));
  let cpd = ratio(cost, deals), avg = ratio(revenue, deals), fallback = false;
  if (!deals) {  // no deals in the base: the longer window's cost per deal and avg deal, only for numbers you type
    const lr = take(ds.revenues, longer), lc = sum(take(ds.costs, longer), (r) => r.cost);
    cpd = ratio(lc, lr.length); avg = ratio(sum(lr, (r) => r.revenue), lr.length); fallback = lr.length > 0;
    if (!lc && !cost) cpd = 0;
  }
  if (!own) { cost = 0; cpd = 0; }  // Follow Up has no spend of its own
  return { source, cost: cost / q, leads: own ? take(ds.leads, months).length / q : 0, deals: deals / q, revenue: revenue / q, cpd, avg, fallback, exits };
}
const emptyUnit = (source) => ({ source, cost: 0, leads: 0, deals: 0, revenue: 0, cpd: null, avg: null, fallback: false, exits: {} });
export function backbone(ds, p, period) {
  const months = historyMonths(ds, period, p), longer = costCompleteMonths(ds).filter((m) => lastDay(m) < period.start), units = {}, on = projectedSources(p);
  for (const c of p.marketing) units[c.source] = unitOf(ds, c.source, months, longer, (s) => s === c.source);
  units[FOLLOW_UP] = unitOf(ds, FOLLOW_UP, months, longer, (s) => !on.has(s));
  return { months, longer, units, label: monthsText(months), quarters: months.length / 3 };
}

// ---------- whole deals
export const whole = (x) => Math.max(0, Math.floor(x + 0.5 + 1e-9));
/** `total` whole deals split in proportion to the weights (largest remainder; equal split if all are 0). */
export function spread(total, weights) {
  if (!weights.length) return [];
  let w = weights; if (sum(w, (x) => x) <= 0) w = w.map(() => 1);
  const s = sum(w, (x) => x), raw = w.map((x) => (total * x) / s), out = raw.map((x) => Math.floor(x + 1e-9));
  const order = raw.map((_, i) => i).sort((a, b) => (out[a] - raw[a]) - (out[b] - raw[b]) || w[b] - w[a]);
  for (const i of order.slice(0, Math.max(0, total - sum(out, (x) => x)))) out[i] += 1;
  return out;
}
/** {spend, deals, revenue} for a source from its driver, its base and its exit rows. */
export function derive(d, unit, allocated, allocatedRevenue = 0) {
  if (d.kind === 'manual') return { spend: d.spend, deals: d.deals, revenue: d.revenue };
  let { cpd, avg } = unit; const v = d.value;
  if (unit.fallback && !d.typed) { cpd = null; avg = null; }  // the pre-filled base repeats what happened
  const deals = d.kind === 'spend' ? (cpd ? whole(v / cpd) : null) : d.kind === 'revenue' ? (avg ? whole(v / avg) : null) : d.kind === 'deals' ? whole(v) : allocated;
  if (deals == null) return { spend: d.kind === 'spend' ? v : null, deals: null, revenue: d.kind === 'revenue' ? v : null };
  return { spend: cpd == null ? null : deals * cpd, deals, revenue: allocatedRevenue + (deals - allocated) * (avg || 0) };
}
const linesOf = (p, s) => p.revenue.filter((r) => r.source === s);
export function sourceRows(p, bb) {
  const saved = Object.fromEntries(p.marketing.map((c) => [c.source, c.p_cost])), out = [];
  for (const s of [...p.marketing.map((c) => c.source), FOLLOW_UP]) {
    const lines = linesOf(p, s);
    if (s === FOLLOW_UP && !lines.length && !p.drivers[s]) continue;
    const unit = bb.units[s] || emptyUnit(s), allocated_deals = sum(lines, (r) => r.p_deals), allocated_revenue = sum(lines, revenueOf);
    const d = p.drivers[s] || (saved[s] ? driver('spend', saved[s], true) : driver()), x = derive(d, unit, allocated_deals, allocated_revenue);
    const row = { source: s, kind: s === FOLLOW_UP ? 'follow_up' : unit.cpd === 0 ? 'no_cost' : 'marketing', unit, driver: d, ...x, allocated_deals, allocated_revenue,
      unallocated: x.deals == null ? null : x.deals - allocated_deals };
    row.notes = notes(row); out.push(row);
  }
  return out;
}
const n0 = (x) => Math.round(x).toLocaleString('en-US');
function notes(r) {
  const out = [], d = r.driver;
  if (d.typed && ['spend', 'revenue'].includes(d.kind) && r.deals != null) out.push(`Typed ${d.kind} $${n0(d.value)} → ${n0(r.deals)} whole deals`);
  if (r.unit.fallback) out.push(d.typed ? 'Cost per deal and avg deal from the longer window (no deals in the base)' : "No deals in the base: type its spend or deals to use the longer window's cost per deal");
  else if (r.deals == null) out.push('No history: tick Manual and type its spend, deals and revenue');
  if (r.unallocated != null && Math.abs(r.unallocated) >= 0.05) out.push(`${r.unallocated > 0 ? '+' : ''}${n0(r.unallocated)} deals with no exit row (add one in table 2)`);
  return out;
}
export function syncCosts(p, bb) {
  const spend = Object.fromEntries(sourceRows(p, bb).map((r) => [r.source, r.spend]));
  for (const c of p.marketing) c.p_cost = round2(spend[c.source] || 0);
}
function sortRows(p) {
  const order = Object.fromEntries(p.marketing.map((c, i) => [c.source, i])), at = (r) => (r.source === FOLLOW_UP ? 1e6 : order[r.source] ?? 999);
  p.revenue.sort((a, b) => at(a) - at(b));
}
/** Put a source's whole deals on its exit rows in their current mix; rows with no deals yet take the base's mix. */
function place(p, source, deals, unit) {
  const lines = linesOf(p, source); let w = lines.map((r) => r.p_deals);
  if (!sum(w, (x) => x) && unit && Object.keys(unit.exits).length) {
    const have = new Set(lines.map((r) => r.exit));
    for (const [e, [, a]] of Object.entries(unit.exits)) if (!have.has(e)) { const x = exitLine(source, e, 0, round2(a || 0)); p.revenue.push(x); lines.push(x); }
    w = lines.map((r) => (unit.exits[r.exit] || [0])[0]);
  }
  spread(deals, w).forEach((n, i) => { lines[i].p_deals = n; });
  sortRows(p);
}
/** After a source's number changes, its exit rows follow its new deals. */
export function link(p, source, bb) {
  const d = p.drivers[source], unit = bb.units[source];
  if (!d || d.kind === 'exits') return;
  if (d.kind === 'manual') {  // each exit keeps its own avg, scaled so the rows add up to the typed revenue
    place(p, source, whole(d.deals), unit);
    const lines = linesOf(p, source), rev = sum(lines, revenueOf);
    if (rev) for (const r of lines) r.p_avg = round2((r.p_avg * d.revenue) / rev);
    else if (d.deals) for (const r of lines) r.p_avg = round2(d.revenue / d.deals);
    return;
  }
  const lines = linesOf(p, source), { deals } = derive(d, unit || emptyUnit(source), sum(lines, (r) => r.p_deals), sum(lines, revenueOf));
  if (deals != null) place(p, source, deals, unit);
}
/** Put back in step every source whose exit rows don't add up to its deals. Returns their names. */
export function relink(p, bb) {
  const fixed = [];
  for (const r of sourceRows(p, bb)) {
    const d = p.drivers[r.source], lines = linesOf(p, r.source);
    if (!d || d.kind === 'exits' || r.deals == null) continue;
    if ((lines.length || Object.keys(r.unit.exits).length) && (Math.abs(r.unallocated) >= 0.5 || lines.some((x) => !Number.isInteger(x.p_deals)))) { link(p, r.source, bb); fixed.push(r.source); }
  }
  if (fixed.length) syncCosts(p, bb);
  return fixed;
}

// ---------- edits
export function setDriver(p, source, kind, value, bb) { p.drivers[source] = driver(kind, Number(value), true); link(p, source, bb); syncCosts(p, bb); }
export function setManual(p, source, bb, typed = {}) {
  let d = p.drivers[source];
  if (!d || d.kind !== 'manual') { const r = sourceRows(p, bb).find((x) => x.source === source); d = driver('manual', 0, true, { spend: r?.spend || 0, deals: r?.deals || 0, revenue: r?.revenue || 0 }); }
  if (typed.spend != null) d.spend = Number(typed.spend);
  if (typed.deals != null) d.deals = whole(typed.deals);
  if (typed.revenue != null) d.revenue = Number(typed.revenue);
  p.drivers[source] = d;
  if (typed.deals != null || typed.revenue != null) link(p, source, bb);
  syncCosts(p, bb);
}
/** An exit row edit: changing its deals makes the rows set the source's deals. */
export function editExit(p, line, bb, { deals = null, avg = null, revenue = null } = {}) {
  if (avg != null) line.p_avg = Number(avg);
  if (deals != null) line.p_deals = whole(deals);
  if (revenue != null && line.p_avg) line.p_deals = whole(revenue / line.p_avg);
  const d = p.drivers[line.source], lines = linesOf(p, line.source);
  if (d?.kind === 'manual') { d.deals = sum(lines, (r) => r.p_deals); d.revenue = sum(lines, revenueOf); } else if (deals != null || revenue != null) p.drivers[line.source] = driver('exits', 0, true);
  syncCosts(p, bb);
}
/** Sources table edits {source: {Manual, spend, revenue, deals, remove}}: Deals wins over Revenue over Spend. */
export function applySources(p, bb, edits, noHistory) {
  const drop = new Set();
  for (const [s, ch] of Object.entries(edits)) {
    if (ch.remove) { drop.add(s); continue; }
    const typed = Object.fromEntries(['spend', 'revenue', 'deals'].filter((k) => ch[k] != null && !(s === FOLLOW_UP && k === 'spend')).map((k) => [k, ch[k]]));
    const manual = s !== FOLLOW_UP && (ch.manual ?? p.drivers[s]?.kind === 'manual'), any = Object.keys(typed).length > 0;
    if (manual || (any && noHistory.has(s))) { setManual(p, s, bb, typed); continue; }
    if (ch.manual === false) setDriver(p, s, 'exits', 0, bb);
    for (const k of ['spend', 'revenue', 'deals']) if (k in typed) setDriver(p, s, k, typed[k], bb);
  }
  if (drop.size) { p.marketing = p.marketing.filter((c) => !drop.has(c.source)); p.revenue = p.revenue.filter((r) => !drop.has(r.source)); for (const s of drop) delete p.drivers[s]; }
}
/** Exit table edits {index: {deals, avg, revenue, remove}}. */
export function applyExits(p, bb, edits) {
  const rows = Object.entries(edits).map(([i, ch]) => [p.revenue[Number(i)], ch]).filter(([l]) => l), drop = new Set();
  for (const [line, ch] of rows) if (ch.remove) drop.add(line); else editExit(p, line, bb, ch);
  if (drop.size) { p.revenue = p.revenue.filter((r) => !drop.has(r)); syncCosts(p, bb); }
}
export function splitByMix(p, source, bb) {
  const r = sourceRows(p, bb).find((x) => x.source === source);
  if (!r || r.deals == null || !Object.keys(r.unit.exits).length) return;
  for (const x of linesOf(p, source)) x.p_deals = 0;
  place(p, source, whole(r.deals), r.unit); syncCosts(p, bb);
}
export function addSource(p, source) { if (source && ![...p.marketing, ...p.non_marketing].some((c) => c.source === source)) p.marketing.push(costLine(source)); }
export function addExitRow(p, source, exit) { if (!p.revenue.some((r) => r.source === source && r.exit === exit)) { p.revenue.push(exitLine(source, exit)); sortRows(p); } }
export function reorder(p, order) {
  const pos = Object.fromEntries(order.map((s, i) => [s, i])); const at = (c) => pos[c.source] ?? order.length;
  p.marketing.sort((a, b) => at(a) - at(b)); sortRows(p);
}
export function moveExit(p, i, j) { const [x] = p.revenue.splice(i, 1); p.revenue.splice(j, 0, x); sortRows(p); }
export function usePlan(p, plan, bb) { for (const x of plan.lines) { p.drivers[x.source] = driver('deals', whole(x.deals), true); link(p, x.source, bb); } syncCosts(p, bb); }

// ---------- how a quarter starts
const shell = (st, base) => ({ ...newProjection(base.quarter_id, st), non_marketing: [], lookback: base.lookback, lookback_from: base.lookback_from, lookback_to: base.lookback_to, profit_target: base.profit_target });
const costOf = (rows, name) => sum(rows.filter((r) => r.source === name), (r) => r.cost);
const byBlockExit = (a, b) => BLOCKS.indexOf(a.block) - BLOCKS.indexOf(b.block) || (a.exit < b.exit ? -1 : a.exit > b.exit ? 1 : 0);
/** The base repeated: every active source, Follow Up for the rest, and the non-marketing lines, per quarter. */
export function prefill(ds, period, st, base) {
  const p = shell(st, base), months = historyMonths(ds, period, p), q = months.length / 3 || 1, costs = inMonths(ds.costs, months);
  for (const s of uniq(st.active_sources)) { p.marketing.push(costLine(s)); const c = costOf(costs, s); if (c > 0) p.drivers[s] = driver('spend', round2(c / q)); }
  const on = new Set(p.marketing.map((c) => c.source)), got = new Map();
  for (const [, g] of sortedGroups(inMonths(ds.revenues, months).filter((r) => r.exit), (r) => `${r.source}\u0000${r.exit}`)) {
    const s = on.has(g[0].source) ? g[0].source : FOLLOW_UP, k = `${s}\u0000${g[0].exit}`;
    if (!got.has(k)) { const l = exitLine(s, g[0].exit); got.set(k, { l, n: 0, rev: 0 }); p.revenue.push(l); }
    const x = got.get(k); x.n += g.length; x.rev += sum(g, (r) => r.revenue);
  }
  p.revenue.sort(byBlockExit);
  for (const s of uniq(p.revenue.map((r) => r.source))) {
    const xs = linesOf(p, s).map((l) => got.get(`${s}\u0000${l.exit}`)), raw = xs.map((x) => x.n / q);
    spread(whole(sum(raw, (x) => x)), raw).forEach((n, i) => { xs[i].l.p_deals = n; xs[i].l.p_avg = round2(xs[i].rev / xs[i].n); });
  }
  sortRows(p);
  p.non_marketing = st.non_marketing.map((s) => costLine(s, round2(costOf(costs, s) / q)));
  syncCosts(p, backbone(ds, p, period)); return p;
}
/** A finished quarter as a copy of its own actuals (projected = actual), to edit back to what was projected. */
export function prefillActuals(ds, period, st, base) {
  const p = shell(st, base), costs = inMonths(ds.costs, period.months), non = new Set(st.non_marketing), active = uniq(st.active_sources);
  const own = [...active, ...sortedGroups(costs.filter((c) => !non.has(c.source)), (c) => c.source).filter(([s, g]) => sum(g, (r) => r.cost) && !active.includes(s)).map(([s]) => s)], on = new Set(own);
  p.marketing = own.map((s) => costLine(s));
  const revs = inMonths(ds.revenues, period.months).map((r) => ({ ...r, key: on.has(r.source) ? r.source : FOLLOW_UP }));
  p.revenue = sortedGroups(revs.filter((r) => r.exit), (r) => `${r.key}\u0000${r.exit}`).map(([, g]) => exitLine(g[0].key, g[0].exit, g.length, round2(sum(g, (r) => r.revenue) / g.length))).sort(byBlockExit);
  for (const s of own) { const g = revs.filter((r) => r.key === s); p.drivers[s] = driver('manual', 0, true, { spend: round2(costOf(costs, s)), deals: g.length, revenue: round2(sum(g, (r) => r.revenue)) }); }
  sortRows(p);
  p.non_marketing = st.non_marketing.map((s) => costLine(s, round2(costOf(costs, s))));
  syncCosts(p, backbone(ds, p, period)); return p;
}
export function addActiveSources(p, ds, period, st) {
  const have = new Set(p.marketing.map((c) => c.source)), fresh = prefill(ds, period, st, p), added = fresh.marketing.map((c) => c.source).filter((s) => !have.has(s));
  for (const s of added) { p.marketing.push(costLine(s)); if (fresh.drivers[s]) p.drivers[s] = fresh.drivers[s]; p.revenue.push(...linesOf(fresh, s)); }
  reorder(p, uniq(st.active_sources)); syncCosts(p, backbone(ds, p, period)); return added;
}
export function scaleProjection(p, f) { const x = clone(p); for (const c of [...x.marketing, ...x.non_marketing]) c.p_cost *= f; for (const r of x.revenue) r.p_deals *= f; return x; }
export function totals(p, rows) {
  const marketing = sum(rows.filter((r) => r.kind !== 'follow_up'), (r) => r.spend || 0), non_marketing = sum(p.non_marketing, (c) => c.p_cost);
  const revenue = sum(rows, (r) => r.revenue ?? r.allocated_revenue), deals = sum(rows, (r) => r.deals ?? r.allocated_deals);
  return { revenue, not_placed: revenue - sum(p.revenue, revenueOf), marketing, non_marketing, cost: marketing + non_marketing, profit: revenue - marketing - non_marketing, deals };
}
