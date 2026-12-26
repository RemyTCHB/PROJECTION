// Who can do what. Members are added by hand on the Team Members page: {people: {email: {name, ...permissions}}}. The
// server works out permissions from it on every request. The owner (OWNER_EMAILS in Vercel) always has everything.

// Pages put away by the owner (2026-12-26, Backtest 2026-12-27): nobody can open them and their data isn't sent, but it
// stays in the database. To bring one back, take its key out of ARCHIVED.
export const ARCHIVED = ['kpis', 'pta', 'funnel', 'backtest'];
const ALL_PAGES = {
  projections: { label: 'Projections', levels: ['none', 'view', 'edit'], money: true },
  costs: { label: 'Costs', levels: ['none', 'view', 'edit'], money: true },
  revenues: { label: 'Revenues', levels: ['none', 'view', 'edit'] },
  kpis: { label: 'KPIs', levels: ['none', 'view', 'edit'] },
  pta: { label: 'PTA', levels: ['none', 'view'] },
  funnel: { label: 'Funnel', levels: ['none', 'view'] },
  backtest: { label: 'Backtest', levels: ['none', 'view'], money: true },
  quality: { label: 'Data Quality', levels: ['none', 'view'] },
  settings: { label: 'Settings', levels: ['none', 'view', 'edit'] },
};
export const PAGES = Object.fromEntries(Object.entries(ALL_PAGES).filter(([k]) => !ARCHIVED.includes(k)));
export const SWITCHES = {
  money: { label: 'See Costs And Profit', help: 'Off hides Projections, Costs, and every cost and profit number.' },
  manage: { label: 'Manage Team Members', help: 'Add and remove people, change what they can do, and see the Change History.' },
};
const every = (f) => Object.fromEntries(Object.entries(PAGES).map(([k, p]) => [k, f(k, p)]));
export const NONE = { ...every(() => 'none'), money: false, manage: false };
export const FULL = { ...every((k, p) => p.levels.at(-1)), money: true, manage: true };
/** The two ready-made choices when adding someone. */
export const PRESETS = {
  view: { label: 'View Only', help: 'Sees everything, changes nothing.', grant: { ...every((k) => (k === 'settings' ? 'none' : 'view')), money: true, manage: false } },
  edit: { label: 'Can Edit', help: 'Changes plans, costs, revenues and settings.', grant: { ...FULL, manage: false } },
};
/** 'view', 'edit' or 'custom': which ready-made choice someone's pages match. */
export const presetOf = (g) => Object.keys(PRESETS).find((k) => Object.keys(PAGES).every((p) => g[p] === PRESETS[k].grant[p])) || 'custom';

/** Only known keys with allowed values. Throws on anything else. */
export function cleanGrant(g) {
  const out = { ...NONE };
  for (const [k, v] of Object.entries(g || {})) {
    if (ARCHIVED.includes(k)) continue;  // saved before the page was put away
    if (PAGES[k]) { if (!PAGES[k].levels.includes(v)) throw new Error(`Bad level for ${k}.`); } else if (SWITCHES[k]) { if (typeof v !== 'boolean') throw new Error(`Bad value for ${k}.`); } else throw new Error(`Unknown permission ${k}.`);
    out[k] = v;
  }
  return out;
}
export const isEmail = (e) => typeof e === 'string' && e.length <= 200 && /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(e);
/** The members list as it is kept, whatever version saved it (older ones also held roles, and no names). */
export function membersOf(config) {
  return Object.entries(config?.people || {}).map(([email, { name, ...g }]) => { const grant = { ...NONE }; for (const [k, v] of Object.entries(g)) if (PAGES[k]?.levels.includes(v) || (SWITCHES[k] && typeof v === 'boolean')) grant[k] = v; return { email, name: name || '', grant }; })
    .sort((a, b) => ((a.name || a.email).toLowerCase() < (b.name || b.email).toLowerCase() ? -1 : 1));
}
/** A person's permissions, plus which data the database lets them read. */
export function permsFor(config, { email, owner = false }) {
  const p = owner ? { ...FULL } : { ...(membersOf(config).find((m) => m.email === email)?.grant || NONE) };
  for (const k of ARCHIVED) p[k] = 'none';
  if (!p.money) for (const [k, x] of Object.entries(PAGES)) if (x.money) p[k] = 'none';
  const any = (...ks) => ks.some((k) => p[k] !== 'none');
  p.reads = {
    costs: p.money && any('projections', 'costs', 'funnel', 'backtest', 'quality', 'settings'),
    revenues: any('projections', 'revenues', 'pta', 'funnel', 'backtest', 'quality', 'settings'),
    kpis: any('kpis', 'pta', 'funnel'),
    projections: any('projections'),
  };
  p.any = Object.keys(PAGES).some((k) => p[k] !== 'none') || p.manage;
  return p;
}
