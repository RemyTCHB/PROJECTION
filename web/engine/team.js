// Team performance (the PTA page): what each ACQ and FUS did, from the KPIs, and what it brought in, from Revenues.
//   ACQ  offer -> rejected | signed -> cancelled | closed, and all of the revenue
//   FUS  appointment set -> held, live transfers, and the revenue of the deals they set (a deal with no FUS had none)
// A deal is shared by its ACQ and its FUS, so the two are never added together.
import { QUALIFIED } from './config.js';
import { groupBy, sum, uniq } from './core.js';
import { nameKey } from './keys.js';
import { dropdown } from './lists.js';

export const K = { leads: 'Leads', net: 'Net Leads', set: 'Appointment Set', held: 'Appointment Held', noshow: 'No-show', offer: 'Offer Made', rejected: 'Rejected Offer', sent: 'Contract Sent', signed: 'Contract Signed', cancelled: 'Cancelled Deal', moved: 'Live Transfer Successful', missed: 'Live Transfer Unsuccessful' };
export const AI = 'AI Agents', ANY = '*';
const SAME = { 'Missed Appointment': K.noshow }, isAi = (n) => /^ai\b/i.test(n);

/** One spelling per person: the one used most, however the capitals or spaces were typed. */
function spellings(lists) {
  const all = groupBy(lists.flat().filter(Boolean), nameKey), out = new Map();
  for (const [k, xs] of all) { const n = groupBy(xs, (x) => x.trim()); out.set(k, [...n].sort((a, b) => b[1].length - a[1].length)[0][0]); }
  return (n) => (!n ? '' : isAi(n) ? AI : out.get(nameKey(n)));
}
/** Everything the page asks for, counted once. `months`: a list of 'YYYY-MM'. `who`: a name, null (everyone on the page), or ANY. */
export function teamOf(ds, st) {
  const clean = spellings([...ds.kpis, ...ds.leads, ...ds.revenues].flatMap((r) => [r.acq, r.fus])), n = new Map(), pairs = new Map(), money = new Map(), lastBy = new Map(), lastOf = new Map();
  const add = (map, k, v = 1) => map.set(k, (map.get(k) || 0) + v), key = (...xs) => xs.join('\u0001'), later = (map, k, d) => { if (d && d.slice(0, 10) <= ds.today && d > (map.get(k) || '')) map.set(k, d); };
  const tally = (r, kpi, when) => {
    const a = clean(r.acq), f = clean(r.fus); add(n, key('acq', a, kpi, r.month)); add(n, key('fus', f, kpi, r.month)); add(n, key('acq', ANY, kpi, r.month)); add(n, key('fus', ANY, kpi, r.month)); if (f && a) add(pairs, key(f, a, kpi, r.month));
    later(lastBy, kpi, when); later(lastOf, key('acq', a), when); later(lastOf, key('fus', f), when);
  };
  for (const r of ds.leads) tally(r, K.leads, r.created);
  for (const r of ds.kpis) { if (r.kpi !== 'Lead') tally(r, SAME[r.kpi] || r.kpi, r.date); else { later(lastBy, 'Lead Quality Changed', r.date); later(lastOf, key('acq', clean(r.acq)), r.date); later(lastOf, key('fus', clean(r.fus)), r.date); if (r.quality === QUALIFIED) tally(r, K.net); } }
  const put = (k, r) => { const x = money.get(k) || { deals: 0, revenue: 0 }; x.deals += 1; x.revenue += r.revenue; money.set(k, x); };
  for (const r of ds.revenues) { const a = clean(r.acq), f = clean(r.fus); put(key('acq', a, r.month), r); put(key('fus', f, r.month), r); put(key('acq', ANY, r.month), r); if (f) { put(key('fus', ANY, r.month), r); if (a) put(key('pair', f, a, r.month), r); } }
  // the people on the page: the lists in Settings, everyone on a deal, and anyone new who does the job without a deal yet
  const busy = (role, kpi, least) => { const t = new Map(); for (const [k, v] of n) { const [ro, who, what] = k.split('\u0001'); if (ro === role && what === kpi && who && who !== ANY) add(t, who, v); } return [...t].filter(([, v]) => v >= least).map(([w]) => w); };
  const listed = (role) => uniq([...dropdown(st, ds.revenues, role), ...ds.revenues.map((r) => r[role])].filter(Boolean).map((x) => clean(x) || x.trim())), acq = uniq([...listed('acq'), ...busy('acq', K.offer, 5)]).filter((x) => x !== AI);
  const fusAll = uniq([...listed('fus'), ...busy('fus', K.moved, 3)]).filter((x) => x !== AI && !acq.includes(x)), fus = [...fusAll, ...(busy('fus', K.set, 1).includes(AI) || listed('fus').includes(AI) ? [AI] : [])];
  const people = { acq, fus }, over = (months, f) => sum(months, f), names = (role, who) => (who == null ? people[role].filter((x) => x !== AI) : [who]);
  const count = (role, who, kpi, months) => sum(names(role, who), (w) => over(months, (m) => n.get(key(role, w, kpi, m)) || 0));
  const deals = (role, who, months) => { const xs = names(role, who).flatMap((w) => months.map((m) => money.get(key(role, w, m)))).filter(Boolean); return { deals: sum(xs, (x) => x.deals), revenue: sum(xs, (x) => x.revenue) }; };
  const last = [...lastBy].sort((a, b) => (a[1] < b[1] ? 1 : -1));
  return { people, count, deals, last: last[0] ? { kpi: last[0][0], at: last[0][1] } : null, lastBy: last, lastOf: (role, who) => lastOf.get(key(role, who)) || '',
    pair: (f, a, kpi, months) => over(months, (m) => pairs.get(key(f, a, kpi, m)) || 0), pairDeals: (f, a, months) => { const xs = months.map((m) => money.get(key('pair', f, a, m))).filter(Boolean); return { deals: sum(xs, (x) => x.deals), revenue: sum(xs, (x) => x.revenue) }; } };
}
