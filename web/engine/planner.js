// The planner: one plan per quarter, kept by month. A quarter is its three months added up.
// Each source holds whole deals and spend per month, one cost per deal, and its exits (deals and average deal for the
// quarter). The numbers always agree: quarter spend = deals × cost per deal, revenue = deals × average deal.
//   plan = { v: 2, quarter_id, base: {from, to}, target: {kind, value}, sources: [{source, kind, cpd, deals: [3], spend: [3],
//            exits: [{exit, deals, avg}], locked}], non: [{source, cost: [3]}], fixed: [ids of base checks dealt with] }
import { FOLLOW_UP, KNOWN_EXITS, RENAMED_EXITS, blockOf } from './config.js';
import { inMonths, marketingNames, ratio, round2, sortedGroups, sum, uniq } from './core.js';
import { addMonths, lastDay, monthLabel, monthOf, monthRange, parsePeriod, periodOf } from './periods.js';
import * as classic from './plan.js';

const { spread, whole } = classic, clone = (x) => structuredClone(x), add = (xs) => sum(xs, (x) => x);
export const NOT_SET = 'Not Set';
const even = (total) => { const each = round2(total / 3); return [each, each, round2(total - 2 * each)]; };
/** Split money over the months in proportion to `w`, exact to the cent. */
function split(total, w) { const s = add(w); if (!(s > 0)) return even(total); const out = w.map((x) => round2((total * x) / s)); out[2] = round2(total - out[0] - out[1]); return out; }

// ---------- reading a plan
export const dealsOf = (s) => add(s.deals);
export const spendOf = (s) => round2(add(s.spend));
export const revenueOf = (s) => sum(s.exits, (e) => e.deals * e.avg);
export function avgOf(s) { const d = dealsOf(s); if (d) return revenueOf(s) / d; const w = s.exits.filter((e) => e.avg); return w.length ? sum(w, (e) => e.avg) / w.length : null; }
/** Totals for the quarter, or for one month (i = 0, 1, 2). Every deal of a source counts at its average. */
export function planTotals(p, i = null) {
  const at = (xs) => (i == null ? add(xs) : xs[i]), rows = p.sources.map((s) => ({ s, deals: at(s.deals), spend: at(s.spend), revenue: i == null ? revenueOf(s) : s.deals[i] * (avgOf(s) || 0) }));
  const revenue = sum(rows, (r) => r.revenue), marketing = sum(rows, (r) => r.spend), non = sum(p.non, (n) => at(n.cost)), deals = sum(rows, (r) => r.deals);
  return { revenue, marketing, non, cost: marketing + non, profit: revenue - marketing - non, deals, roas: ratio(revenue, marketing), margin: ratio(revenue - marketing - non, revenue) };
}
/** The shape the actuals views read. For one month, deals are that month's share of each exit. */
export function toClassic(p, i = null) {
  const share = (s) => (i == null ? 1 : ratio(s.deals[i], dealsOf(s)) || 0), own = p.sources.filter((s) => s.source !== FOLLOW_UP);
  return { quarter_id: p.quarter_id, drivers: {}, marketing: own.map((s) => ({ source: s.source, p_cost: i == null ? spendOf(s) : s.spend[i] })), non_marketing: p.non.map((n) => ({ source: n.source, p_cost: i == null ? add(n.cost) : n.cost[i] })),
    revenue: p.sources.flatMap((s) => s.exits.map((e) => ({ block: blockOf(e.exit), source: s.source, exit: e.exit, p_deals: e.deals * share(s), p_avg: e.avg }))) };
}
/** A clean copy of a saved plan; throws on anything malformed. */
export function normalizePlan(x) {
  const bad = (m) => { throw new Error(m); }, num = (v, what, min = -1e10) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= 1e10 ? v : bad(`${what} isn't a valid number.`)), str = (v) => (typeof v === 'string' && v && v.length <= 200 ? v : bad('A name is missing or too long.'));
  const list = (v, n) => (Array.isArray(v) && v.length <= n ? v : bad('Not a plan.')), three = (v, what, int) => (Array.isArray(v) && v.length === 3 ? v.map((n) => { num(n, what, 0); if (int && !Number.isInteger(n)) bad('Deals must be whole.'); return n; }) : bad('A plan needs three months.')), month = (v) => (v == null || /^\d{4}-\d\d$/.test(v) ? v ?? null : bad('Bad month.'));
  if (x?.v !== 2 || !/^\d{4}-Q[1-4]$/.test(x.quarter_id || '')) bad('Not a plan: no quarter.');
  const sources = list(x.sources, 100).map((s) => {
    const out = { source: str(s.source), kind: ['marketing', 'no_cost', 'follow_up'].includes(s.kind) ? s.kind : bad('Bad source.'), cpd: s.cpd == null ? null : num(s.cpd, 'Cost per deal', 0), deals: three(s.deals, 'Deals', true), spend: three(s.spend, 'Spend'),
      exits: list(s.exits, 30).map((e) => ({ exit: RENAMED_EXITS[e.exit] || str(e.exit), deals: Number.isInteger(num(e.deals, 'Deals', 0)) ? e.deals : bad('Deals must be whole.'), avg: num(e.avg, 'Average deal') })), locked: Boolean(s.locked) };
    if (sum(out.exits, (e) => e.deals) !== dealsOf(out)) bad(`${out.source}: deals by exit don't add up.`); return out;
  });
  if (new Set(sources.map((s) => s.source)).size !== sources.length) bad('The same source appears twice.');
  return { v: 2, quarter_id: x.quarter_id, base: { from: month(x.base?.from), to: month(x.base?.to) }, target: { kind: ['profit', 'revenue', 'deals'].includes(x.target?.kind) ? x.target.kind : 'profit', value: x.target?.value == null ? null : num(x.target.value, 'Target') },
    sources, non: list(x.non, 100).map((n) => ({ source: str(n.source), cost: three(n.cost, 'Cost') })), fixed: list(x.fixed || [], 200).map(str) };
}
export const normalizeAny = (x) => (x?.v === 2 ? normalizePlan(x) : classic.normalize(x));

// ---------- the base: what the months you pick really did, as a quarter's worth
/** Finished months before the quarter that have costs, oldest first. */
export function baseChoices(ds, period) { const have = new Set(ds.costs.map((c) => c.month)); return monthRange(monthOf(ds.start), addMonths(period.months[0], -1)).filter((m) => lastDay(m) < ds.today && have.has(m)); }
/** The finished months of the quarter before (all it has so far), else the last three finished months. */
export function defaultBase(ds, period) { const all = baseChoices(ds, period), prev = all.filter((m) => m >= addMonths(period.months[0], -3)), use = prev.length ? prev : all.slice(-3); return { from: use[0] || null, to: use.at(-1) || null }; }
export function baseOf(ds, st, base, period) {
  const months = base.from && base.to ? monthRange(base.from, base.to).filter((m) => baseChoices(ds, period).includes(m)) : [], q = 3 / (months.length || 3), mkt = marketingNames(ds, st), costs = inMonths(ds.costs, months), revs = inMonths(ds.revenues, months), ever = new Set(ds.costs.filter((c) => c.cost > 0).map((c) => c.source)), cost = (s) => sum(costs.filter((c) => c.source === s), (c) => c.cost), has = new Set(revs.map((r) => r.source));
  // a row of its own: on the active list and spending now, or a source that never costs anything (SELF GEN, Referral). The rest is Follow Up
  const own = uniq(st.active_sources).filter((s) => cost(s) > 0 || (!ever.has(s) && has.has(s))), unit = (source, rows, spend) => ({ source, spend: spend * q, deals: rows.length * q, count: rows.length, revenue: sum(rows, (r) => r.revenue) * q, rows, exits: sortedGroups(rows, (r) => r.exit || NOT_SET).map(([exit, g]) => ({ exit, count: g.length, avg: sum(g, (r) => r.revenue) / g.length })) });
  const units = Object.fromEntries(own.map((s) => [s, unit(s, revs.filter((r) => r.source === s), cost(s))])), rest = revs.filter((r) => !own.includes(r.source)); if (rest.length) units[FOLLOW_UP] = unit(FOLLOW_UP, rest, 0);
  const loose = sum(costs.filter((c) => mkt.has(c.source) && !own.includes(c.source)), (c) => c.cost) * q;  // spend on sources with no row
  const non = Object.fromEntries(st.non_marketing.map((s) => [s, cost(s) * q])), revenue = sum(revs, (r) => r.revenue) * q, marketing = sum(costs.filter((c) => mkt.has(c.source)), (c) => c.cost) * q, other = sum(costs.filter((c) => !mkt.has(c.source)), (c) => c.cost) * q;
  return { months, scale: q, units, non, loose, label: classic.monthsText(months), totals: { revenue, marketing, non: other, cost: marketing + other, profit: revenue - marketing - other, deals: revs.length * q, roas: ratio(revenue, marketing) } };
}
function rowFrom(u) {
  const deals = whole(u.deals), spend = round2(u.spend), n = spread(deals, u.exits.map((e) => e.count));
  return { source: u.source, kind: u.source === FOLLOW_UP ? 'follow_up' : spend > 0 ? 'marketing' : 'no_cost', cpd: spend > 0 ? (deals ? spend / deals : null) : 0, deals: spread(deals, [1, 1, 1]), spend: even(spend), exits: u.exits.map((e, i) => ({ exit: e.exit, deals: n[i] || 0, avg: round2(e.avg) })), locked: false };
}
/** Leftover deals go to the month with the fewest so far, so no month looks better just from rounding. */
function levelMonths(sources) {
  const load = [0, 0, 0];
  for (const s of [...sources].sort((a, b) => dealsOf(b) - dealsOf(a))) { const n = dealsOf(s), each = Math.floor(n / 3); s.deals = [each, each, each]; for (let k = n - 3 * each; k > 0; k -= 1) { const i = [0, 1, 2].filter((m) => s.deals[m] === each).reduce((a, m) => (load[m] + s.deals[m] < load[a] + s.deals[a] ? m : a)); s.deals[i] += 1; } s.deals.forEach((d, i) => { load[i] += d; }); }
  return sources;
}
/** The base repeated, ready to change. */
export function startPlan(ds, st, period, base = defaultBase(ds, period), target = { kind: 'profit', value: null }) {
  const b = baseOf(ds, st, base, period);
  return { v: 2, quarter_id: period.key, base, target, sources: levelMonths(Object.values(b.units).map(rowFrom)), non: st.non_marketing.map((source) => ({ source, cost: even(b.non[source]) })), fixed: [] };
}
/** A quarter saved before the planner, or a finished quarter's actuals: same totals, split evenly over its months. */
export function fromClassic(p, ds, period) {
  const bb = classic.backbone(ds, p, period), rows = classic.sourceRows(p, bb);
  const sources = rows.map((r) => {
    const lines = p.revenue.filter((x) => x.source === r.source); let deals = whole(r.deals ?? r.allocated_deals), revenue = r.revenue ?? r.allocated_revenue;
    if (!deals && Math.abs(revenue) >= 0.005) deals = 1;
    let exits = lines.map((x) => ({ exit: x.exit, deals: x.p_deals, avg: x.p_avg })); if (!exits.length && deals) exits = [{ exit: NOT_SET, deals, avg: revenue / deals }];
    if (sum(exits, (e) => e.deals) !== deals || exits.some((e) => !Number.isInteger(e.deals))) spread(deals, exits.map((e) => e.deals)).forEach((n, i) => { exits[i].deals = n; });
    const got = sum(exits, (e) => e.deals * e.avg); if (deals && Math.abs(got - revenue) >= 0.5) { if (got > 0 && revenue > 0) for (const e of exits) e.avg *= revenue / got; else for (const e of exits) e.avg = revenue / deals; }
    const fu = r.source === FOLLOW_UP, spend = fu ? 0 : round2(r.spend || 0);
    return { source: r.source, kind: fu ? 'follow_up' : spend > 0 ? 'marketing' : 'no_cost', cpd: spend > 0 ? (deals ? spend / deals : null) : 0, deals: spread(deals, [1, 1, 1]), spend: even(spend), exits, locked: false };
  }).filter((s) => dealsOf(s) || spendOf(s) || s.exits.length);
  const months = bb.months; return { v: 2, quarter_id: p.quarter_id, base: { from: months[0] || null, to: months.at(-1) || null }, target: { kind: 'profit', value: p.profit_target }, sources: levelMonths(sources), non: p.non_marketing.map((c) => ({ source: c.source, cost: even(c.p_cost) })), fixed: [] };
}
export function openPlan(payload, ds, period) { return payload.v === 2 ? normalizePlan(payload) : fromClassic(classic.normalize(payload), ds, period); }
export function actualsPlan(ds, st, period) { return fromClassic(classic.prefillActuals(ds, period, st, classic.newProjection(period.key, st)), ds, period); }

// ---------- edits. Each changes the plan it is given; the page works on a copy, so every step can be undone.
const placeExits = (s) => { const n = dealsOf(s); if (!s.exits.length && n) s.exits.push({ exit: 'Wholesale', deals: 0, avg: 0 }); spread(n, s.exits.map((e) => e.deals || (dealsOf({ deals: s.exits.map((x) => x.deals) }) ? 0 : 1))).forEach((d, i) => { s.exits[i].deals = d; }); };
/** Quarter deals: spread over the months in their current pattern; the spend follows at the cost per deal. */
export function setDeals(s, n) { const d = whole(n); s.deals = spread(d, add(s.deals) ? s.deals : [1, 1, 1]); if (s.cpd != null) s.spend = split(d * s.cpd, s.spend); placeExits(s); }
/** Typed spend buys whole deals and lands on deals × cost per deal; with no cost per deal yet it is just spend. */
export function setSpend(s, v) { if (s.source === FOLLOW_UP) return; const x = Math.max(0, v); if (s.cpd) { setDeals(s, x / s.cpd); return; } s.spend = split(round2(x), s.spend); s.kind = x > 0 ? 'marketing' : 'no_cost'; const d = dealsOf(s); s.cpd = x > 0 ? (d ? x / d : null) : 0; }
export function setCpd(s, v) { const d = dealsOf(s); if (!d || s.source === FOLLOW_UP) return; s.cpd = Math.max(0, v); s.spend = split(round2(d * s.cpd), s.spend); s.kind = s.cpd > 0 ? 'marketing' : 'no_cost'; }
/** Average deal: every exit moves by the same share, so the mix keeps its shape. */
export function setAvg(s, v) { const now = avgOf(s); if (!s.exits.length) s.exits.push({ exit: 'Wholesale', deals: 0, avg: 0 }); for (const e of s.exits) e.avg = now > 0 && v > 0 ? (e.avg * v) / now : v; }
export function setRevenue(s, v) { const a = avgOf(s); if (a > 0) setDeals(s, v / a); else if (dealsOf(s)) setAvg(s, v / dealsOf(s)); }
export function setMonthDeals(s, i, n) { const d = whole(n), was = s.deals[i]; s.deals[i] = d; if (s.cpd) { s.spend[i] = round2(Math.max(0, s.spend[i] + (d - was) * s.cpd)); tidy(s); } placeExits(s); }
export function setMonthSpend(s, i, v) { if (s.source === FOLLOW_UP) return; if (s.cpd) setMonthDeals(s, i, s.deals[i] + (v - s.spend[i]) / s.cpd); else { s.spend[i] = round2(Math.max(0, v)); const d = dealsOf(s), t = spendOf(s); s.kind = t > 0 ? 'marketing' : s.kind; s.cpd = t > 0 ? (d ? t / d : null) : 0; } }
/** Keep quarter spend = deals × cost per deal when a month couldn't go below $0. */
function tidy(s) { const want = round2(dealsOf(s) * s.cpd); if (Math.abs(spendOf(s) - want) >= 0.01) s.spend = split(want, s.spend); }
export function setExitDeals(s, i, n) { s.exits[i].deals = whole(n); const d = sum(s.exits, (e) => e.deals); s.deals = spread(d, add(s.deals) ? s.deals : [1, 1, 1]); if (s.cpd != null) s.spend = split(round2(d * s.cpd), s.spend); }
export function setExitAvg(s, i, v) { s.exits[i].avg = v; }
export function addExit(s, exit) { if (!s.exits.some((e) => e.exit === exit)) s.exits.push({ exit, deals: 0, avg: round2(avgOf(s) || 0) }); }
export function removeExit(s, i) { s.exits.splice(i, 1); if (s.exits.length) { if (!sum(s.exits, (e) => e.deals)) s.exits[0].deals = 1; placeExits(s); } else { s.deals = [0, 0, 0]; if (s.cpd) s.spend = [0, 0, 0]; } }
/** Add a source as the base has it, or empty when the base has nothing for it. */
export function addSource(p, source, unit) { if (p.sources.some((s) => s.source === source)) return; const row = unit ? rowFrom(unit) : { source, kind: 'no_cost', cpd: 0, deals: [0, 0, 0], spend: [0, 0, 0], exits: [{ exit: 'Wholesale', deals: 0, avg: 0 }], locked: false }; const fu = p.sources.findIndex((s) => s.source === FOLLOW_UP); p.sources.splice(fu < 0 || source === FOLLOW_UP ? p.sources.length : fu, 0, row); }
export function setNon(n, v) { n.cost = split(round2(Math.max(0, v)), n.cost); }

// ---------- checking the base: what could mislead, and the one-click fix for each
const usd = (x) => `$${Math.round(x).toLocaleString('en-US')}`;
export function checkBase(ds, st, p, period) {
  const b = baseOf(ds, st, p.base, period), out = [], row = (s) => p.sources.find((x) => x.source === s);
  for (const u of Object.values(b.units)) for (const { exit } of u.exits) {
    const g = u.rows.filter((r) => (r.exit || NOT_SET) === exit); if (g.length < 4) continue;
    const top = g.reduce((a, r) => (r.revenue > a.revenue ? r : a)), rest = (sum(g, (r) => r.revenue) - top.revenue) / (g.length - 1), avg = sum(g, (r) => r.revenue) / g.length;
    if (rest > 0 && top.revenue > 4 * rest) out.push({ id: `deal|${u.source}|${exit}|${top.id}`, title: `One ${usd(top.revenue)} deal lifts ${u.source} · ${exit}`, text: `Closed ${Number(top.date.slice(5, 7))}/${Number(top.date.slice(8, 10))}. It moves the average deal from ${usd(rest)} to ${usd(avg)}, and the plan counts every ${exit} deal at that.`, fix: `Use ${usd(rest)}`, open: Boolean(row(u.source)?.exits.some((e) => e.exit === exit)), apply: (x) => { const e = x.sources.find((s) => s.source === u.source)?.exits.find((y) => y.exit === exit); if (e) e.avg = round2(rest); } });
  }
  for (const line of st.non_marketing) {
    const at = (m) => sum(ds.costs.filter((c) => c.month === m && c.source === line), (c) => c.cost), odd = b.months.map((m) => { const before = [1, 2, 3].map((k) => addMonths(m, -k)).filter((k) => ds.costs.some((c) => c.month === k)), normal = before.length ? sum(before, at) / before.length : 0; return { m, cost: at(m), normal }; }).filter((x) => x.normal > 0 && x.cost > 1.6 * x.normal && x.cost - x.normal > 5000);
    if (!odd.length) continue; const monthly = sum(b.months, (m) => odd.find((o) => o.m === m)?.normal ?? at(m)) / b.months.length, o = odd.at(-1);
    out.push({ id: `cost|${line}|${odd.map((x) => x.m).join()}`, title: `${line} was high in ${odd.map((x) => monthLabel(x.m)).join(' and ')}`, text: `${usd(o.cost)}, against about ${usd(o.normal)} in the three months before. If that was one-time, plan a normal month instead.`, fix: `Use ${usd(monthly)} A Month`, open: p.non.some((n) => n.source === line), apply: (x) => { const n = x.non.find((y) => y.source === line); if (n) n.cost = even(monthly * 3); } });
  }
  for (const u of Object.values(b.units)) if (u.spend > 0 && u.revenue <= 0) out.push({ id: `spend|${u.source}`, title: `${u.source} spends money but brought in nothing`, text: `${usd(u.spend / b.scale)} spent in the base${u.count ? ` and ${u.count} deal${u.count > 1 ? 's' : ''} at ${usd(u.revenue / u.count)}` : ' with no deals'}. Leave it out if you stopped it, or type the deals you expect from it.`, fix: 'Leave It Out', open: Boolean(row(u.source)), apply: (x) => { x.sources = x.sources.filter((s) => s.source !== u.source); } });
  for (const u of Object.values(b.units)) if (u.source !== FOLLOW_UP && u.count > 0 && u.count < 4 && u.revenue > 0) out.push({ id: `few|${u.source}`, title: `${u.source} is based on only ${u.count} deal${u.count > 1 ? 's' : ''}`, text: `The plan expects ${whole(u.deals)}. Lower it if that feels like too many.`, fix: 'Looks Right', open: Boolean(row(u.source)), soft: true, apply: () => {} });
  for (const [m, lines] of Object.entries(ds.missingCostLines)) if (b.months.includes(m)) out.push({ id: `missing|${m}|${lines.join()}`, title: `${monthLabel(m)} has no cost for ${lines.join(', ')}`, text: 'It counts as $0 here. If there was a charge, add it on the Costs page.', fix: 'It Was $0', open: true, soft: true, apply: () => {} });
  for (const m of b.months) { const all = (k) => sum(ds.costs.filter((c) => c.month === k), (c) => c.cost), before = [1, 2, 3].map((k) => all(addMonths(m, -k))).filter((x) => x > 0), normal = before.length ? add(before) / before.length : 0; if (normal && all(m) < 0.65 * normal) out.push({ id: `short|${m}`, title: `${monthLabel(m)} costs look unfinished`, text: `${usd(all(m))}, against about ${usd(normal)} in the months before. Take ${monthLabel(m)} out of the base if it isn't done.`, fix: "It's Complete", open: true, soft: true, apply: () => {} }); }
  return out.map((c) => ({ ...c, done: p.fixed.includes(c.id) })).filter((c) => c.done || c.open);
}

// ---------- towards the target
export const progress = (p) => { const t = planTotals(p), at = t[p.target.kind]; return { at, value: p.target.value, gap: p.target.value == null ? null : p.target.value - at }; };
export function bestQuarter(ds, source) { return Math.max(0, ...sortedGroups(ds.costs.filter((c) => c.source === source), (c) => periodOf(c.month, 'quarter').key).map(([, g]) => sum(g, (c) => c.cost))); }
const canGrow = (s, kind) => !s.locked && s.kind === 'marketing' && s.cpd > 0 && dealsOf(s) > 0 && (kind === 'deals' || (avgOf(s) || 0) > (kind === 'profit' ? s.cpd : 0));
/** Reach the target by adding whole deals to the unlocked paid sources, one at a time. how: 'mix' keeps the sources growing
 *  together; 'best' fills the most profitable first. No source goes past `cap` × its best quarter's spend. */
export function closeGap(p, ds, st, how = 'mix') {
  const next = clone(p), start = Object.fromEntries(p.sources.map((s) => [s.source, dealsOf(s)])), cap = Object.fromEntries(p.sources.map((s) => [s.source, Math.max(st.scale_cap * bestQuarter(ds, s.source), spendOf(s))]));
  const stuck = new Set();
  for (let n = 0; n < 2000 && progress(next).gap > 0.005; n += 1) {
    const open = next.sources.filter((s) => !stuck.has(s.source) && canGrow(s, p.target.kind) && spendOf(s) + s.cpd <= cap[s.source] + 0.01);
    if (!open.length) break;
    const score = how === 'mix' ? (s) => (dealsOf(s) + 1) / start[s.source] : (s) => -(p.target.kind === 'profit' ? avgOf(s) - s.cpd : p.target.kind === 'revenue' ? avgOf(s) : -s.cpd);
    const s = open.reduce((a, x) => (score(x) < score(a) ? x : a)), i = next.sources.indexOf(s), before = progress(next).at, t = clone(s); setDeals(t, dealsOf(t) + 1); next.sources[i] = t;
    if (progress(next).at <= before) { next.sources[i] = s; stuck.add(s.source); }
  }
  const lines = next.sources.map((s, i) => ({ source: s.source, more: dealsOf(s) - start[s.source], deals: dealsOf(s), spend: spendOf(s), extra: spendOf(s) - spendOf(p.sources[i]), growth: ratio(spendOf(s) - spendOf(p.sources[i]), spendOf(p.sources[i])), capped: spendOf(s) + (s.cpd || 0) > cap[s.source] + 0.01 })).filter((l) => l.more > 0);
  return { plan: next, lines, left: Math.max(0, progress(next).gap), extra: sum(lines, (l) => l.extra), more: sum(lines, (l) => l.more), totals: planTotals(next) };
}
/** What else would close the gap on its own. */
export function otherWays(p) {
  const { gap } = progress(p), t = planTotals(p); if (!(gap > 0) || p.target.kind === 'deals') return [];
  const out = []; if (t.revenue > 0) out.push({ what: 'Average deal size', how: `up ${((gap / t.revenue) * 100).toFixed(1)}% on every deal` }); if (p.target.kind === 'profit' && t.non > 0) out.push({ what: 'Non-marketing costs', how: gap <= t.non ? `down ${usd(gap)} for the quarter (${((gap / t.non) * 100).toFixed(0)}%)` : "can't close it alone" });
  return out;
}
export const planMonths = (p) => parsePeriod(p.quarter_id).months;
export { KNOWN_EXITS };
