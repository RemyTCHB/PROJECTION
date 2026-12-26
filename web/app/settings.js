import { DEFAULT_SETTINGS, KNOWN_EXITS } from '../engine/config.js';
import { sum, uniq } from '../engine/core.js';
import { ARCHIVED } from '../engine/access.js';
import { TABLES, cleanRow, parseDate, shardOf } from '../engine/rows.js';
import { useRef, useState } from '../vendor/ui.js';
import { api, batchId, dataset, fetchDocs, saveMany, useStore } from './data.js';
import { Box, Btn, Head, Icon, Note, NumCell, Pick, Pull, SortList, Title, ask, downloadFile, html, moved, toast } from './ui.js';
import { day, money, num, plural } from './format.js';

/** A list of names you add to and take from, saved straight away. */
function Names({ label, help, value, options, onChange, can, sort }) {
  const [text, set] = useState(''), add = (v) => { const t = v.trim(); if (t && !value.includes(t)) onChange([...value, t]); set(''); };
  return html`<div class="card"><h3>${label}</h3><${Note}>${help}<//>${sort && can ? html`<${SortList} items=${value.map((v) => [v, html`${v} <button type="button" class="mini" title="Remove" aria-label=${`Remove ${v}`} onClick=${() => onChange(value.filter((x) => x !== v))}><${Icon} name="x" size=${14} /></button>`])} onMove=${(i, j) => onChange(moved(value, i, j))} />` : html`<div class="tags">${value.map((v) => html`<span key=${v}>${v}${can && html`<button type="button" class="mini" title="Remove" aria-label=${`Remove ${v}`} onClick=${() => onChange(value.filter((x) => x !== v))}><${Icon} name="x" size=${14} /></button>`}</span>`)}</div>`}
    ${can && html`<div class="row"><${Pick} value=${text} placeholder="Add a name" options=${options.filter((o) => !value.includes(o))} onChange=${(v, chosen) => (chosen ? add(v) : set(v))} onKeyDown=${(e) => { if (e.key === 'Enter') add(text); }} /><${Btn} icon="plus" disabled=${!text.trim()} onClick=${() => add(text)}>Add<//></div>`}</div>`;
}

/** The one-time load of the 2026 rows, and clearing a table to load it again. */
function LoadData() {
  const s = useStore(), [file, setFile] = useState(null), [at, setAt] = useState(''), [done, setDone] = useState(null), input = useRef(), tabs = Object.keys(TABLES).filter((t) => !ARCHIVED.includes(t)), here = tabs.filter((t) => s.raw[t].length);
  const read = async (f) => {
    try {
      const x = JSON.parse(await f.text()); if (x.kind !== 'projection-load') throw new Error('This is not a load file.'); const out = {}, bad = [];
      for (const t of tabs) out[t] = (x[t] || []).map((r, i) => { const { row, errors } = cleanRow(t, r); if (Object.keys(errors).length) bad.push(`${TABLES[t].label} row ${i + 1}: ${Object.values(errors)[0]}`); return row; });
      setDone(null); setFile({ out, bad });
    } catch (e) { toast(e.message || "Couldn't read that file."); }
  };
  const load = async () => { try { const batch = batchId(); for (const t of tabs) await saveMany(t, [...file.out[t]].sort((a, b) => (shardOf(t, a) < shardOf(t, b) ? -1 : 1)), batch, (n) => setAt(`${TABLES[t].label}: ${num(n)} of ${num(file.out[t].length)}`)); setDone(file.out); setFile(null); } catch (e) { toast(e.message, { ms: 9000 }); } setAt(''); };
  const clear = async (t) => { if (!await ask({ title: `Clear ${TABLES[t].label}?`, text: `All ${num(s.raw[t].length)} rows are taken out for everyone. A copy is kept on the server, but only a developer can bring it back. Download a backup first.`, ok: `Clear ${TABLES[t].label}`, danger: true })) return; try { const r = await api('rows', { tab: t, action: 'clear' }); toast(`${plural(r.deleted, 'row')} cleared`); } catch (e) { toast(e.message); } };
  const line = (t, rows) => `${TABLES[t].label}: ${num(rows.length)}${TABLES[t].amount ? ` · ${money(sum(rows, (r) => r[TABLES[t].amount] || 0), 2)}` : ''}`;
  return html`<div class="card"><h3>Load Starting Data</h3><${Note}>Loads costs and revenues from a prepared load file, once. After that, everything is added and changed in the app.<//>
    ${here.length > 0 && !done && html`<${Box}>Already here: ${here.map((t) => line(t, s.raw[t])).join(' · ')}. To load again, clear the table first.<//>`}
    <div class="row"><input type="file" accept=".json" hidden ref=${input} onChange=${(e) => { if (e.target.files[0]) read(e.target.files[0]); e.target.value = ''; }} /><${Btn} icon="upload" disabled=${here.length > 0 || at} onClick=${() => input.current.click()}>Choose Load File<//>${here.map((t) => s.perms[t] === 'edit' && html`<${Btn} key=${t} kind="danger" icon="trash" disabled=${at} onClick=${() => clear(t)}>Clear ${TABLES[t].label}<//>`)}</div>
    ${file && html`<${Box} kind=${file.bad.length ? 'bad' : 'info'}>${file.bad.length ? html`<b>${plural(file.bad.length, 'row')} can't be loaded:</b> ${file.bad.slice(0, 8).join(' · ')}` : html`<b>In the file:</b> ${tabs.map((t) => line(t, file.out[t])).join(' · ')}`}<//>${!file.bad.length && html`<${Btn} kind="primary" disabled=${at} onClick=${load}>${at || 'Load Everything'}<//>`}`}
    ${done && html`<${Box} kind="good"><b>Loaded.</b><br />In the file: ${tabs.map((t) => line(t, done[t])).join(' · ')}<br />In the app: ${tabs.map((t) => line(t, s.raw[t])).join(' · ')}<//>`}</div>`;
}

export function Settings() {
  const s = useStore(), st = s.settings, ds = dataset(), can = s.perms.settings === 'edit', canMoney = s.perms.money, file = useRef(), [start, setStart] = useState(null);
  const save = async (changes) => { try { await api('settings', { changes }); toast('Saved'); } catch (e) { toast(e.message); } }, set = (k) => (v) => save({ [k]: v });
  const costs = uniq(s.raw.costs.map((r) => r.source)).sort(), sources = uniq(['costs', 'revenues'].flatMap((t) => s.raw[t].map((r) => r.source))).filter((x) => x && !st.non_marketing.includes(x)).sort();
  const numField = (k, label, help) => html`<label class="ctl"><span class="lbl">${label}</span><${NumCell} value=${st[k]} show=${(v) => num(v, 2)} disabled=${!can} onEdit=${set(k)} label=${label} />${help && html`<small>${help}</small>`}</label>`;
  const backup = async () => { const projection_revisions = []; for (const q of Object.keys(s.projections).sort()) for (const v of (await fetchDocs(`projections/${q}/versions`, 'version', 1000)).reverse()) projection_revisions.push({ quarter_id: q, version: v.version, saved_at: new Date(v.at).toISOString(), saved_by: v.by, note: v.note, payload: JSON.parse(v.payload) }); downloadFile(`projection-backup-${ds.today}.json`, JSON.stringify({ kind: 'projection-load', saved: ds.today, settings: st, projection_revisions, costs: s.raw.costs, revenues: s.raw.revenues })); };
  const restore = async (f) => { try { const r = await api('projection', { action: 'import', data: { projection_revisions: JSON.parse(await f.text()).projection_revisions } }); toast(`Imported ${r.saved.map((x) => `${x.quarter} (#${x.version})`).join(', ')}`, { ms: 7000 }); } catch (e) { toast(e.status ? e.message : "Couldn't read that file. Nothing was saved.", { ms: 7000 }); } };
  return html`<${Title} a="App" b="Settings" /><${Note}>Changes save straight away and apply to everyone.<//>
    <div class="card"><div class="ctls"><label class="ctl"><span class="lbl">Start Date</span><input disabled=${!can} value=${start ?? day(st.start_date)} onInput=${(e) => setStart(e.target.value)} onBlur=${() => { const d = parseDate(start); if (start !== null && d && d !== st.start_date) save({ start_date: d.slice(0, 10) }); setStart(null); }} /><small>Nothing before it is used anywhere.</small></label>
      <${Pull} label="Default Projection Base" value=${st.lookback_default} onChange=${(v) => can && save({ lookback_default: v })} options=${[['last_quarter', 'Last Quarter'], ['last_2_quarters', 'Last 2 Quarters'], ['all', 'All Since Start']]} />${numField('cohort_immature_months', 'Recent Cohorts (Months)', 'Flagged as still maturing.')}${numField('scale_cap', 'Plan Cap (× Best Quarter)', 'The most a profit plan grows a source.')}</div></div>
    <div class="two"><${Names} label="Active Sources" sort can=${can} value=${st.active_sources} options=${sources} onChange=${set('active_sources')} help="Projected on their own, in this order; every other source is part of Follow Up. Drag to reorder." />
      <div><${Names} label="Non-Marketing Cost Lines" can=${can} value=${st.non_marketing} options=${costs} onChange=${set('non_marketing')} help="Every other cost name is a marketing source." /><${Names} label="Of Which Payroll" can=${can} value=${st.payroll} options=${st.non_marketing} onChange=${set('payroll')} help="A month's costs count only once every payroll line is posted." /><${Names} label="Left Out Of Cost %" can=${can} value=${st.pct_base_excluded_exits} options=${KNOWN_EXITS} onChange=${set('pct_base_excluded_exits')} help="Cost % divides by revenue minus these exits." /></div></div>
    ${can && JSON.stringify(st.active_sources) !== JSON.stringify(DEFAULT_SETTINGS.active_sources) && html`<div class="row"><${Btn} icon="reset" onClick=${() => save({ active_sources: DEFAULT_SETTINGS.active_sources })}>Use The Built-In Source List<//></div>`}
    ${canMoney && s.perms.reads.projections && html`<${Head} title="Data" /><div class="two"><div class="card"><h3>Backup And Import</h3><${Note}>The backup holds every cost, deal, setting and saved projection. Import adds the projections in a backup (from this app or the old one) as new versions; nothing is overwritten.<//><div class="row"><${Btn} icon="download" onClick=${backup}>Download Backup<//>${s.perms.projections === 'edit' && html`<input type="file" accept=".json" hidden ref=${file} onChange=${(e) => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; }} /><${Btn} icon="upload" onClick=${() => file.current.click()}>Import Projections<//>`}</div></div>
      ${s.perms.manage && html`<${LoadData} />`}</div>`}`;
}
