export const DASH = '—';
const ok = (v) => typeof v === 'number' && Number.isFinite(v);
export const money = (v, d = 0) => (ok(v) ? `${v < 0 && Number(Math.abs(v).toFixed(d)) ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}` : DASH);
/** Money as kept: cents only when there are some. */
export const cents = (v) => money(v, ok(v) && !Number.isInteger(v) ? 2 : 0);
export const num = (v, d = null) => (ok(v) ? v.toLocaleString('en-US', { maximumFractionDigits: d ?? (Math.abs(v) < 100 && !Number.isInteger(v) ? 1 : 0) }) : DASH);
export const pct = (v, d = 1) => (ok(v) ? `${(v * 100).toFixed(d)}%` : DASH);
export const times = (v) => (ok(v) ? `${v.toFixed(2)}x` : DASH);
export const plural = (n, word, many = `${word}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? word : many}`;
/** '2026-11-30T…' -> '11/30/2026' */
export const day = (d) => (d ? `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}` : '');
const ET = (o) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...o });
const STAMP = ET({ month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
export const stamp = (ms) => (ms ? STAMP.format(ms) : '');
const ISO = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
export const easternDay = (ms) => ISO.format(ms);
const CLOCK = ET({ weekday: 'short', month: '2-digit', day: '2-digit', year: 'numeric' }), TIME = ET({ hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
export const clock = (ms) => [CLOCK.format(ms).replace(',', ''), TIME.format(ms)];
export const ago = (ms, now) => { const m = Math.round((now - ms) / 6e4); return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
/** 'Sat, Dec 26, 2026 at 10:28 AM' from a KPI's date ('2026-12-26T10:28:25', or just the day). */
export function when(d) {
  if (!d) return '—'; const u = new Date(`${d.length > 10 ? d : `${d}T12:00:00`}Z`), day = u.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  return d.length > 10 ? `${day} at ${u.toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' })}` : day;
}
