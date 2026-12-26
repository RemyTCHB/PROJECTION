// Made-up company data in the emulators, for screenshots and page tests. Never touches a real project.
import { db } from '../api/_lib/base.js';
import { cleanRow, pack, shardOf } from '../engine/rows.js';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Emulators only.');
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, of = (xs) => xs[Math.floor(rnd() * xs.length)], pad = (n) => String(n).padStart(2, '0');
export const SOURCES = ['Search Ads North', 'Search Ads South', 'Website SEO', 'Social Ads', 'Direct Mail', 'Referral'];
const SPEND = [21000, 14000, 6000, 9000, 4500, 0], ACQ = ['Alex Stone', 'Jamie Fox', 'Morgan Lee', 'Casey Hart'], FUS = ['Taylor Reed', 'Jordan Blake'], EXITS = ['Wholesale', 'Wholesale', 'Wholesale', 'Novation', 'Novation', 'Retail Listing', 'Fix & Flip'];
const PAYROLL = ['ACQ Payroll', 'OPS Payroll', 'TC Payroll', 'DISPO Payroll', 'CONSULTING', 'General Expenses'], PAY = [18000, 9000, 5000, 7000, 3000, 4200], STREETS = ['Oak St', 'Palm Ave', 'Main St', 'Bay Rd', 'Lake Dr', 'Sunset Blvd'];
export async function demo(today = new Date().toISOString().slice(0, 10)) {
  const rows = { costs: [], revenues: [], kpis: [] }, y = today.slice(0, 4), last = Number(today.slice(5, 7)), end = Number(today.slice(8, 10)); let n = 100;
  for (let m = 1; m <= last; m += 1) {
    const mm = `${y}-${pad(m)}`, days = m === last ? end : 28, eom = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    if (m < last) { SOURCES.forEach((source, i) => rows.costs.push({ date: eom, source, cost: Math.round(SPEND[i] * (0.8 + rnd() * 0.5)) })); PAYROLL.forEach((source, i) => rows.costs.push({ date: eom, source, cost: PAY[i] })); }
    for (let i = 0; i < Math.round((85 * days) / 28); i += 1) {
      const source = of([...SOURCES, SOURCES[0], SOURCES[2], 'Old List']), acq = of(ACQ), fus = of(FUS), d = 1 + Math.floor(rnd() * days), day = `${mm}-${pad(d)}`, address = `${n += 7} ${of(STREETS)}, Sample City`, lk = n.toString(16).padStart(16, '0'), good = rnd() < 0.5, base = { source, acq, fus, address, lk, created: day };
      const add = (kpi, more = {}) => rows.kpis.push({ ...base, kpi, date: day, ...more });
      add('Lead', { quality: good ? 'Qualified' : rnd() < 0.8 ? 'Disqualified' : 'Pending', date: good || rnd() < 0.8 ? day : '' }); if (!good) continue;
      add('Lead Assigned'); if (rnd() < 0.3) add('Live Transfer Successful'); if (rnd() < 0.7) add('Appointment Set'); else continue;
      if (rnd() < 0.2) { add('No-show'); continue; } add('Appointment Held'); if (rnd() < 0.75) add('Offer Made'); else continue;
      if (rnd() < 0.45) add('Contract Sent'); else { add('Rejected Offer'); continue; } if (rnd() < 0.7) add('Contract Signed'); else continue;
      if (rnd() < 0.8) { add('Closed Deal'); const exit = of(EXITS); rows.revenues.push({ date: `${mm}-${pad(Math.min(days, d + 5))}`, address, source, exit, acq, fus, agent: 'Riley Quinn', dispo: 'Sam Porter', dispo_lm: 'Sam Porter', revenue: Math.round((exit === 'Novation' ? 32000 : exit === 'Fix & Flip' ? 45000 : 17000) * (0.6 + rnd() * 0.9)) }); }
    }
  }
  const docs = {}; let id = 0;
  for (const [tab, list] of Object.entries(rows)) for (const r of list) { const { row, errors } = cleanRow(tab, r); if (Object.keys(errors).length) throw new Error(JSON.stringify(errors)); const s = shardOf(tab, row); (docs[`${tab}/${s}`] ||= {})[`${s}~${(id += 1).toString(36).padStart(12, '0')}`] = pack({ ...row, v: 1, byName: 'Demo Owner', at: Date.now() }); }
  await Promise.all(Object.entries(docs).map(([p, r]) => db().doc(p).set({ rows: r })));
  await db().doc('settings/app').set({ active_sources: SOURCES, start_date: `${y}-01-01` });
  await db().doc('meta/team').set({ at: Date.now() + 1e10, people: [['Demo Owner', 'owner', 'manager', ''], ['Morgan Lee', 'morgan', 'manager', ''], ['Alex Stone', 'alex', 'lead', 'ACQ'], ['Taylor Reed', 'taylor', 'member', 'FUS']].map(([name, e, role, dept]) => ({ name, email: `${e}@totalchb.com`, role, dept, photo: '' })) });
  return Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.length]));
}
if (process.argv[1]?.endsWith('demo.js')) { const { start } = await import('./dev.js'); console.log(await demo()); await start(); console.log('ready http://localhost:4173'); }
