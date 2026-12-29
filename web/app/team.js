// Team Members: add someone by hand and choose what they can do, in one step. Also the change history.
import { MANAGE, PAGES, PRESETS, SOON, isEmail, presetOf } from '../engine/access.js';
import { TABLES } from '../engine/rows.js';
import { useEffect, useState } from '../vendor/ui.js';
import { api, fetchDocs, useStore } from './data.js';
import { Box, Btn, Dialog, Empty, Head, Note, Pill, Table, Tabs, Title, ask, html, toast } from './ui.js';
import { cents, day, plural, stamp } from './format.js';

const LEVEL = { none: 'Hidden', view: 'View', edit: 'Edit' };
const listed = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
/** What someone can do, in a sentence. */
function inWords(g) {
  const at = (l) => listed(Object.entries(PAGES).filter(([k]) => g[k] === l).map(([, p]) => p.label)), edit = at('edit'), view = at('view');
  return [edit && `Can edit ${edit}.`, view && `Can view ${view}.`, g.manage && 'Can manage team members.'].filter(Boolean).join(' ') || 'Nothing yet: choose at least one page.';
}
function MemberDialog({ member, domains, onClose, onDone, onRemove }) {
  const [name, setName] = useState(member?.name || ''), [email, setEmail] = useState(member?.email || ''), [grant, setGrant] = useState(member?.grant || PRESETS.view.grant), [error, setError] = useState(''), [busy, setBusy] = useState(false), kind = presetOf(grant), put = (k, v) => { setError(''); setGrant((g) => ({ ...g, [k]: v })); };
  const save = async () => { if (!name.trim()) { setError('Type their name.'); return; } if (!isEmail(email.trim())) { setError('Type their full email address.'); return; } setBusy(true); setError(''); try { onDone(await api('access', { action: 'save', isNew: !member, email: email.trim(), name: name.trim(), grant }), member ? 'Saved. It applies right away.' : `${name.trim()} is added. They can sign in now.`); } catch (e) { setError(e.message); setBusy(false); } };
  return html`<${Dialog} title=${member ? `Edit ${member.name || member.email}` : 'Add Member'} onClose=${onClose} actions=${html`${member && html`<${Btn} kind="danger" icon="trash" onClick=${onRemove}>Remove<//>`}<span class="grow"></span><${Btn} onClick=${onClose}>Cancel<//><${Btn} kind="indigo" disabled=${busy} onClick=${save}>${member ? 'Save' : 'Add Member'}<//>`}>
    <div class="form"><label><span class="lbl">Name *</span><input value=${name} onInput=${(e) => setName(e.target.value)} /></label><label><span class="lbl">Email *</span><input type="email" value=${email} disabled=${Boolean(member)} placeholder=${`name@${domains[0]}`} onInput=${(e) => setEmail(e.target.value)} />${!member && html`<small>The Google address they sign in with. Any Gmail works, or ${domains.filter((d) => d !== 'gmail.com').map((d) => `@${d}`).join(' or ')}.</small>`}</label></div>
    <h3>What They Can See And Change</h3><div class="quick"><span class="lbl">Start From</span>${Object.entries(PRESETS).map(([k, p]) => html`<button type="button" key=${k} class=${`kindtag ${kind === k ? 'on' : ''}`} aria-pressed=${String(kind === k)} onClick=${() => { setError(''); setGrant({ ...p.grant, manage: grant.manage }); }}>${p.label}</button>`)}</div>
    <div class="perpage">${Object.entries(PAGES).map(([k, p]) => html`<div key=${k}><span>${p.label}<small>${SOON.includes(k) ? `${p.help}. Being built: set it now and it opens for them when it's ready` : p.help}</small></span><${Tabs} label=${p.label} value=${grant[k]} onChange=${(v) => put(k, v)} options=${p.levels.map((l) => [l, LEVEL[l]])} /></div>`)}</div>
    <div class="swrow"><button type="button" class="g-switch" role="switch" aria-checked=${String(grant.manage)} aria-label=${MANAGE.label} onClick=${() => put('manage', !grant.manage)}></button><span><b>${MANAGE.label}</b><small>${MANAGE.help}</small></span></div>
    <${Box}><b>${name.trim() || 'This person'}:</b> ${inWords(grant)}<//>${error && html`<p class="g-error">${error}</p>`}<//>`;
}
export function Team() {
  const s = useStore(), [data, setData] = useState(null), [win, setWin] = useState(null), [error, setError] = useState('');
  useEffect(() => { api('access', { action: 'get' }, true).then(setData, (e) => setError(e.message)); }, []);
  if (!data) return html`<${Title} a="Team" b="Members" />${error ? html`<${Box} kind="bad">${error}<//>` : html`<${Empty}>Loading…<//>`}`;
  const done = (d, text) => { setData(d); setWin(null); toast(text); }, level = (v) => (v === 'none' ? '—' : html`<${Pill} kind=${v === 'edit' ? 'good' : ''}>${LEVEL[v]}<//>`), who = (name, email) => html`<b>${name}</b><small class="mail">${email}</small>`;
  const remove = async (m) => { if (!await ask({ title: `Remove ${m.name || m.email}?`, text: 'They lose access right away. What they entered stays.', ok: 'Remove', danger: true })) return; try { done(await api('access', { action: 'remove', email: m.email }), `${m.name || m.email} is removed`); } catch (e) { toast(e.message, { ms: 7000 }); } };
  const members = data.members.filter((m) => !m.owner), pages = Object.entries(PAGES);
  return html`<${Title} a="Team" b="Members" /><${Note}>Only the people here can get in, with their Gmail or company address. Choose what each one can see and change, page by page, then send them the link to this page.<//>
    <div class="actions"><${Btn} kind="primary" icon="plus" onClick=${() => setWin({ k: 'add' })}>Add Member<//></div>
    <${Table} cls="team" cols=${['Member', ...pages.map(([k, p]) => `${p.label}${SOON.includes(k) ? ' (Soon)' : ''}`), 'Manages Team', '']} rows=${[...data.owners.map((e) => ({ key: e, cells: [who(e === s.me.email ? s.me.name : 'Owner', e), ...pages.map(([, p]) => level(p.levels.at(-1))), 'Yes', html`<small>Owner: always has full access</small>`] })), ...members.map((m) => ({ key: m.email, cells: [who(m.name || '—', m.email), ...pages.map(([k]) => level(m.grant[k])), m.grant.manage ? 'Yes' : '—', html`<span class="fix"><${Btn} icon="edit" onClick=${() => setWin({ k: 'edit', m })}>Edit<//><${Btn} kind="danger" icon="trash" title=${`Remove ${m.name || m.email}`} onClick=${() => remove(m)} /></span>`] }))]} />
    ${!members.length && html`<${Note}>No members yet. Only the owner can sign in.<//>`}${win && html`<${MemberDialog} key=${win.m?.email || 'new'} member=${win.m} domains=${data.domains} onClose=${() => setWin(null)} onDone=${done} onRemove=${() => { setWin(null); remove(win.m); }} />`}`;
}

const WORD = { add: 'Added', edit: 'Changed', delete: 'Deleted', restore: 'Put Back', upload: 'Uploaded', undo_upload: 'Upload Undone', clear: 'Cleared', save: 'Saved' }, AREA = { projections: 'Projections', settings: 'Settings', access: 'Team Members', goals: 'Team Goals' };
function Changes({ e }) {
  const T = TABLES[e.tab], items = JSON.parse(e.items || '[]'), show = (v) => (v == null || v === '' ? '—' : typeof v === 'object' ? (Array.isArray(v) ? v.join(', ') : 'changed') : String(v));
  if (e.what) return e.what; if (e.tab === 'access') return 'Access changed'; if (!T) return html`${items.map((i) => html`<div key=${i.id}>${i.id.replace(/_/g, ' ')}: ${show(i.before)} → <b>${show(i.after)}</b></div>`)}`;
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
