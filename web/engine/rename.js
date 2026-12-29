// Renaming a source or cost line everywhere its name is kept. Shared by the server (saved data) and the page (unsaved work).
import { FOLLOW_UP } from './config.js';
import { colorKey, colorOf } from './colors.js';
import { isFixedCost } from './lists.js';

const LISTS = ['active_sources', 'inactive_sources', 'non_marketing', 'payroll'];
/** Check ids are 'code|name|…' and may join several names with commas: swap whole names only. */
const inId = (id, from, to) => id.split('|').map((x) => (x === from ? to : x.split(',').map((y) => (y === from ? to : y)).join())).join('|');

/** Why this can't be the new name, or ''. */
export function badName(from, to) {
  if (!to || to.length > 200) return 'Type the new name.';
  if (to === from) return 'That is already its name.';
  if (/[|,]/.test(to)) return "A name can't have a comma or a | in it.";
  if ([from, to].includes(FOLLOW_UP)) return `${FOLLOW_UP} is the app's own name, so it can't be used here.`;
  return '';
}
const rowsOf = (p) => [p.sources, p.non, p.marketing, p.non_marketing, p.revenue].filter(Array.isArray);
export const planHas = (p, name) => rowsOf(p).some((rows) => rows.some((r) => r.source === name)) || Object.hasOwn(p.drivers || {}, name);
/** The same plan (either kind) under the new name. Untouched if it doesn't use the old one, or already has the new one. */
export function renamePlan(p, from, to) {
  if (!planHas(p, from) || planHas(p, to)) return p;
  const next = structuredClone(p); for (const rows of rowsOf(next)) for (const r of rows) if (r.source === from) r.source = to;
  if (next.drivers) next.drivers = Object.fromEntries(Object.entries(next.drivers).map(([k, v]) => [k === from ? to : k, v]));
  if (next.fixed) next.fixed = next.fixed.map((id) => inId(id, from, to));
  return next;
}
export const settingsHave = (st, name) => LISTS.some((k) => st[k].includes(name));
/** The settings that change. The source keeps the color it had. */
export function renameSettings(st, from, to) {
  const out = { colors: { ...st.colors, [colorKey('source', to)]: colorOf(st, 'source', from) }, renames: [...st.renames, { from, to }] }; delete out.colors[colorKey('source', from)];
  for (const k of LISTS) if (st[k].includes(from)) out[k] = st[k].map((s) => (s === from ? to : s));
  if (st.cost_order.includes(from)) out.cost_order = st.cost_order.filter((s) => s !== to).map((s) => (s === from ? to : s));
  if (!st.non_marketing.includes(from)) { out.cost_type = { ...st.cost_type, [to]: isFixedCost(st, from) ? 'fixed' : 'variable' }; delete out.cost_type[from]; }
  const done = st.quality_done.map((id) => inId(id, from, to)); if (done.some((x, i) => x !== st.quality_done[i])) out.quality_done = done;
  return out;
}
