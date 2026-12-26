import { html, render, useEffect, useRef, useState } from '../vendor/ui.js';
import { boot, dataReady, now, signIn, signOut, useStore } from './data.js';
import { Btn, Dialog, Icon, ask } from './ui.js';
import { clock, stamp } from './format.js';
import { ARCHIVED, ROLES } from '../engine/access.js';
import { Projections, forgetDrafts, hasUnsaved } from './projections.js';
import { RowsPage } from './tables.js';
import { Pta } from './pta.js';
import { Funnel } from './funnel.js';
import { Quality } from './checks.js';
import { Backtest } from './backtest.js';
import { Settings } from './settings.js';
import { Access, History } from './access.js';
import { Help } from './help.js';

const TABS = [['projections', 'Projections', Projections], ['costs', 'Costs', RowsPage], ['revenues', 'Revenues', RowsPage], ['kpis', 'KPIs', RowsPage], ['pta', 'PTA', Pta], ['funnel', 'Funnel', Funnel], ['backtest', 'Backtest', Backtest], ['quality', 'Data Quality', Quality]];
const PAGES = TABS.filter(([k]) => !ARCHIVED.includes(k));
const EXTRA = { settings: Settings, access: Access, history: History, help: Help };
const allowed = (perms, k) => (k === 'help' ? true : k === 'access' || k === 'history' ? perms.manage : perms[k] && perms[k] !== 'none');
const go = (k) => { location.hash = k; };

const Face = ({ p, size = 40 }) => html`<span class="face" style=${`width:${size}px;height:${size}px;font-size:${size * 0.36}px`}>${(p.name || p.email || '?').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase()}${p.photo && html`<img src=${p.photo} alt="" referrerpolicy="no-referrer" onError=${(e) => e.target.remove()} />`}</span>`;
const roleText = (me) => [me.owner ? 'Owner' : { manager: 'Manager', admin: 'Admin', lead: 'Team Leader', member: 'Member' }[me.role] || 'Guest', me.dept].filter(Boolean).join(' · ');

function useTick(ms) { const [, set] = useState(0); useEffect(() => { const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t); }, []); }
function useAway(open, close) { const ref = useRef(); useEffect(() => { if (!open) return undefined; const f = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) close(); }; addEventListener('pointerdown', f); addEventListener('keydown', f); return () => { removeEventListener('pointerdown', f); removeEventListener('keydown', f); }; }, [open]); return ref; }

const SYNC = { live: ['Live: Everything Is Saved', 'You see every change as it happens.'], saving: ['Saving…', 'Your change is on its way.'], failed: ['Not Saved', ''], offline: ['Offline', ''] };
function Clock() {
  useTick(1000); const s = useStore(), [open, set] = useState(false), ref = useAway(open, () => set(false)), [d, t] = clock(now()), [title, text] = SYNC[s.sync];
  return html`<div class="drop" ref=${ref}><button type="button" class=${`clock ${s.sync}`} onClick=${() => set(!open)} aria-label=${title}><i></i><span class="d">${d}</span><span>${t}</span></button>
    ${open && html`<div class="panel g-pop"><h4>${title}</h4><p>${s.failed || text}</p>${s.lastSaved ? html`<p class="note">Last saved ${stamp(s.lastSaved)}</p>` : ''}${['failed', 'offline'].includes(s.sync) && html`<${Btn} kind="indigo" onClick=${() => location.reload()}>Retry Now<//>`}</div>`}</div>`;
}
const onlineNow = (s) => Object.entries(s.presence).map(([email, p]) => ({ email, ...p, seen: Object.values(p.devices || {}).filter((x) => now() - x.at < 3e5) })).filter((p) => p.seen.length).sort((a, b) => (a.name < b.name ? -1 : 1));
const Online = ({ people }) => html`<h4>Online Now</h4>${people.map((p) => html`<div class="who" key=${p.email}><${Face} p=${p} size=${30} /><span><b>${p.name}</b><small>${[p.dept, p.seen.some((x) => x.phone) ? 'Phone' : 'Desktop'].filter(Boolean).join(' · ')}</small></span></div>`)}`;
function Active() {
  useTick(3e4); const s = useStore(), [open, set] = useState(false), ref = useAway(open, () => set(false)), people = onlineNow(s);
  return html`<div class="drop desk" ref=${ref}><button type="button" class="active" onClick=${() => set(!open)}><i></i>Active <b>${people.length}</b></button>${open && html`<div class="panel g-pop end"><${Online} people=${people} /></div>`}</div>`;
}
const setTheme = (t) => { document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch { /* no storage */ } dispatchEvent(new Event('themechange')); };
function Theme({ words }) {
  const [t, set] = useState(document.documentElement.dataset.theme), pick = (x) => { setTheme(x); set(x); };
  return html`<div class=${`theme ${words ? 'words' : 'desk'}`} role="group" aria-label="Light or dark">${[['light', 'sun', 'Light'], ['dark', 'moon', 'Dark']].map(([k, i, w]) => html`<button type="button" key=${k} aria-pressed=${String(t === k)} title=${words ? undefined : w} aria-label=${w} onClick=${() => pick(k)}><${Icon} name=${i} />${words && w}</button>`)}</div>`;
}
function Team({ onClose }) {
  const s = useStore();
  return html`<${Dialog} title="Team Members" onClose=${onClose}><p class="note">This list comes from the Team Hub. To add, remove or change someone, use Team Members in the Hub.</p>
    ${s.team.length ? s.team.map((p) => html`<div class="who" key=${p.email}><${Face} p=${p} size=${34} /><span><b>${p.name}</b><small>${[ROLES[p.role]?.replace(/s$/, ''), p.dept, p.email].filter(Boolean).join(' · ')}</small></span></div>`) : html`<p>The Team Hub isn't connected yet.</p>`}<//>`;
}
function Menu() {
  const s = useStore(), [open, set] = useState(false), [win, setWin] = useState(''), ref = useAway(open, () => set(false)), pick = (f) => () => { set(false); f(); };
  const item = (icon, text, f) => html`<button type="button" class="g-item" onClick=${pick(f)}><${Icon} name=${icon} size=${16} />${text}</button>`;
  const leave = async () => { if (await ask({ title: 'Sign Out?', text: hasUnsaved() ? 'You have projection changes that are not saved. They will be lost.' : "You'll need your Google account to come back in.", ok: 'Sign Out' })) { forgetDrafts(); signOut(); } };
  return html`<div class="drop" ref=${ref}><button type="button" class="photo" aria-label="Your menu" onClick=${() => set(!open)}><${Face} p=${s.me} /></button>
    ${open && html`<div class="panel g-pop end menu"><div class="who"><${Face} p=${s.me} /><span><b>${s.me.name}</b><small>${s.me.email}</small><em>${roleText(s.me)}</em></span></div><div class="phone"><${Theme} words /></div><hr />
      <div class="phone">${item('users', `Who's Online (${onlineNow(s).length})`, () => setWin('online'))}</div>
      ${allowed(s.perms, 'settings') && item('settings', 'Settings', () => go('settings'))}${s.perms.manage && item('key', 'Access Panel', () => go('access'))}${s.perms.manage && item('history', 'Change History', () => go('history'))}
      ${s.perms.manage && item('users', 'Team Members', () => setWin('team'))}${item('help', 'Help', () => go('help'))}${item('out', 'Sign Out', leave)}</div>`}</div>
    ${win === 'team' && html`<${Team} onClose=${() => setWin('')} />`}${win === 'online' && html`<${Dialog} title="Who's Online" onClose=${() => setWin('')}><${Online} people=${onlineNow(s)} /><//>`}`;
}
function Shell() {
  const s = useStore(), [hash, setHash] = useState(location.hash.slice(1)), [slim, setSlim] = useState(false), tabs = useRef();
  useEffect(() => { const h = () => { setHash(location.hash.slice(1)); scrollTo(0, 0); }, y = () => setSlim((v) => (scrollY > 120 ? true : scrollY < 40 ? false : v)); addEventListener('hashchange', h); addEventListener('scroll', y, { passive: true }); return () => { removeEventListener('hashchange', h); removeEventListener('scroll', y); }; }, []);
  const mine = PAGES.filter(([k]) => allowed(s.perms, k)), want = hash.split('/')[0], page = (mine.some(([k]) => k === want) || (EXTRA[want] && allowed(s.perms, want)) ? want : '') || mine[0]?.[0] || 'settings', View = EXTRA[page] || PAGES.find(([k]) => k === page)[2];
  useEffect(() => { const b = tabs.current?.querySelector('[aria-current]'); if (b) tabs.current.scrollTo({ left: b.offsetLeft - tabs.current.clientWidth / 2 + b.offsetWidth / 2 }); }, [page]);
  return html`<header class=${slim ? 'slim' : ''}><div class="bar"><div class="left"><a href="#projections" class="logo" aria-label="Projection Tool"><img class="full" src="/img/logo-full.png" alt="Total Cash Home Buyers" /><img class="full dark" src="/img/logo-full-white.png" alt="" /><img class="mark" src="/img/logo-mark.png" alt="Total Cash Home Buyers" /></a><${Clock} /></div>
      <div class="right"><${Active} /><${Theme} /><${Menu} /></div></div>
      <nav class="g-tabs g-main fade-x" ref=${tabs} aria-label="Pages">${mine.map(([k, t]) => html`<a key=${k} href=${`#${k}`} aria-current=${k === page ? 'page' : undefined}>${t}</a>`)}<a href="#help" aria-current=${page === 'help' ? 'page' : undefined}>Help</a></nav></header>
    <main>${dataReady() ? html`<${View} key=${page} tab=${page} />` : html`<div class="splash"><img src="/img/logo-mark.png" alt="Loading" /></div>`}</main>`;
}
function App() {
  const s = useStore();
  if (s.phase === 'ready') return html`<${Shell} />`;
  if (s.phase === 'boot') return html`<div class="splash"><img src="/img/logo-mark.png" alt="Loading" /></div>`;
  return html`<div class="gate"><div class="card"><img src="/img/logo-full.png" alt="Total Cash Home Buyers" /><h1 class="title">Projection <span>Tool</span></h1>
    ${s.phase === 'signin' && html`<p>Sign in with your company Google account.</p><button type="button" class="g-btn g-primary" onClick=${signIn}>Sign In With Google</button>`}
    ${s.phase === 'denied' && html`<p>This account doesn't have access. Ask a manager to turn it on for you in the Access Panel.</p><button type="button" class="g-btn" onClick=${signOut}>Use Another Account</button>`}
    ${s.phase === 'error' && html`<p>${s.message}</p><button type="button" class="g-btn" onClick=${() => location.reload()}>Try Again</button>`}
    ${s.phase === 'signin' && s.message && html`<p class="g-error">${s.message}</p>`}</div></div>`;
}
addEventListener('beforeunload', (e) => { if (hasUnsaved()) e.preventDefault(); });
/** Tables turn into cards before they would need to scroll sideways (css/app.css, [data-w]). */
const fit = () => { document.documentElement.dataset.w = innerWidth <= 1000 ? 'phone' : innerWidth <= 1180 ? 'tablet' : 'wide'; };
fit(); addEventListener('resize', fit);
render(html`<${App} />`, Object.assign(document.getElementById('app'), { innerHTML: '' }));
boot();

