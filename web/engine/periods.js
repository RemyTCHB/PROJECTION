// Months are 'YYYY-MM' strings and days 'YYYY-MM-DD' strings, so they compare and sort as text.
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');
const ym = (k) => [Number(k.slice(0, 4)), Number(k.slice(5, 7))];
const make = (y, m) => `${y}-${pad(m)}`;

export const monthOf = (day) => day.slice(0, 7);
export const monthLabel = (k) => `${NAMES[ym(k)[1] - 1]} ${k.slice(0, 4)}`;
export const daysIn = (k) => { const [y, m] = ym(k); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const lastDay = (k) => `${k}-${pad(daysIn(k))}`;
export function addMonths(k, n) { const [y, m] = ym(k), i = y * 12 + m - 1 + n; return make(Math.floor(i / 12), (i % 12) + 1); }
export function monthRange(a, b) { const out = []; for (let m = a; m <= b; m = addMonths(m, 1)) out.push(m); return out; }
export function monthsAgo(k, today) { const [y, m] = ym(k), [ty, tm] = ym(today); return (ty - y) * 12 + tm - m; }

export function periodOf(k, grain) {
  const [y, m] = ym(k), q = Math.floor((m - 1) / 3) + 1;
  const [key, label, first, n] = {
    month: () => [k, monthLabel(k), k, 1],
    quarter: () => [`${y}-Q${q}`, `Q${q} ${y}`, make(y, 3 * q - 2), 3],
    half: () => [`${y}-H${m <= 6 ? 1 : 2}`, `H${m <= 6 ? 1 : 2} ${y}`, make(y, m <= 6 ? 1 : 7), 6],
    year: () => [String(y), String(y), make(y, 1), 12],
  }[grain]();
  return period(grain, key, label, Array.from({ length: n }, (_, i) => addMonths(first, i)));
}
export function period(grain, key, label, months) {
  return { grain, key, label, months, start: `${months[0]}-01`, end: lastDay(months.at(-1)), days: months.reduce((s, m) => s + daysIn(m), 0) };
}
export function parsePeriod(key) {
  if (key.includes('-Q')) { const [y, q] = key.split('-Q'); return periodOf(make(y, 3 * q - 2), 'quarter'); }
  if (key.includes('-H')) { const [y, h] = key.split('-H'); return periodOf(make(y, h === '1' ? 1 : 7), 'half'); }
  return key.includes('-') ? periodOf(key, 'month') : periodOf(`${key}-01`, 'year');
}
/** Periods of the grain covering first..last, each trimmed to the months inside the range. */
export function periodsInRange(first, last, grain) {
  const by = new Map();
  for (const m of monthRange(first, last)) { const p = periodOf(m, grain); if (!by.has(p.key)) by.set(p.key, p); }
  return [...by.values()].map((p) => period(p.grain, p.key, p.label, p.months.filter((m) => m >= first && m <= last)));
}
export const completedMonths = (today, start) => monthRange(monthOf(start), addMonths(monthOf(today), -1));
/** A lead cohort still maturing: its last month is within the last n months. */
export const isRecent = (months, today, n) => months.length > 0 && n > 0 && monthsAgo([...months].sort().at(-1), today) < n;
/** The last completed month such that it and every completed month before it have costs, plus the ones missing. */
export function costCompleteThrough(have, today, start) {
  const done = completedMonths(today, start); let last = null;
  for (const m of done) { if (!have.has(m)) break; last = m; }
  return [last, done.filter((m) => !have.has(m))];
}
export function elapsedDays(p, today) {
  if (today < p.start) return 0;
  if (today >= p.end) return p.days;
  return Math.round((Date.parse(today) - Date.parse(p.start)) / 864e5) + 1;
}
export function quarterOptions(start, today) {
  const first = periodOf(monthOf(start), 'quarter'), last = periodOf(addMonths(monthOf(today), 3), 'quarter');
  return monthRange(first.months[0], last.months[0]).filter((m) => (ym(m)[1] - 1) % 3 === 0).map((m) => periodOf(m, 'quarter'));
}
