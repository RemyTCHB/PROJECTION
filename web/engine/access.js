// Who can do what. The access panel saves {roles: {manager: {...}, ...}, people: {email: {...}}}; the server works out
// each person's permissions from it and their role in the Team Hub. A person's own setting wins over their role's.
export const ROLES = { manager: 'Managers', admin: 'Admins', lead: 'Team Leaders', member: 'Members' };
// Pages put away by the owner (2026-12-26, Backtest 2026-12-27): nobody can open them and their data isn't sent, but it stays in the database.
// To bring one back, take its key out of ARCHIVED.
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
  money: { label: 'See Costs And Profit', help: 'Off hides every cost, profit and ROAS. Projections, Costs and Backtest need it.' },
  manage: { label: 'Manage Access', help: 'Open this panel, load or clear data, and see the Change History.' },
};
const every = (level, on) => ({ ...Object.fromEntries(Object.entries(PAGES).map(([k, p]) => [k, level === 'none' ? 'none' : p.levels.at(-1)])), money: on, manage: on });
export const FULL = every('edit', true);
export const NONE = every('none', false);
export const DEFAULT_ACCESS = { roles: { manager: FULL, admin: NONE, lead: NONE, member: NONE }, people: {} };

/** Only known keys with allowed values. Throws on anything else. */
export function cleanGrant(g, partial = false) {
  const out = {};
  for (const [k, v] of Object.entries(g || {})) {
    if (ARCHIVED.includes(k)) continue;  // saved before the page was put away
    if (PAGES[k]) { if (!PAGES[k].levels.includes(v)) throw new Error(`Bad level for ${k}.`); } else if (SWITCHES[k]) { if (typeof v !== 'boolean') throw new Error(`Bad value for ${k}.`); } else throw new Error(`Unknown permission ${k}.`);
    out[k] = v;
  }
  return partial ? out : { ...NONE, ...out };
}
export function cleanAccess(c) {
  const roles = Object.fromEntries(Object.keys(ROLES).map((r) => [r, cleanGrant(c?.roles?.[r])])), people = {};
  for (const [e, g] of Object.entries(c?.people || {})) {
    if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(e)) throw new Error('That email address is not valid.');
    const x = cleanGrant(g, true); if (Object.keys(x).length) people[e.toLowerCase()] = x;
  }
  return { roles, people };
}
/** A person's permissions, plus which data the database lets them read. */
export function permsFor(config, { email, role = '', owner = false }) {
  const c = config || DEFAULT_ACCESS, p = owner ? { ...FULL } : { ...NONE, ...(c.roles[role] || {}), ...(c.people[email] || {}) };
  for (const k of ARCHIVED) p[k] = 'none';
  if (!p.money) for (const [k, x] of Object.entries(PAGES)) if (x.money) p[k] = 'none';
  const any = (...ks) => ks.some((k) => p[k] !== 'none');
  p.reads = {
    costs: p.money && any('projections', 'costs', 'funnel', 'backtest', 'quality', 'settings'),
    revenues: any('projections', 'revenues', 'pta', 'funnel', 'backtest', 'quality', 'settings'),
    kpis: any('kpis', 'pta', 'funnel'),
    projections: any('projections'),
  };
  p.any = Object.keys(PAGES).some((k) => p[k] !== 'none');
  return p;
}
