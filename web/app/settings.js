import { colorKey } from '../engine/colors.js';
import { uniq } from '../engine/core.js';
import { flipName, flipParts, sortFlips } from '../engine/flips.js';
import { DROPDOWNS, dropdown, isFixedCost } from '../engine/lists.js';
import { nameKey } from '../engine/keys.js';
import { FIELDS, NEEDS, badName } from '../engine/rename.js';
import { parseDate } from '../engine/rows.js';
import { useState } from '../vendor/ui.js';
import { api, dataset, fetchDocs, saveSettings, store, useStore } from './data.js';
import { Box, Btn, Chip, ColorPick, DateField, Dialog, Note, NumCell, Pick, SortList, Tabs, Title, ask, downloadFile, html, moved, toast } from './ui.js';
import { KpiData } from './kpis.js';
import { day, num, plural } from './format.js';

const put = (changes) => saveSettings(changes).then(() => toast('Saved'), (e) => toast(e.message, { ms: 7000 }));
/** Type or pick a name and add it. */
function AddName({ options, onAdd, label, kind }) {
  const [text, set] = useState(''), add = (v) => { const t = v.trim(); if (t) onAdd(t); set(''); };
  return html`<div class="row addname"><${Pick} value=${text} placeholder=${label} kind=${kind} options=${options} onChange=${(v, chosen) => (chosen ? add(v) : set(v))} onKeyDown=${(e) => { if (e.key === 'Enter') add(text); }} /><${Btn} icon="plus" disabled=${!text.trim()} onClick=${() => add(text)}>Add<//></div>`;
}

/** One new name, changed everywhere at once. */
function Rename({ name, kind, costs, deals, onClose }) {
  const [text, set] = useState(name), [error, setError] = useState(''), [busy, setBusy] = useState(false), send = (from, to) => api('rename', { kind, from, to });
  const go = async () => {
    const to = text.trim().replace(/\s+/g, ' '), bad = badName(name, to, kind); if (bad) { setError(bad); return; } setBusy(true); setError('');
    try { await send(name, to); onClose(); await new Promise((r) => { setTimeout(r, 60); }); toast(`Renamed to ${to}`, { action: 'Undo', ms: 9000, onAction: () => send(to, name).then(() => toast('Name put back'), (e) => toast(e.message, { ms: 7000 })) }); } catch (e) { setError(e.message); setBusy(false); }
  };
  return html`<${Dialog} title="Rename Everywhere" onClose=${onClose} actions=${html`<${Btn} onClick=${onClose}>Cancel<//><${Btn} kind="indigo" disabled=${busy || !text.trim() || text.trim() === name} onClick=${go}>${busy ? 'Renaming…' : 'Rename Everywhere'}<//>`}>
    <label class="ctl full"><span class="lbl">New Name</span><input value=${text} maxlength="200" onInput=${(e) => { set(e.target.value); setError(''); }} onKeyDown=${(e) => { if (e.key === 'Enter' && !busy) go(); }} /></label>${error && html`<p class="g-error">${error}</p>`}
    <${Box}>${kind === 'person' ? html`This changes <b>${name}</b> on <b>${plural(deals, 'deal')}</b>, in every role: ACQ, FUS, DISPO, DISPO LM and AGENT. No amounts change.` : html`This changes ${kind === 'source' && html`<b>${plural(costs, 'cost')}</b>, `}<b>${plural(deals, 'deal')}</b>, and every saved plan that uses <b>${name}</b>. No amounts change, and it keeps its color.`}<//><//>`;
}

/** Add to or remove from what a Revenues dropdown offers. Deals keep the names they have. */
function useLists() {
  const s = useStore(), get = (k) => dropdown(s.settings, s.raw.revenues, k), keep = (k, list) => put({ dropdowns: { ...store.settings.dropdowns, [k]: list } }), used = (k, n) => s.raw.revenues.filter((r) => r[k] === n).length;
  const add = (k) => async (n) => { const near = get(k).find((x) => nameKey(x) === nameKey(n)); if (get(k).includes(n)) { toast(`${n} is already on the list`); return; } if (near && !await ask({ title: `Add “${n}”?`, text: `It looks like “${near}”, which is already on the list. They would count as two different names.`, ok: 'Add Anyway' })) return; keep(k, [...get(k), n]); };
  const drop = (k, n) => async () => { const c = used(k, n); if (await ask({ title: `Remove “${n}”?`, text: c ? `${plural(c, 'deal')} ${c === 1 ? 'uses' : 'use'} it. ${c === 1 ? 'That deal keeps' : 'Those deals keep'} it and still ${c === 1 ? 'counts' : 'count'}. It just won't be offered for new deals.` : "No deal uses it. It just won't be offered any more.", ok: 'Remove', danger: true })) keep(k, get(k).filter((x) => x !== n)); };
  const off = (k) => uniq(s.raw.revenues.map((r) => r[k])).filter((n) => n && !get(k).includes(n)); return { get, used, add, drop, off, move: (k) => (i, j) => keep(k, moved(get(k), i, j)) };
}
/** A list you can drag into order, or a plain one for people who can only look. */
const sortable = (can, items, onMove) => (can ? html`<${SortList} items=${items} onMove=${onMove} />` : html`<ul class="sortlist">${items.map(([k, t]) => html`<li key=${k}><span class="t">${t}</span></li>`)}</ul>`);
function Dropdowns({ can, rename }) {
  const L = useLists(), [k, set] = useState('acq'), list = L.get(k), off = L.off(k);
  return html`<div class="card dropcard"><h3>Revenues Dropdowns</h3><${Note}>The names each dropdown offers when you enter a deal. Removing one never changes a deal.<//><${Tabs} label="Dropdown" value=${k} onChange=${set} options=${Object.entries(DROPDOWNS).filter(([x]) => x !== 'exit')} />
    ${sortable(can, list.map((n) => [n, html`<b>${n}</b><span class="tail"><small>${plural(L.used(k, n), 'deal')}</small>${rename(n, 'person')}${can && html`<button type="button" class="link danger" onClick=${L.drop(k, n)}>Remove</button>`}</span>`]), L.move(k))}${!list.length && html`<${Note}>No names yet.<//>`}
    ${off.length > 0 && html`<${Note}>On past deals but not offered: ${off.join(', ')}.<//>`}${can && html`<${AddName} key=${k} label=${`Add to ${DROPDOWNS[k]}`} options=${off} onAdd=${L.add(k)} />`}</div>`;
}

export function Settings() {
  const s = useStore(), st = s.settings, ds = dataset(), can = s.perms.settings === 'edit', [start, setStart] = useState(null), [naming, setNaming] = useState(null);
  const rename = (name, kind = 'source') => NEEDS[kind].every((k) => s.perms[k] === 'edit') && small('Rename', () => setNaming({ name, kind })), rowsWith = (t) => s.raw[t].filter((r) => FIELDS[naming.kind][t]?.some((k) => r[k] === naming.name)).length;
  const save = (changes) => put(changes);
  const used = (t) => uniq(s.raw[t].map((r) => r.source)).filter(Boolean), costNames = used('costs').filter((x) => !st.non_marketing.includes(x)).sort(), names = uniq([...used('costs'), ...used('revenues')]), active = st.active_sources, inactive = uniq([...st.inactive_sources, ...[...names].sort((a, b) => a.localeCompare(b))]).filter((x) => !active.includes(x) && !st.non_marketing.includes(x)), L = useLists(), exits = L.get('exit'), flip = flipName(st), parts = flipParts(st), offExits = L.off('exit').filter((x) => !parts.includes(x)), counted = sortFlips(s.raw.revenues, st), partCount = (p) => s.raw.revenues.filter((r) => (counted.get(r) || r.exit) === p).length;
  const costType = (x) => { const f = isFixedCost(st, x); return html`<button type="button" class=${`kindtag ${f ? 'on' : ''}`} disabled=${!can} aria-pressed=${String(f)} title=${f ? 'Its spend stays the same however many deals it brings. Click to make it variable.' : 'More deals usually need more spend. Click to make it fixed.'} onClick=${() => save({ cost_type: { ...st.cost_type, [x]: f ? 'variable' : 'fixed' } })}>${f ? 'Fixed Cost' : 'Variable Cost'}</button>`; };
  const paint = (kind, name) => (hex) => { const colors = { ...st.colors }; if (hex) colors[colorKey(kind, name)] = hex; else delete colors[colorKey(kind, name)]; save({ colors }); };
  const small = (text, f, danger) => html`<button type="button" class=${`link ${danger ? 'danger' : ''}`} onClick=${f}>${text}</button>`;
  const activate = (x) => save({ active_sources: [...active.filter((v) => v !== x), x], inactive_sources: st.inactive_sources.filter((v) => v !== x), non_marketing: st.non_marketing.filter((v) => v !== x), payroll: st.payroll.filter((v) => v !== x) }), rest = (x) => save({ active_sources: active.filter((v) => v !== x), inactive_sources: uniq([...st.inactive_sources, x]) });
  const setDay = (v) => { const d = parseDate(v); setStart(null); if (d && d.slice(0, 10) !== st.start_date) save({ start_date: d.slice(0, 10) }); };
  const backup = async () => { const projection_revisions = []; for (const q of Object.keys(s.projections).sort()) for (const v of (await fetchDocs(`projections/${q}/versions`, 'version', 1000)).reverse()) projection_revisions.push({ quarter_id: q, version: v.version, saved_at: new Date(v.at).toISOString(), saved_by: v.by, note: v.note, payload: JSON.parse(v.payload) }); downloadFile(`projection-backup-${ds.today}.json`, JSON.stringify({ kind: 'projection-backup', saved: ds.today, settings: st, projection_revisions, costs: s.raw.costs, revenues: s.raw.revenues })); };
  const sourceRow = (x, on) => html`<${ColorPick} kind="source" name=${x} disabled=${!can} onPick=${paint('source', x)} /><${Chip} name=${x} /><span class="tail">${on && costType(x)}${rename(x)}${can && !on && !names.includes(x) && small('Remove', () => save({ inactive_sources: st.inactive_sources.filter((v) => v !== x) }), true)}<button type="button" class="g-switch" role="switch" aria-checked=${String(on)} aria-label=${`${x} is active`} title=${on ? 'Active. Click to make it inactive.' : 'Inactive. Click to make it active.'} disabled=${!can} onClick=${() => (on ? rest(x) : activate(x))}></button></span>`;
  return html`<${Title} a="App" b="Settings" /><${Note}>Changes save straight away and apply to everyone. Click a color to change it: it updates everywhere the name appears. Rename changes a name in all your data at once. Drag any list into the order you want: dropdowns and new plans follow it.<//>${naming && html`<${Rename} ...${naming} costs=${rowsWith('costs')} deals=${rowsWith('revenues')} onClose=${() => setNaming(null)} />`}
    <div class="setgrid"><div class="card sources"><h3>Sources</h3><${Note}>${plural(active.length, 'active source')}, ${num(inactive.length)} inactive. An active one gets its own row in a new plan, in this order: drag to reorder. An inactive one still counts, and new plans put its deals in Follow Up. Click the cost tag to switch it: a fixed cost, like SEO, doesn't change with the number of deals.<//>
        ${sortable(can, active.map((x) => [x, sourceRow(x, true)]), (i, j) => save({ active_sources: moved(active, i, j) }))}
        ${inactive.length > 0 && html`<p class="listhead">Inactive</p><div class="idle">${sortable(can, inactive.map((x) => [x, sourceRow(x, false)]), (i, j) => save({ inactive_sources: moved(inactive, i, j) }))}</div>`}
        ${can && html`<${AddName} label="Add a source" kind="source" options=${inactive} onAdd=${activate} />`}</div>
      <div class="card"><h3>Exit Strategies</h3><${Note}>What the Exit Strategy dropdown offers, in this order. ${flip} splits into a purchase and a sale by itself.<//>${sortable(can, exits.map((x) => [x, html`<${ColorPick} kind="exit" name=${x} disabled=${!can} onPick=${paint('exit', x)} /><${Chip} kind="exit" name=${x} /><span class="tail"><small>${plural(x === flip ? s.raw.revenues.filter((r) => [flip, ...parts].includes(r.exit)).length : L.used('exit', x), 'deal')}</small>${rename(x, 'exit')}${can && small('Remove', L.drop('exit', x), true)}</span>${x === flip && html`<span class="parts">${parts.map((p) => html`<span key=${p}><${ColorPick} kind="exit" name=${p} disabled=${!can} onPick=${paint('exit', p)} /><${Chip} kind="exit" name=${p} /><small>${plural(partCount(p), 'deal')}</small></span>`)}</span>`}`]), L.move('exit'))}${offExits.length > 0 && html`<${Note}>On past deals but not offered: ${offExits.join(', ')}.<//>`}${can && html`<${AddName} label="Add an exit strategy" kind="exit" options=${offExits} onAdd=${L.add('exit')} />`}</div>
      <div class="card"><h3>Non-Marketing Costs</h3><${Note}>Every other cost counts as marketing. A month is complete only once its payroll categories are in.<//>${sortable(can, st.non_marketing.map((x) => [x, html`<${ColorPick} kind="source" name=${x} disabled=${!can} onPick=${paint('source', x)} /><${Chip} name=${x} /><span class="tail">${rename(x)}<label class="check1line"><input type="checkbox" checked=${st.payroll.includes(x)} onChange=${(e) => save({ payroll: e.target.checked ? [...st.payroll, x] : st.payroll.filter((v) => v !== x) })} /> Payroll</label>${small('Remove', () => save({ non_marketing: st.non_marketing.filter((v) => v !== x), payroll: st.payroll.filter((v) => v !== x) }), true)}</span>`]), (i, j) => save({ non_marketing: moved(st.non_marketing, i, j) }))}
        ${can && html`<${AddName} label="Add a cost category" kind="source" options=${costNames} onAdd=${(x) => save({ non_marketing: uniq([...st.non_marketing, x]), active_sources: active.filter((v) => v !== x), inactive_sources: st.inactive_sources.filter((v) => v !== x) })} />`}</div></div>
    <${Dropdowns} ...${{ can, rename }} />
    ${s.perms.reads.kpis && html`<${KpiData} />`}
    <div class="card general"><div class="ctls"><label class="ctl"><span class="lbl">Start Date</span><${DateField} disabled=${!can} value=${start ?? day(st.start_date)} onChange=${(v, picked) => (picked ? setDay(v) : setStart(v))} onBlur=${() => start !== null && setDay(start)} /><small>Nothing before it is used anywhere.</small></label>
      <label class="ctl"><span class="lbl">Growth Limit (× Best Quarter)</span><${NumCell} value=${st.scale_cap} show=${(v) => num(v, 2)} disabled=${!can} onEdit=${(v) => save({ scale_cap: v })} label="Growth limit" /><small>The most Close The Gap grows a source's spend.</small></label>
      ${s.perms.reads.costs && s.perms.reads.projections && html`<div class="ctl backup"><span class="lbl">Backup</span><${Btn} icon="download" onClick=${backup}>Download Backup<//><small>Every cost, deal, setting and plan in one file.</small></div>`}</div></div>`;
}
