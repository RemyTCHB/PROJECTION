// Who can do what. Members are added by hand on the Team Members page: {people: {email: {name, ...permissions}}}. The
// server works out permissions from it on every request. The owner (OWNER_EMAILS in Vercel) always has everything.

// Pages put away by the owner (2026-12-26, Backtest 2026-12-27): nobody can open them and their data isn't sent, but it
// stays in the database. To bring one back, take its key out of ARCHIVED.
export const ARCHIVED = ['kpis', 'funnel', 'backtest'];
// Being built: access can be set up already, but the page isn't there and none of its data is sent yet.
export const SOON = [];
const ALL_PAGES = {
  projections: { label: 'Projections', levels: ['none', 'view', 'edit'], money: true, help: 'Plans, with every cost and profit in them' },
  pta: { label: 'PTA', levels: ['none', 'view', 'edit'], help: 'How the team did, with revenue. Edit also imports KPIs' },
  costs: { label: 'Costs', levels: ['none', 'view', 'edit'], money: true, help: 'Marketing and non-marketing costs' },
  revenues: { label: 'Revenues', levels: ['none', 'view', 'edit'], help: 'Every deal and its revenue' },
  kpis: { label: 'KPIs', levels: ['none', 'view', 'edit'] },
  funnel: { label: 'Funnel', levels: ['none', 'view'] },
  backtest: { label: 'Backtest', levels: ['none', 'view'], money: true },
  quality: { label: 'Data Quality', levels: ['none', 'view'], help: 'Checks on the pages they can see' },
  settings: { label: 'Settings', levels: ['none', 'view', 'edit'], help: 'Sources, names, colors and the backup' },
};
export const PAGES = Object.fromEntries(Object.entries(ALL_PAGES).filter(([k]) => !ARCHIVED.includes(k) || SOON.includes(k)));
export const MANAGE = { label: 'Manage Team Members', help: 'Add and remove people, change what they can do, and see the Change History.' };
const every = (f) => Object.fromEntries(Object.entries(PAGES).map(([k, p]) => [k, f(k, p)]));
export const NONE = { ...every(() => 'none'), manage: false };
export const FULL = { ...every((k, p) => p.levels.at(-1)), manage: true };
/** Starting points when adding someone. Every page can then be changed on its own. */
export const PRESETS = {
  view: { label: 'View Everything', grant: { ...every((k) => (k === 'settings' ? 'none' : 'view')), manage: false } },
  edit: { label: 'Edit Everything', grant: { ...FULL, manage: false } },
  pta: { label: 'PTA Only', grant: { ...NONE, pta: 'view' } },
};
/** The starting point someone's pages match, or 'custom'. */
export const presetOf = (g) => Object.keys(PRESETS).find((k) => Object.keys(PAGES).every((p) => g[p] === PRESETS[k].grant[p])) || 'custom';

/** Only known keys with allowed values. Throws on anything else. */
export function cleanGrant(g) {
  const out = { ...NONE };
  for (const [k, v] of Object.entries(g || {})) {
    if ((ARCHIVED.includes(k) && !PAGES[k]) || k === 'money') continue;  // saved before the page was put away, or before each page was chosen on its own
    if (PAGES[k]) { if (!PAGES[k].levels.includes(v)) throw new Error(`Bad level for ${k}.`); } else if (k === 'manage') { if (typeof v !== 'boolean') throw new Error(`Bad value for ${k}.`); } else throw new Error(`Unknown permission ${k}.`);
    out[k] = v;
  }
  return out;
}
export const isEmail = (e) => typeof e === 'string' && e.length <= 200 && /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(e);
/** The members list as it is kept, whatever version saved it (older ones also held roles, and no names). */
export function membersOf(config) {
  return Object.entries(config?.people || {}).map(([email, { name, ...g }]) => { const grant = { ...NONE }; for (const [k, v] of Object.entries(g)) if (PAGES[k]?.levels.includes(v) || (k === 'manage' && typeof v === 'boolean')) grant[k] = v;
    if (g.money === false) for (const k of Object.keys(PAGES)) if (PAGES[k].money) grant[k] = 'none';  // an older switch that hid costs and profit
    return { email, name: name || '', grant }; })
    .sort((a, b) => ((a.name || a.email).toLowerCase() < (b.name || b.email).toLowerCase() ? -1 : 1));
}
/** A person's permissions, plus which data the database lets them read. */
export function permsFor(config, { email, owner = false }) {
  const p = owner ? { ...FULL } : { ...(membersOf(config).find((m) => m.email === email)?.grant || NONE) };
  for (const k of ARCHIVED) if (!SOON.includes(k)) p[k] = 'none';
  if (p.pta === 'edit') p.kpis = 'edit';  // KPIs have no page of their own: whoever can edit the PTA imports them
  p.money = Object.keys(PAGES).some((k) => PAGES[k].money && p[k] !== 'none');  // sees costs and profit somewhere
  const any = (...ks) => ks.some((k) => p[k] !== 'none' && !SOON.includes(k));
  p.reads = {
    costs: p.money && any('projections', 'costs', 'funnel', 'backtest', 'quality', 'settings'),
    revenues: any('projections', 'revenues', 'pta', 'funnel', 'backtest', 'quality', 'settings'),
    kpis: any('kpis', 'pta', 'funnel'),
    projections: any('projections'),
  };
  p.any = Object.keys(PAGES).some((k) => p[k] !== 'none') || p.manage;
  return p;
}
