// Renaming a source or cost category, an exit strategy, or a person, everywhere the name is kept. Shared by the server
// (saved data) and the page (unsaved work).
import { FOLLOW_UP, RENAMED_EXITS } from './config.js';
import { colorKey, colorOf } from './colors.js';
import { PARTS, exitChoices, flipName } from './flips.js';
import { DROPDOWNS, dropdown, isFixedCost } from './lists.js';

const LISTS = ['active_sources', 'inactive_sources', 'non_marketing', 'payroll'], PEOPLE = Object.keys(DROPDOWNS).filter((k) => k !== 'exit');
/** Where each kind of name lives in the rows. A person is the same person in every role, so all of them change together. */
export const FIELDS = { source: { costs: ['source'], revenues: ['source'], kpis: ['source'] }, exit: { revenues: ['exit'] }, person: { revenues: PEOPLE, kpis: ['acq', 'fus', 'lead_agent'] } };
/** The pages someone must be able to edit before they can rename. */
export const NEEDS = { source: ['settings', 'costs', 'revenues', 'projections'], exit: ['settings', 'revenues', 'projections'], person: ['settings', 'revenues'] };
/** Check ids are 'code|name|…' and may join several names with commas: swap whole names only. */
const inId = (id, from, to) => id.split('|').map((x) => (x === from ? to : x.split(',').map((y) => (y === from ? to : y)).join())).join('|');
const swap = (xs, from, to) => xs.map((x) => (x === from ? to : x));

/** The new name for `x`, or `x` itself. Renaming an exit takes its parts along: Fix & Flip Purchase and Fix & Flip Sale. */
export const renamed = (x, from, to, kind) => (x === from ? to : (kind === 'exit' && PARTS.map((p) => [`${from} ${p}`, `${to} ${p}`]).find(([a]) => a === x)?.[1]) || x);
/** Why this can't be the new name, or ''. */
export function badName(from, to, kind = 'source') {
  if (!to || to.length > 200) return 'Type the new name.';
  if (to === from) return 'That is already its name.';
  if (/[|,]/.test(to)) return "A name can't have a comma or a | in it.";
  if (kind === 'source' && [from, to].includes(FOLLOW_UP)) return `${FOLLOW_UP} is the app's own name, so it can't be used here.`;
  if (kind === 'exit' && Object.hasOwn(RENAMED_EXITS, to)) return `The app reads "${to}" as ${RENAMED_EXITS[to]}. Choose another name.`;
  return '';
}
const rowsOf = (p) => [p.sources, p.non, p.marketing, p.non_marketing, p.revenue].filter(Array.isArray), exitsOf = (p) => [...(p.sources || []).flatMap((s) => s.exits || []), ...(p.revenue || [])], exitName = (e) => RENAMED_EXITS[e.exit] || e.exit;
export function planHas(p, name, kind = 'source') {
  if (kind === 'exit') return exitsOf(p).some((e) => renamed(exitName(e), name, '', kind) !== exitName(e));
  return kind === 'source' && (rowsOf(p).some((rows) => rows.some((r) => r.source === name)) || Object.hasOwn(p.drivers || {}, name));
}
/** The same plan (either kind) under the new name. Untouched if it doesn't use the old one, or already has the new one. */
export function renamePlan(p, from, to, kind = 'source') {
  if (!planHas(p, from, kind) || planHas(p, to, kind)) return p;
  const next = structuredClone(p); if (next.fixed) next.fixed = next.fixed.map((id) => inId(id, from, to));
  if (kind === 'exit') { for (const e of exitsOf(next)) { const n = renamed(exitName(e), from, to, kind); if (n !== exitName(e)) e.exit = n; } return next; }
  for (const rows of rowsOf(next)) for (const r of rows) if (r.source === from) r.source = to;
  if (next.drivers) next.drivers = Object.fromEntries(Object.entries(next.drivers).map(([k, v]) => [k === from ? to : k, v]));
  return next;
}
/** Is this name on a list in Settings? */
export function settingsHave(st, name, kind = 'source', revenues = []) {
  if (kind === 'exit') return exitChoices(st, revenues).includes(name);
  return kind === 'person' ? Object.values(st.goals || {}).some((g) => g.rows.some((r) => r.name === name)) || PEOPLE.some((k) => st.dropdowns[k]?.includes(name)) : LISTS.some((k) => st[k].includes(name));
}
/** The settings that change. A source or exit keeps the color it had. */
export function renameSettings(st, from, to, kind = 'source', revenues = []) {
  const out = { renames: [...st.renames, { from, to, kind }] }, done = swap(st.quality_done.map((id) => inId(id, from, to)), from, to); if (done.some((x, i) => x !== st.quality_done[i])) out.quality_done = done;
  if (kind !== 'person') { out.colors = { ...st.colors, [colorKey(kind, to)]: colorOf(st, kind, from) }; delete out.colors[colorKey(kind, from)]; }
  if (kind === 'exit' && from === flipName(st)) for (const p of PARTS) { out.colors[colorKey(kind, `${to} ${p}`)] = colorOf(st, kind, `${from} ${p}`); delete out.colors[colorKey(kind, `${from} ${p}`)]; }
  if (kind === 'exit') { out.dropdowns = { ...st.dropdowns, exit: swap(dropdown(st, revenues, 'exit'), from, to) }; if (st.pct_base_excluded_exits.includes(from)) out.pct_base_excluded_exits = swap(st.pct_base_excluded_exits, from, to); return out; }
  if (kind === 'person') { out.dropdowns = Object.fromEntries(Object.entries(st.dropdowns).map(([k, xs]) => [k, k === 'exit' ? xs : swap(xs, from, to)])); if (Object.values(st.goals || {}).some((g) => g.rows.some((r) => r.name === from))) out.goals = Object.fromEntries(Object.entries(st.goals).map(([q, g]) => [q, { ...g, rows: g.rows.map((r) => (r.name === from ? { ...r, name: to } : r)) }])); return out; }
  for (const k of LISTS) if (st[k].includes(from)) out[k] = swap(st[k], from, to);
  if (st.cost_order.includes(from)) out.cost_order = swap(st.cost_order.filter((s) => s !== to), from, to);
  if (!st.non_marketing.includes(from)) { out.cost_type = { ...st.cost_type, [to]: isFixedCost(st, from) ? 'fixed' : 'variable' }; delete out.cost_type[from]; }
  return out;
}
/** What one of the app's own exit names is called now. */
export const exitNow = (st, name) => st.renames.reduce((n, r) => (r.kind === 'exit' && r.from === n ? r.to : n), name);
