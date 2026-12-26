// The access panel (who can see and change what) and the change history.
import { PAGES, ROLES, SWITCHES } from '../engine/access.js';
import { TABLES } from '../engine/rows.js';
import { useEffect, useState } from '../vendor/ui.js';
import { api, fetchDocs, useStore } from './data.js';
import { Box, Btn, Empty, Head, Note, Pick, Pill, Title, ask, html, toast } from './ui.js';
import { cents, day, plural, stamp } from './format.js';

const LEVEL = { none: 'No Access', view: 'View', edit: 'Edit' };
export function Access() {
  const s = useStore(), [cfg, setCfg] = useState(null), [team, setTeam] = useState([]), [dirty, setDirty] = useState(false), [who, setWho] = useState(''), [error, setError] = useState('');
  useEffect(() => { api('access', { action: 'get' }, true).then((r) => { setCfg(r.config); setTeam(r.people); }, (e) => setError(e.message)); }, []);
  if (!cfg) return html`<${Title} a="Access" b="Panel" />${error ? html`<${Box} kind="bad">${error}<//>` : html`<${Empty}>Loading…<//>`}`;
  const put = (kind, k, field, v) => { setCfg((c) => { const g = { ...c[kind][k] }; if (v === undefined) delete g[field]; else g[field] = v; return { ...c, [kind]: { ...c[kind], [k]: g } }; }); setDirty(true); };
  const save = async () => { try { const r = await api('access', { action: 'save', config: cfg }); setCfg(r.config); setDirty(false); toast('Access saved. It applies right away.'); } catch (e) { toast(e.message, { ms: 7000 }); } };
  const name = (e) => team.find((p) => p.email === e)?.name || e, role = (e) => team.find((p) => p.email === e)?.role, people = Object.keys(cfg.people).sort((a, b) => (name(a) < name(b) ? -1 : 1)), columns = [...Object.keys(ROLES).map((r) => ['roles', r, ROLES[r]]), ...people.map((e) => ['people', e, name(e)])];
  const cell = (kind, k, f) => {
    const g = cfg[kind][k], own = kind === 'people', base = own ? cfg.roles[role(k)]?.[f] : undefined, v = g[f];
    if (SWITCHES[f]) return html`<select aria-label=${`${k} ${f}`} class=${`lv ${v ? 'edit' : ''}`} value=${v === undefined ? '' : String(v)} onChange=${(e) => put(kind, k, f, e.target.value === '' ? undefined : e.target.value === 'true')}>${own && html`<option value="" selected=${v === undefined}>${`Same As Role${base === undefined ? '' : ` (${base ? 'On' : 'Off'})`}`}</option>`}<option value="true" selected=${v === true}>On</option><option value="false" selected=${v === false || (!own && !v)}>Off</option></select>`;
    return html`<select aria-label=${`${k} ${f}`} class=${`lv ${v || ''}`} value=${v ?? (own ? '' : 'none')} onChange=${(e) => put(kind, k, f, e.target.value || undefined)}>${own && html`<option value="" selected=${v === undefined}>${`Same As Role${base ? ` (${LEVEL[base]})` : ''}`}</option>`}${PAGES[f].levels.map((l) => html`<option key=${l} value=${l} selected=${l === (v ?? (own ? null : 'none'))}>${LEVEL[l]}</option>`)}</select>`;
  };
  const row = (f, x) => html`<tr key=${f}><td class="l"><b>${x.label}</b>${x.help && html`<small>${x.help}</small>`}${x.money && html`<small>Needs See Costs And Profit</small>`}</td>${columns.map(([kind, k]) => html`<td key=${k}>${cell(kind, k, f)}</td>`)}</tr>`;
  const add = async (v) => { const e = (team.find((p) => p.name === v)?.email || v).trim().toLowerCase(); if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(e)) { toast('Pick a name from the team, or type a full email address.'); return; } if (!cfg.people[e]) { setCfg((c) => ({ ...c, people: { ...c.people, [e]: {} } })); setDirty(true); } setWho(''); };
  return html`<${Title} a="Access" b="Panel" /><${Note}>Choose what each role can do, then add a person to give them something different. Roles come from the Team Hub${s.team.length ? '' : " (not connected yet, so only the owner and the people you add here get in)"}. The owner always has full access.<//>
    <div class="actions"><${Pick} value=${who} placeholder="Add a person: name or email" options=${team.map((p) => p.name)} onChange=${(v, chosen) => (chosen ? add(v) : setWho(v))} onKeyDown=${(e) => { if (e.key === 'Enter') add(who); }} /><${Btn} icon="plus" disabled=${!who.trim()} onClick=${() => add(who)}>Add Person<//></div>
    <div class="tw"><table class="sheet access"><thead><tr><th class="l">Page</th>${columns.map(([kind, k, t]) => html`<th key=${k} title=${kind === 'people' ? k : undefined}>${t}${kind === 'people' && html`<button type="button" class="mini" title="Remove their own settings" aria-label=${`Remove ${t}`} onClick=${() => { setCfg((c) => { const x = { ...c.people }; delete x[k]; return { ...c, people: x }; }); setDirty(true); }}>✕</button><button type="button" class="link same" onClick=${() => { setCfg((c) => ({ ...c, people: { ...c.people, [k]: { ...c.roles.manager } } })); setDirty(true); }}>Same As Managers</button>`}</th>`)}</tr></thead>
      <tbody>${Object.entries(PAGES).map(([f, x]) => row(f, x))}${Object.entries(SWITCHES).map(([f, x]) => row(f, x))}</tbody></table></div>
    ${dirty && html`<div class="applybar"><span><b>Access Changed</b> · not saved yet</span><${Btn} kind="primary" icon="check" onClick=${save}>Save Access<//></div>`}`;
}

const WORD = { add: 'Added', edit: 'Changed', delete: 'Deleted', restore: 'Put Back', upload: 'Uploaded', undo_upload: 'Upload Undone', clear: 'Cleared', save: 'Saved' }, AREA = { projections: 'Projections', settings: 'Settings', access: 'Access' };
function Changes({ e }) {
  const T = TABLES[e.tab], items = JSON.parse(e.items || '[]'), show = (v) => (v == null || v === '' ? '—' : typeof v === 'object' ? (Array.isArray(v) ? v.join(', ') : 'changed') : String(v));
  if (e.what) return e.what; if (e.tab === 'access') return 'Who can see and change what'; if (!T) return html`${items.map((i) => html`<div key=${i.id}>${i.id.replace(/_/g, ' ')}: ${show(i.before)} → <b>${show(i.after)}</b></div>`)}`;
  const f1 = (f, v) => (v == null || v === '' ? '—' : f.type === 'date' ? day(v) : f.type === 'money' ? cents(v) : v), name = (r) => T.fields.filter((f) => r[f.key] != null && r[f.key] !== '').slice(0, 5).map((f) => f1(f, r[f.key])).join(' · ');
  return html`${items.slice(0, 6).map((i) => html`<div key=${i.id}>${i.before && i.after ? html`${name(i.before)}<br />${T.fields.filter((f) => (i.before[f.key] ?? '') !== (i.after[f.key] ?? '')).map((f) => html`<span key=${f.key}>${f.label}: ${f1(f, i.before[f.key])} → <b>${f1(f, i.after[f.key])}</b> </span>`)}` : name(i.before || i.after)}</div>`)}${e.count > Math.min(6, items.length) ? html`<small>${plural(e.count, 'row')} in all</small>` : ''}`;
}
export function History() {
  const s = useStore(), [list, set] = useState(null), [n, setN] = useState(100), load = () => fetchDocs('audit', 'at', n).then(set, () => set([])); useEffect(() => { load(); }, [n, s.lastSaved]);
  // one upload is saved in several parts: show it as one line
  const rows = []; for (const e of list || []) { const same = e.batch && rows.find((r) => r.batch === e.batch && r.action === e.action && r.tab === e.tab); if (same) same.count += e.count; else rows.push({ ...e }); }
  const undone = new Set(rows.filter((r) => r.action === 'undo_upload').map((r) => r.tab + r.batch));
  const undo = async (e) => { if (!await ask({ title: 'Undo This Upload?', text: `The ${plural(e.count, 'row')} it added to ${TABLES[e.tab].label} will be taken out, except any that were changed since.`, ok: 'Undo Upload', danger: true })) return; try { const r = await api('rows', { tab: e.tab, action: 'undo_upload', batch: e.batch }); toast(`${plural(r.deleted, 'row')} taken out${r.kept ? `, ${r.kept} kept` : ''}`); } catch (x) { toast(x.message); } };
  return html`<${Title} a="Change" b="History" /><${Head} title="Every Change" note="Who changed what, and when. Newest first." />${!list ? html`<${Empty}>Loading…<//>` : !rows.length ? html`<${Empty}>No changes yet.<//>` : html`<div class="tw"><table class="sheet history"><thead><tr><th class="l">When</th><th class="l">Who</th><th class="l">Where</th><th class="l">What</th></tr></thead><tbody>${rows.map((e) => html`<tr key=${e.id}><td class="l">${stamp(e.at)}</td><td class="l">${e.name || e.by}</td><td class="l">${TABLES[e.tab]?.label || AREA[e.tab] || e.tab}</td><td class="l what"><${Pill} kind=${['delete', 'clear', 'undo_upload'].includes(e.action) ? 'bad' : e.action === 'edit' ? 'warn' : 'good'}>${WORD[e.action] || e.action}<//> ${['upload', 'undo_upload', 'clear'].includes(e.action) ? plural(e.count, 'row') : html`<${Changes} e=${e} />`} ${e.action === 'upload' && !undone.has(e.tab + e.batch) && s.perms[e.tab] === 'edit' && html`<button type="button" class="link" onClick=${() => undo(e)}>Undo Upload</button>`}</td></tr>`)}</tbody></table></div>${list.length >= n && html`<div class="row mid"><${Btn} onClick=${() => setN(n + 200)}>Show More<//></div>`}`}`;
}
