// Team goals for a quarter (owner, 2026-12-29). Worked back from the deals in the saved plan: deals are split by who closed
// them lately, and signed, offers and appointments follow from each person's own rates. Saved goals never change on their own.
//   {q, base: [from, to], plan: deals in the plan or null, rows: [{role, name, goals: {k: n}, months: {k: [a, b, c]}, typed: [k]}], v, by, at}
import { ratio, sum } from './core.js';
import { addMonths, monthOf, monthRange, parsePeriod } from './periods.js';
import { AI, ANY, K } from './team.js';

/** In the order the work happens. The last ACQ step comes from Revenues, the rest from the KPIs. */
export const STEPS = { acq: [['held', 'Appts Held'], ['offer', 'Offers Made'], ['signed', 'Contracts Signed'], ['deals', 'Deals Closed']], fus: [['set', 'Appts Set'], ['held', 'Appts Held'], ['moved', 'Live Transfers That Worked']] };
/** What someone controls each week: this decides On Track or Behind. */
export const CONTROL = { acq: ['held', 'offer'], fus: ['held'] };
const NEW = 3, up = (v) => Math.ceil(v - 1e-9), keys = (role) => STEPS[role].map(([k]) => k);
export const did = (T, role, who, k, months) => (k === 'deals' ? T.deals(role, who, months).deals : T.count(role, who, K[k], months));
export const evenly = (n) => [0, 1, 2].map((i) => Math.round(((i + 1) * n) / 3) - Math.round((i * n) / 3));
export const monthsOf = (r, k) => r.months?.[k] || evenly(r.goals[k]);
export const goalFor = (r, k, i = null) => (i == null ? r.goals[k] : monthsOf(r, k)[i]);

/** Months whose KPIs are all in: something was triggered in a later month. */
export const paceMonths = (T, ds, q) => { const end = [addMonths(monthOf(T.last?.at || ds.start), -1), addMonths(parsePeriod(q).months[0], -1)].sort()[0]; return end < monthOf(ds.start) ? [] : monthRange(monthOf(ds.start), end); };
export const defaultBase = (T, ds, q) => { const all = paceMonths(T, ds, q); return all.length ? [all.slice(-5)[0], all.at(-1)] : null; };
/** Who starts with goals: whoever did the job in the last two of those months. */
export function working(T, base) { const last = monthRange(...base).slice(-2); return { acq: T.people.acq.filter((w) => did(T, 'acq', w, 'offer', last)), fus: T.people.fus.filter((w) => w !== AI && did(T, 'fus', w, 'set', last)) }; }
/** A quarter at the pace of the base months. */
export const paceOf = (T, base, role, who, k) => { const ms = monthRange(...base); return (did(T, role, who, k, ms) / ms.length) * 3; };
export const isNew = (T, base, who) => T.deals('acq', who, monthRange(...base)).deals < NEW;

/** What signed, offers or appointments would usually take for this many deals. A newcomer borrows the others' rates. */
export function usualFor(T, base, name, k, deals, crew) {
  const ms = monthRange(...base), own = isNew(T, base, name), from = own ? crew.filter((w) => !isNew(T, base, w)) : [name], closed = sum(from, (w) => did(T, 'acq', w, 'deals', ms));
  return closed ? up((deals * sum(from, (w) => did(T, 'acq', w, k, ms))) / closed) : 0;
}
/** `total` deals between people by who closed them lately; a newcomer starts with a tenth of the plan. */
export function splitDeals(T, base, names, total) {
  const ms = monthRange(...base), fresh = names.filter((w) => isNew(T, base, w)), rest = names.filter((w) => !fresh.includes(w)), out = new Map(), start = rest.length ? Math.min(Math.round(total / 10), Math.floor(total / names.length)) : 0;
  for (const w of fresh) out.set(w, start); let left = total - start * fresh.length; const by = rest.length ? rest : fresh, all = sum(by, (w) => (rest.length ? did(T, 'acq', w, 'deals', ms) : 1)), share = by.map((w) => { const x = (left * (rest.length ? did(T, 'acq', w, 'deals', ms) : 1)) / all; return [w, Math.floor(x), x % 1]; });
  left -= sum(share, ([, n]) => n); for (const s of [...share].sort((a, b) => b[2] - a[2]).slice(0, left)) s[1] += 1; for (const [w, n] of share) out.set(w, n); return out;
}
/** How much more than lately the ACQ goals need, in appointments held. Never less than the pace. */
export const lift = (T, base, rows) => Math.max(1, ratio(sum(rows.filter((r) => r.role === 'acq'), (r) => r.goals.held), paceOf(T, base, 'acq', ANY, 'held')) || 1);
export function usualFus(T, base, name, k, rows, held) {
  if (k === 'set') { const ms = monthRange(...base), h = did(T, 'fus', name, 'held', ms); return h ? Math.round((held * did(T, 'fus', name, 'set', ms)) / h) : held; }
  return up(paceOf(T, base, 'fus', name, k) * lift(T, base, rows));
}
/** Goals nobody has touched yet. Without a saved plan they are the recent pace, plus a newcomer's tenth. */
export function suggest(T, base, q, plan, people = working(T, base)) {
  const known = people.acq.filter((w) => !isNew(T, base, w)), total = plan ?? Math.round(sum(known, (w) => paceOf(T, base, 'acq', w, 'deals')) / Math.max(0.5, 1 - (people.acq.length - known.length) / 10)), deals = splitDeals(T, base, people.acq, total);
  const rows = people.acq.map((name) => ({ role: 'acq', name, goals: Object.fromEntries(keys('acq').map((k) => [k, k === 'deals' ? deals.get(name) : usualFor(T, base, name, k, deals.get(name), people.acq)])), months: {}, typed: [] }));
  for (const name of people.fus) { const held = usualFus(T, base, name, 'held', rows); rows.push({ role: 'fus', name, goals: { set: usualFus(T, base, name, 'set', rows, held), held, moved: usualFus(T, base, name, 'moved', rows) }, months: {}, typed: [] }); }
  return { q, base, plan, rows, v: 0 };
}
/** What a goal would usually be, given the ones it follows from. Null for ACQ deals, which come from the plan. */
export function usual(T, g, r, k) { if (r.role === 'acq') return k === 'deals' ? null : usualFor(T, g.base, r.name, k, r.goals.deals, g.rows.filter((x) => x.role === 'acq').map((x) => x.name)); return usualFus(T, g.base, r.name, k, g.rows, r.goals.held); }

const same = (a, b) => a.role === b.role && a.name === b.name, edit = (g, r, f) => ({ ...g, rows: g.rows.map((x) => { if (!same(x, r)) return x; const c = structuredClone(x); f(c); return c; }) }), put = (r, k, n) => { r.goals[k] = n; delete r.months[k]; };
/** A typed goal stays. The ones that follow from it, and weren't typed themselves, move with it. */
export function setGoal(T, g, r, k, n) {
  return edit(g, r, (c) => { put(c, k, n); if (!c.typed.includes(k)) c.typed.push(k); const after = r.role === 'acq' ? (k === 'deals' ? ['held', 'offer', 'signed'] : []) : k === 'held' ? ['set'] : []; for (const x of after) if (!c.typed.includes(x)) put(c, x, usual(T, { ...g, rows: g.rows.map((y) => (same(y, r) ? c : y)) }, c, x)); });
}
export const takeUsual = (T, g, r, k) => edit(g, r, (c) => { put(c, k, usual(T, g, r, k)); c.typed = c.typed.filter((x) => x !== k); });
export const setMonth = (g, r, k, i, n) => edit(g, r, (c) => { const m = [...monthsOf(c, k)]; m[i] = n; c.months[k] = m; });
export const matchQuarter = (g, r, k, how) => edit(g, r, (c) => { if (how === 'months') { c.goals[k] = sum(c.months[k], (x) => x); if (!c.typed.includes(k)) c.typed.push(k); } else delete c.months[k]; });
export const mismatched = (g) => g.rows.flatMap((r) => Object.entries(r.months || {}).filter(([k, m]) => sum(m, (x) => x) !== r.goals[k]).map(([k, m]) => ({ r, k, quarter: r.goals[k], months: sum(m, (x) => x) })));
export const removeRow = (g, r) => ({ ...g, rows: g.rows.filter((x) => !same(x, r)) });
/** Add someone at their own pace, or a newcomer with nothing yet. Nobody else's goals move. */
export function addRow(T, g, role, name) {
  const pace = (k) => Math.round(paceOf(T, g.base, role, name, k)), row = { role, name, goals: Object.fromEntries(keys(role).map((k) => [k, pace(k)])), months: {}, typed: [] }, rows = [...g.rows, row].sort((a, b) => (a.role < b.role ? -1 : a.role > b.role ? 1 : 0));
  return { ...g, rows };
}
export const dealsGiven = (g) => sum(g.rows.filter((r) => r.role === 'acq'), (r) => r.goals.deals);

/** Where they should be by the last KPI: the share of the quarter, or of one month, that has passed. */
export function passed(q, i, at) { const p = parsePeriod(q), ms = i == null ? p.months : [p.months[i]], days = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate(), all = sum(ms, days), day = (at || '').slice(0, 10), done = sum(ms, (m) => (day.slice(0, 7) > m ? days(m) : day.slice(0, 7) === m ? +day.slice(8) : 0)); return { share: done / all, left: all - done }; }
export function standing(actual, goal, share) {
  if (!share) return ['', 'Not Started']; if (actual >= goal) return ['good', 'Goal Reached']; const p = actual / (goal * share);
  if (share === 1) return p >= 0.8 ? ['warn', 'Just Missed'] : ['bad', 'Missed']; return p >= 0.95 ? ['good', 'On Track'] : p >= 0.8 ? ['warn', 'Close'] : ['bad', 'Behind'];
}

/** A clean copy of goals sent to be saved. Throws on anything malformed, or on months that don't add up. */
export function cleanGoals(x) {
  const bad = (m) => { throw new Error(m); }, n = (v) => (Number.isInteger(v) && v >= 0 && v <= 99999 ? v : bad('Goals are whole numbers.')), month = (m) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : bad('Bad month.'));
  if (!x || !/^\d{4}-Q[1-4]$/.test(x.q) || !Array.isArray(x.base) || x.base.length !== 2 || !Array.isArray(x.rows) || x.rows.length > 100) bad('Bad goals.');
  const base = x.base.map(month), seen = new Set(), rows = x.rows.map((r) => {
    if (!Object.hasOwn(STEPS, r?.role || '') || typeof r.name !== 'string' || !r.name || r.name.length > 200) bad('Bad name.'); const id = `${r.role}|${r.name}`, ks = keys(r.role); if (seen.has(id)) bad('The same person is there twice.'); seen.add(id);
    const months = Object.fromEntries(ks.filter((k) => r.months?.[k]).map((k) => [k, Array.isArray(r.months[k]) && r.months[k].length === 3 ? r.months[k].map(n) : bad('Bad months.')]));
    return { role: r.role, name: r.name, goals: Object.fromEntries(ks.map((k) => [k, n(r.goals?.[k])])), months, typed: ks.filter((k) => r.typed?.includes?.(k)) };
  }), g = { q: x.q, base, rows };
  if (base[0] > base[1]) bad('Bad months.'); if (mismatched(g).length) bad("The months don't add up to the quarter yet. Match them, then save."); return g;
}
