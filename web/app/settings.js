import { colorKey } from '../engine/colors.js';
import { KNOWN_EXITS } from '../engine/config.js';
import { uniq } from '../engine/core.js';
import { badName } from '../engine/rename.js';
import { parseDate } from '../engine/rows.js';
import { useState } from '../vendor/ui.js';
import { api, dataset, fetchDocs, useStore } from './data.js';
import { Box, Btn, Chip, ColorPick, DateField, Dialog, Note, NumCell, Pick, SortList, Title, downloadFile, html, moved, toast } from './ui.js';
import { day, num, plural } from './format.js';

/** Type or pick a name and add it. */
function AddName({ options, onAdd, label, kind }) {
  const [text, set] = useState(''), add = (v) => { const t = v.trim(); if (t) onAdd(t); set(''); };
  return html`<div class="row addname"><${Pick} value=${text} placeholder=${label} kind=${kind} options=${options} onChange=${(v, chosen) => (chosen ? add(v) : set(v))} onKeyDown=${(e) => { if (e.key === 'Enter') add(text); }} /><${Btn} icon="plus" disabled=${!text.trim()} onClick=${() => add(text)}>Add<//></div>`;
}

/** One new name, changed everywhere at once. */
function Rename({ name, costs, deals, onClose }) {
  const [text, set] = useState(name), [error, setError] = useState(''), [busy, setBusy] = useState(false), send = (from, to) => api('rename', { from, to });
  const go = async () => {
    const to = text.trim().replace(/\s+/g, ' '), bad = badName(name, to); if (bad) { setError(bad); return; } setBusy(true); setError('');
    try { await send(name, to); onClose(); await new Promise((r) => { setTimeout(r, 60); }); toast(`Renamed to ${to}`, { action: 'Undo', ms: 9000, onAction: () => send(to, name).then(() => toast('Name put back'), (e) => toast(e.message, { ms: 7000 })) }); } catch (e) { setError(e.message); setBusy(false); }
  };
  return html`<${Dialog} title="Rename Everywhere" onClose=${onClose} actions=${html`<${Btn} onClick=${onClose}>Cancel<//><${Btn} kind="indigo" disabled=${busy || !text.trim() || text.trim() === name} onClick=${go}>${busy ? 'Renaming…' : 'Rename Everywhere'}<//>`}>
    <label class="ctl full"><span class="lbl">New Name</span><input value=${text} maxlength="200" onInput=${(e) => { set(e.target.value); setError(''); }} onKeyDown=${(e) => { if (e.key === 'Enter' && !busy) go(); }} /></label>${error && html`<p class="g-error">${error}</p>`}
    <${Box}>This changes <b>${plural(costs, 'cost')}</b>, <b>${plural(deals, 'deal')}</b>, and every saved plan that uses <b>${name}</b>. No amounts change, and it keeps its color.<//><//>`;
}

export function Settings() {
  const s = useStore(), st = s.settings, ds = dataset(), can = s.perms.settings === 'edit', [start, setStart] = useState(null), [naming, setNaming] = useState('');
  const canRename = ['settings', 'costs', 'revenues', 'projections'].every((k) => s.perms[k] === 'edit'), rename = (x) => canRename && small('Rename', () => setNaming(x)), rowsWith = (t) => s.raw[t].filter((r) => r.source === naming).length;
  const save = async (changes) => { try { await api('settings', { changes }); toast('Saved'); } catch (e) { toast(e.message); } };
  const used = (t) => uniq(s.raw[t].map((r) => r.source)).filter(Boolean), costNames = used('costs').filter((x) => !st.non_marketing.includes(x)).sort(), names = uniq([...used('costs'), ...used('revenues')]), active = st.active_sources, inactive = uniq([...st.inactive_sources, ...names]).filter((x) => !active.includes(x) && !st.non_marketing.includes(x)).sort((a, b) => a.localeCompare(b)), exits = uniq([...KNOWN_EXITS, ...s.raw.revenues.map((r) => r.exit)]).filter(Boolean);
  const paint = (kind, name) => (hex) => { const colors = { ...st.colors }; if (hex) colors[colorKey(kind, name)] = hex; else delete colors[colorKey(kind, name)]; save({ colors }); };
  const line = (kind, name, extra) => html`<li key=${name}><${ColorPick} kind=${kind} name=${name} disabled=${!can} onPick=${paint(kind, name)} /><span class="t"><${Chip} kind=${kind} name=${name} /></span>${can && extra}</li>`, small = (text, f, danger) => html`<button type="button" class=${`link ${danger ? 'danger' : ''}`} onClick=${f}>${text}</button>`;
  const activate = (x) => save({ active_sources: [...active.filter((v) => v !== x), x], inactive_sources: st.inactive_sources.filter((v) => v !== x), non_marketing: st.non_marketing.filter((v) => v !== x), payroll: st.payroll.filter((v) => v !== x) }), rest = (x) => save({ active_sources: active.filter((v) => v !== x), inactive_sources: uniq([...st.inactive_sources, x]) });
  const setDay = (v) => { const d = parseDate(v); setStart(null); if (d && d.slice(0, 10) !== st.start_date) save({ start_date: d.slice(0, 10) }); };
  const backup = async () => { const projection_revisions = []; for (const q of Object.keys(s.projections).sort()) for (const v of (await fetchDocs(`projections/${q}/versions`, 'version', 1000)).reverse()) projection_revisions.push({ quarter_id: q, version: v.version, saved_at: new Date(v.at).toISOString(), saved_by: v.by, note: v.note, payload: JSON.parse(v.payload) }); downloadFile(`projection-backup-${ds.today}.json`, JSON.stringify({ kind: 'projection-backup', saved: ds.today, settings: st, projection_revisions, costs: s.raw.costs, revenues: s.raw.revenues })); };
  return html`<${Title} a="App" b="Settings" /><${Note}>Changes save straight away and apply to everyone. Click a color to change it: it updates everywhere the name appears. Rename changes a name in all your data at once.<//>${naming && html`<${Rename} name=${naming} costs=${rowsWith('costs')} deals=${rowsWith('revenues')} onClose=${() => setNaming('')} />`}
    <div class="two"><div class="card"><h3>Active Sources</h3><${Note}>Each gets its own row in a new plan, in this order. Drag to reorder.<//>${active.length ? (can ? html`<${SortList} items=${active.map((x) => [x, html`<${ColorPick} kind="source" name=${x} onPick=${paint('source', x)} /><${Chip} name=${x} /><span class="tail">${rename(x)}${small('Make Inactive', () => rest(x))}</span>`])} onMove=${(i, j) => save({ active_sources: moved(active, i, j) })} />` : html`<ul class="names">${active.map((x) => line('source', x))}</ul>`) : html`<${Note}>None yet.<//>`}
        ${can && html`<${AddName} label="Add an active source" kind="source" options=${inactive} onAdd=${activate} />`}</div>
      <div class="card"><h3>Inactive Sources</h3><${Note}>No longer spent on. Their deals still count, and new plans put them in Follow Up.<//><ul class="names">${inactive.map((x) => line('source', x, html`<span class="tail">${rename(x)}${small('Make Active', () => activate(x))}${!names.includes(x) && small('Remove', () => save({ inactive_sources: st.inactive_sources.filter((v) => v !== x) }), true)}</span>`))}</ul>${!inactive.length && html`<${Note}>None.<//>`}
        ${can && html`<${AddName} label="Add an inactive source" kind="source" options=${active} onAdd=${rest} />`}</div></div>
    <div class="two"><div class="card"><h3>Exit Strategies</h3><${Note}>Every exit strategy you use, with its color.<//><ul class="names">${exits.map((x) => line('exit', x))}</ul></div>
      <div class="card"><h3>Non-Marketing Costs</h3><${Note}>Every other cost counts as marketing. A month is complete only once its payroll lines are in.<//><ul class="names">${st.non_marketing.map((x) => line('source', x, html`<span class="tail">${rename(x)}<label class="check1line"><input type="checkbox" checked=${st.payroll.includes(x)} onChange=${(e) => save({ payroll: e.target.checked ? [...st.payroll, x] : st.payroll.filter((v) => v !== x) })} /> Payroll</label>${small('Remove', () => save({ non_marketing: st.non_marketing.filter((v) => v !== x), payroll: st.payroll.filter((v) => v !== x) }), true)}</span>`))}</ul>
        ${can && html`<${AddName} label="Add a cost line" kind="source" options=${costNames} onAdd=${(x) => save({ non_marketing: uniq([...st.non_marketing, x]), active_sources: active.filter((v) => v !== x), inactive_sources: st.inactive_sources.filter((v) => v !== x) })} />`}</div></div>
    <div class="card"><div class="ctls"><label class="ctl"><span class="lbl">Start Date</span><${DateField} disabled=${!can} value=${start ?? day(st.start_date)} onChange=${(v, picked) => (picked ? setDay(v) : setStart(v))} onBlur=${() => start !== null && setDay(start)} /><small>Nothing before it is used anywhere.</small></label>
      <label class="ctl"><span class="lbl">Growth Limit (× Best Quarter)</span><${NumCell} value=${st.scale_cap} show=${(v) => num(v, 2)} disabled=${!can} onEdit=${(v) => save({ scale_cap: v })} label="Growth limit" /><small>The most Close The Gap grows a source's spend.</small></label>
      ${s.perms.reads.costs && s.perms.reads.projections && html`<div class="ctl backup"><span class="lbl">Backup</span><${Btn} icon="download" onClick=${backup}>Download Backup<//><small>Every cost, deal, setting and plan in one file.</small></div>`}</div></div>`;
}
