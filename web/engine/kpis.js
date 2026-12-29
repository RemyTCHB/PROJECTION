// Importing KPIs again and again without counting anything twice. A lead is the same lead when its GHL link and the time it
// came in match; any other KPI when the link, the KPI and its time match. A file may show less of the time than the app has
// (no seconds, or only the day), so times match on what both have.
import { TABLES } from './rows.js';
import { addrKey } from './keys.js';

const FIELDS = TABLES.kpis.fields, timed = (d) => (d || '').length > 10;
export function sameTime(a, b) {
  if (!a || !b) return a === b || (!a && !b); if (a.slice(0, 10) !== b.slice(0, 10)) return false;
  if (!timed(a) || !timed(b)) return true; return a.slice(11, 16) === b.slice(11, 16) && (a.slice(17) === b.slice(17) || a.slice(17) === '00' || b.slice(17) === '00');
}
const whenOf = (r) => (r.kpi === 'Lead' ? r.created || r.date : r.date), idOf = (r, by) => `${by === 'lk' ? r.lk : addrKey(r.address)}|${r.kpi}|${(whenOf(r) || '').slice(0, 10)}`;
/** What an import would do: rows to add, rows to change (with the id and version they have here), and how many are here already. */
export function matchKpis(have, incoming) {
  const index = { lk: new Map(), addr: new Map() }, used = new Set(), fresh = [], changed = [], seen = []; let same = 0;
  const put = (map, k, r) => { if (!k.startsWith('|')) { const xs = map.get(k); if (xs) xs.push(r); else map.set(k, [r]); } };
  for (const r of have) { put(index.lk, idOf({ ...r, lk: r.lk || '' }, 'lk'), r); if (!r.lk) put(index.addr, idOf(r, 'addr'), r); }
  const find = (r) => { const xs = (r.lk && index.lk.get(idOf(r, 'lk'))) || (r.lk ? index.addr : null)?.get(idOf(r, 'addr')) || (!r.lk && [...(index.addr.get(idOf(r, 'addr')) || []), ...have.filter((h) => h.kpi === r.kpi && sameTime(whenOf(h), whenOf(r)) && addrKey(h.address) && addrKey(h.address) === addrKey(r.address))]) || []; const open = xs.filter((h) => !used.has(h) && sameTime(whenOf(h), whenOf(r))); return open.find((h) => whenOf(h) === whenOf(r)) || open[0]; };
  for (const r of incoming) {
    const old = find(r); if (!old) { const twin = seen.find((x) => x.lk && x.lk === r.lk && x.kpi === r.kpi && whenOf(x) === whenOf(r)); if (twin) { same += 1; continue; } fresh.push(r); seen.push(r); continue; }
    used.add(old); const next = { ...old }; let differs = false;
    for (const f of FIELDS) { const v = r[f.key]; if (!v || v === old[f.key] || (f.type === 'date' && sameTime(old[f.key], v))) continue; next[f.key] = v; differs = true; }  // a blank never wipes what is here
    if (differs) changed.push(next); else same += 1;
  }
  return { fresh, changed, same };
}
