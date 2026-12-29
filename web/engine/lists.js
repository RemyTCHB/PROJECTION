// Name lists people control in Settings: the Revenues dropdowns, the order of cost lines, and fixed or variable cost.
import { KNOWN_EXITS } from './config.js';
import { uniq } from './core.js';

export const DROPDOWNS = { acq: 'ACQ', fus: 'FUS', dispo: 'DISPO', dispo_lm: 'DISPO LM', agent: 'AGENT', exit: 'Exit Strategy' };
/** What the app's own Fix & Flip is called now (it can be renamed in Settings), and its two parts (engine/flips.js). */
export const PARTS = ['Purchase', 'Sale'], flipName = (st) => (st.renames || []).reduce((n, r) => (r.kind === 'exit' && r.from === n ? r.to : n), 'Fix & Flip'), flipParts = (st) => PARTS.map((p) => `${flipName(st)} ${p}`);
const abc = (xs) => [...xs].sort((a, b) => a.localeCompare(b));
/** What a Revenues dropdown offers: the list kept in Settings, or every name in use until someone changes it. */
export function dropdown(st, revenues, key) {
  if (st.dropdowns[key]) return st.dropdowns[key];
  const used = uniq(revenues.map((r) => r[key])).filter((x) => x && !(key === 'exit' && flipParts(st).includes(x))); return key === 'exit' ? [...KNOWN_EXITS, ...abc(used.filter((x) => !KNOWN_EXITS.includes(x)))] : abc(used);
}
export const checkDropdowns = (v, names) => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([k, xs]) => Object.hasOwn(DROPDOWNS, k) && names(xs));

/** Cost lines in the order kept in Settings. A line that isn't in it yet goes last, until someone moves it. */
export function costOrder(st, names) {
  const first = [...st.active_sources, ...abc(names.filter((n) => !st.active_sources.includes(n) && !st.non_marketing.includes(n))), ...st.non_marketing];
  return uniq([...st.cost_order, ...first]).filter((n) => names.includes(n));
}

/** A fixed cost doesn't move with the number of deals. SEO sources start fixed; the switch in Settings wins. */
export const isFixedCost = (st, name) => (Object.hasOwn(st.cost_type, name) ? st.cost_type[name] === 'fixed' : /^seo\b/i.test(name));
export const checkCostType = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= 300 && Object.entries(v).every(([k, t]) => k && k.length <= 200 && ['fixed', 'variable'].includes(t));
