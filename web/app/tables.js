// Costs, Revenues and KPIs: click a cell to change it; it saves when you leave it and everyone sees it at once.
import { TABLES, cleanRow, fingerprint, shardOf } from '../engine/rows.js';
import { KNOWN_EXITS } from '../engine/config.js';
import { leadKey } from '../engine/keys.js';
import { groupBy, inMonths, sum, uniq } from '../engine/core.js';
import { addMonths, lastDay, monthLabel, monthOf } from '../engine/periods.js';
import { useMemo, useRef, useState } from '../vendor/ui.js';
import { api, batchId, dataset, saveMany, saveRows, store, useStore } from './data.js';
import { Box, Btn, Dialog, Empty, Icon, Note, NumCell, Pick, Pull, Title, ask, downloadFile, html, toast } from './ui.js';
import { cents, day, money, num, plural, stamp } from './format.js';

const PAGE = 100;
const textOf = (f, v) => (f.type === 'date' ? day(v) : f.type === 'money' ? (v == null ? '' : String(v)) : v ?? '');
const shown = (f, v) => (f.type === 'money' ? cents(v) : textOf(f, v));
/** Names already used in a field, plus the ones the app knows. */
export function namesFor(tab, f) {
  const { raw, settings } = store, seen = new Set(f.options || []);
  if (f.list === 'source') { for (const s of [...settings.active_sources, ...(tab === 'costs' ? settings.non_marketing : [])]) seen.add(s); for (const t of ['costs', 'revenues', 'kpis']) if (tab === 'costs' || t !== 'costs') for (const r of raw[t]) seen.add(r.source); } else for (const t of ['revenues', 'kpis']) for (const r of raw[t]) if (r[f.key]) seen.add(r[f.key]);
  seen.delete(''); const first = f.options || []; return [...first, ...[...seen].filter((x) => !first.includes(x)).sort((a, b) => a.localeCompare(b))];
}
const refused = (e) => { toast(e.message, { ms: 7000 }); return false; };

function Cell({ tab, f, row, names }) {
  const [text, setText] = useState(null), [bad, setBad] = useState(''), done = useRef(false), first = textOf(f, row[f.key]);
  const save = async (value) => {
    if (done.current) return; const v = value ?? text;
    if (v === null || v === first) { setText(null); return; }
    const { row: next, errors } = cleanRow(tab, { ...row, [f.key]: v });
    if (errors[f.key]) { setBad(errors[f.key]); return; }
    done.current = true; setText(null); setBad('');
    try { await saveRows(tab, [{ ...row, ...next, id: row.id, v: row.v }]); } catch (e) { refused(e); }
    done.current = false;
  };
  if (text === null) return html`<button type="button" class="cell" onClick=${() => { setBad(''); setText(first); }}>${shown(f, row[f.key]) || html`<i>—</i>`}</button>`;
  const key = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } if (e.key === 'Escape') { done.current = true; setText(null); setTimeout(() => { done.current = false; }); } };
  const props = { value: text, onKeyDown: key, onBlur: () => save(), autoFocus: true, class: `cellin ${bad ? 'g-invalid' : ''}` };
  return html`<span class="celled" ref=${(el) => { const i = el?.querySelector('input'); if (i && !i.dataset.on) { i.dataset.on = 1; i.focus(); i.select(); } }}>${f.type === 'pick' ? html`<${Pick} ...${props} options=${names} onChange=${(v, chosen) => { setText(v); if (chosen) save(v); }} />` : html`<input ...${props} inputmode=${f.type === 'money' ? 'decimal' : undefined} onInput=${(e) => setText(e.target.value)} />`}${bad && html`<span class="g-error">${bad}</span>`}</span>`;
}

/** Add or change one row in a window: used for new rows, and on phones. */
function RowDialog({ tab, row, onClose, onDelete }) {
  const T = TABLES[tab], [v, set] = useState(() => Object.fromEntries(T.fields.map((f) => [f.key, row ? textOf(f, row[f.key]) : '']))), [link, setLink] = useState(''), [errors, setErrors] = useState({}), [busy, setBusy] = useState(false);
  const names = useMemo(() => Object.fromEntries(T.fields.filter((f) => f.type === 'pick').map((f) => [f.key, namesFor(tab, f)])), [tab]);
  const save = async (again) => {
    const input = { ...v }; if (row) for (const f of T.fields) if (f.type === 'date' && v[f.key] === textOf(f, row[f.key])) input[f.key] = row[f.key];  // keeps the time of day
    const { row: next, errors: bad } = cleanRow(tab, input); setErrors(bad); if (Object.keys(bad).length) return;
    setBusy(true);
    try { await saveRows(tab, [{ ...next, lk: link ? await leadKey(link) : row?.lk, ...(row ? { id: row.id, v: row.v } : {}) }]); toast(row ? 'Saved' : `${T.one} added`); if (again) { set((x) => ({ ...x, ...(tab === 'costs' ? { source: '', cost: '' } : { address: '', revenue: '' }) })); setLink(''); } else onClose(); } catch (e) { refused(e); }
    setBusy(false);
  };
  return html`<${Dialog} title=${row ? `Edit ${T.one}` : `Add ${T.one}`} onClose=${onClose} actions=${html`${row && onDelete && html`<${Btn} kind="danger" icon="trash" onClick=${() => { onClose(); onDelete(row); }}>Delete<//>`}<span class="grow"></span>${!row && html`<${Btn} disabled=${busy} onClick=${() => save(true)}>Save And Add Another<//>`}<${Btn} kind="indigo" disabled=${busy} onClick=${() => save(false)}>Save<//>`}>
    <div class="form">${T.fields.map((f) => html`<label key=${f.key} class=${f.wide ? 'wide' : ''}><span class="lbl">${f.label}${f.required ? ' *' : ''}</span>${f.type === 'pick' ? html`<${Pick} value=${v[f.key]} options=${names[f.key]} invalid=${errors[f.key]} onChange=${(x) => set((o) => ({ ...o, [f.key]: x }))} />` : html`<input value=${v[f.key]} class=${errors[f.key] ? 'g-invalid' : ''} inputmode=${f.type === 'money' ? 'decimal' : undefined} placeholder=${f.type === 'date' ? 'MM/DD/YYYY' : ''} onInput=${(e) => { const x = e.target.value; set((o) => ({ ...o, [f.key]: x })); }} />`}${errors[f.key] ? html`<span class="g-error">${errors[f.key]}</span>` : f.help && html`<small>${f.help}</small>`}</label>`)}
      ${T.link && html`<label class="wide"><span class="lbl">${T.link}</span><input value=${link} placeholder=${row?.lk ? 'Already linked to a lead' : ''} onInput=${(e) => setLink(e.target.value)} /><small>Lets the funnel follow the same lead. Only a one-way code is kept, never the link.</small></label>`}</div>
    ${row?.byName && html`<${Note}>Last changed by ${row.byName}, ${stamp(row.at)}<//>`}<//>`;
}

/** A whole month of costs on one screen: every line expected, blank until you type it. */
function MonthDialog({ onClose }) {
  const ds = dataset(), st = store.settings, last = addMonths(monthOf(ds.today), -1), [m, setM] = useState(last), [typed, set] = useState({}), [busy, setBusy] = useState(false);
  const months = Array.from({ length: 12 }, (_, i) => addMonths(monthOf(ds.today), -i)), posted = groupBy(inMonths(ds.costs, [m]), (c) => c.source), before = groupBy(inMonths(ds.costs, [addMonths(m, -1)]), (c) => c.source);
  const lines = uniq([...st.active_sources.filter((s) => before.has(s) || posted.has(s)), ...st.non_marketing, ...before.keys(), ...posted.keys()]), ready = Object.entries(typed).filter(([s]) => !posted.has(s));
  const save = async () => { setBusy(true); try { await saveRows('costs', ready.map(([source, cost]) => ({ date: lastDay(m), source, cost }))); toast(`${plural(ready.length, 'cost')} added for ${monthLabel(m)}`); onClose(); } catch (e) { refused(e); } setBusy(false); };
  return html`<${Dialog} title="Post A Month" onClose=${onClose} actions=${html`<${Btn} onClick=${() => set((t) => ({ ...Object.fromEntries(lines.filter((s) => !posted.has(s)).map((s) => [s, 0])), ...t }))}>Fill Blanks With $0<//><${Btn} kind="indigo" disabled=${!ready.length || busy} onClick=${save}>Save ${plural(ready.length, 'Cost')}<//>`}>
    <${Pull} label="Month" value=${m} options=${months.map((x) => [x, monthLabel(x)])} onChange=${(x) => { setM(x); set({}); }} /><${Note}>Every line with a cost the month before. Lines left blank aren't added. A month counts once payroll and every active source that spent the month before has a cost ($0 is fine).<//>
    <div class="tw"><table class="sheet edit"><thead><tr><th class="l">Source</th><th>${monthLabel(addMonths(m, -1))}</th><th>${monthLabel(m)}</th></tr></thead><tbody>${lines.map((s) => html`<tr key=${m + s}><td class="l">${s}</td><td>${before.has(s) ? cents(sum(before.get(s), (r) => r.cost)) : '—'}</td><td>${posted.has(s) ? html`${cents(sum(posted.get(s), (r) => r.cost))} ✓` : html`<${NumCell} label=${`${s} cost`} value=${null} edited=${typed[s]} show=${cents} onEdit=${(n) => set((t) => ({ ...t, [s]: n }))} />`}</td></tr>`)}</tbody></table></div><//>`;
}

/** CSV text -> rows of cells (quotes, commas and line breaks inside quotes). */
export function parseCsv(text) {
  const t = text.replace(/^\uFEFF/, ''), sep = (t.split('\n')[0].match(/\t/g) || []).length ? '\t' : ',', out = [[]]; let cell = '', q = false;
  for (let i = 0; i < t.length; i += 1) { const c = t[i]; if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') q = false; else cell += c; } else if (c === '"' && !cell) q = true; else if (c === sep) { out.at(-1).push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i += 1; out.at(-1).push(cell); cell = ''; out.push([]); } else cell += c; }
  out.at(-1).push(cell); return out.filter((r) => r.some((c) => c.trim()));
}
const norm = (h) => h.replace(/\s+/g, ' ').trim().toLowerCase();
/** Read a table's CSV: {rows, errors, ignored, missing}. Name and phone columns are never looked at. */
export async function readUpload(tab, text) {
  const T = TABLES[tab], [head = [], ...body] = parseCsv(text), cols = head.map(norm), at = Object.fromEntries(T.fields.map((f) => [f.key, cols.findIndex((c) => c === norm(f.label) || c === f.key)]));
  const linkAt = T.link ? cols.indexOf(norm(T.link)) : -1, used = new Set([...Object.values(at), linkAt]), rows = [], errors = [];
  const missing = T.fields.filter((f) => at[f.key] < 0 && (f.required || (tab === 'kpis' && ['date', 'created'].includes(f.key)))).map((f) => f.label);
  if (!missing.length) for (const [i, cells] of body.entries()) {
    const { row, errors: bad } = cleanRow(tab, Object.fromEntries(T.fields.map((f) => [f.key, at[f.key] < 0 ? '' : cells[at[f.key]]])));
    if (linkAt >= 0) row.lk = await leadKey(cells[linkAt]);
    if (Object.keys(bad).length) errors.push([i + 2, Object.values(bad).join(' ')]); else rows.push(row);
  }
  return { rows, errors, missing, ignored: head.filter((h, i) => h.trim() && !used.has(i)) };
}
function UploadDialog({ tab, onClose }) {
  const T = TABLES[tab], [got, set] = useState(null), [skip, setSkip] = useState(true), [at, setAt] = useState(null), file = useRef();
  const read = async (text) => {
    const r = await readUpload(tab, text), have = new Map(); for (const x of store.raw[tab]) { const k = fingerprint(tab, x); have.set(k, (have.get(k) || 0) + 1); }
    r.fresh = r.rows.filter((x) => { const k = fingerprint(tab, x), n = have.get(k) || 0; if (n) have.set(k, n - 1); return !n; }); set(r);
  };
  const rows = got ? (skip ? got.fresh : got.rows) : [], same = got ? got.rows.length - got.fresh.length : 0;
  const save = async () => { const batch = batchId(), sorted = [...rows].sort((a, b) => (shardOf(tab, a) < shardOf(tab, b) ? -1 : 1)); setAt(0); try { await saveMany(tab, sorted, batch, setAt); toast(`${plural(rows.length, 'row')} added`); onClose(); } catch (e) { refused(e); set(null); setAt(null); } };
  return html`<${Dialog} title=${`Upload ${T.label}`} onClose=${at === null ? onClose : () => {}} wide actions=${got && !got.missing.length && html`<${Btn} disabled=${at !== null} onClick=${() => set(null)}>Choose Another File<//><${Btn} kind="indigo" disabled=${!rows.length || at !== null} onClick=${save}>${at === null ? `Add ${plural(rows.length, 'Row')}` : `Adding… ${num(at)} of ${num(rows.length)}`}<//>`}>
    ${!got ? html`<p>Choose a CSV file, or copy the rows (with the header row) from a spreadsheet and paste them below. In Google Sheets: File, Download, Comma Separated Values.</p><${Note}>Columns read: ${[...T.fields.map((f) => f.label), T.link].filter(Boolean).join(', ')}. Any order works; other columns are ignored.${tab === 'kpis' ? ' Names and phone numbers never leave your computer.' : ''}<//>
      <input type="file" accept=".csv,text/csv,text/plain" hidden ref=${file} onChange=${async (e) => { const f = e.target.files[0]; if (f) read(await f.text()); }} /><${Btn} kind="indigo" icon="upload" onClick=${() => file.current.click()}>Choose CSV File<//><textarea placeholder="Or paste rows here" onPaste=${(e) => { e.preventDefault(); read(e.clipboardData.getData('text/plain')); }}></textarea>`
      : got.missing.length ? html`<${Box} kind="bad">This doesn't look like ${T.label}: ${got.missing.join(', ')} ${got.missing.length > 1 ? 'are' : 'is'} missing from the header row.<//><${Btn} onClick=${() => set(null)}>Try Again<//>`
        : html`<${Box}>${html`<b>${plural(got.rows.length, 'row')}</b> read`}${T.amount ? html` · total ${money(sum(got.rows, (r) => r[T.amount] || 0), 2)}` : ''}${got.ignored.length ? html`<br />Ignored columns: ${got.ignored.join(', ')}` : ''}<//>
          ${same > 0 && html`<label class="check"><input type="checkbox" checked=${skip} onChange=${(e) => setSkip(e.target.checked)} /> Skip ${plural(same, 'row')} exactly the same as one already here</label>`}
          ${got.errors.length > 0 && html`<${Box} kind="warn"><b>${plural(got.errors.length, 'row')} can't be added:</b><ul>${got.errors.slice(0, 12).map(([n, m]) => html`<li>Row ${n}: ${m}</li>`)}</ul>${got.errors.length > 12 ? `and ${got.errors.length - 12} more. ` : ''}Fix them in the file and upload it again; the rows already added are skipped.<//>`}`}<//>`;
}

export function RowsPage({ tab }) {
  const s = useStore(), T = TABLES[tab], can = s.perms[tab] === 'edit', all = s.raw[tab], ds = dataset();
  const [f, setF] = useState({ month: '', source: '', pick: '', q: '' }), [sort, setSort] = useState(['date', -1]), [limit, setLimit] = useState(PAGE), [win, setWin] = useState(null), [marked, setMarked] = useState(() => new Set()), second = tab === 'revenues' ? 'exit' : tab === 'kpis' ? 'kpi' : '';
  const names = useMemo(() => Object.fromEntries(T.fields.filter((x) => x.type === 'pick').map((x) => [x.key, namesFor(tab, x)])), [tab, s.raw, s.settings]);
  const monthsHere = useMemo(() => uniq(all.flatMap((r) => (tab === 'kpis' ? [r.date, r.created] : [r.date])).filter(Boolean).map(monthOf)).sort().reverse(), [all]);
  const rows = useMemo(() => {
    const q = f.q.trim().toLowerCase(), [k, dir] = sort;
    return all.filter((r) => (!f.month || r.date.startsWith(f.month) || (tab === 'kpis' && r.created.startsWith(f.month))) && (!f.source || r.source === f.source) && (!f.pick || r[second] === f.pick) && (!q || T.fields.some((x) => shown(x, r[x.key]).toLowerCase().includes(q) || String(r[x.key] ?? '').toLowerCase().includes(q))))
      .sort((a, b) => { const x = a[k] || (k === 'date' ? a.created : '') || '', y = b[k] || (k === 'date' ? b.created : '') || ''; return (x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1) * dir; });
  }, [all, f, sort]);
  const filter = (k) => (v) => { setF((o) => ({ ...o, [k]: v })); setLimit(PAGE); setMarked(new Set()); };
  const del = async (list) => {
    if (list.length > 1 && !await ask({ title: `Delete ${plural(list.length, 'Row')}?`, text: 'You can undo it right after, and the Change History keeps a record.', ok: 'Delete', danger: true })) return;
    try { const gone = []; for (let i = 0; i < list.length; i += 400) gone.push(...(await api('rows', { tab, action: 'delete', rows: list.slice(i, i + 400).map(({ id, v }) => ({ id, v })) })).rows); setMarked(new Set());
      toast(`${plural(gone.length, 'row')} deleted`, { action: 'Undo', ms: 9000, onAction: async () => { try { for (let i = 0; i < gone.length; i += 400) await api('rows', { tab, action: 'restore', rows: gone.slice(i, i + 400) }); } catch (e) { refused(e); } } }); } catch (e) { refused(e); }
  };
  const total = T.amount ? sum(rows, (r) => r[T.amount] || 0) : null, chosen = rows.filter((r) => marked.has(r.id)), early = rows.filter((r) => (r.date || r.created) < ds.start).length;
  const csv = () => downloadFile(`${tab}-${ds.today}.csv`, [T.fields.map((x) => x.label), ...rows.map((r) => T.fields.map((x) => (x.type === 'date' ? r[x.key].replace('T', ' ') : r[x.key] ?? '')))].map((r) => r.map((c) => { const t = String(c), safe = typeof c === 'string' && /^[=+\-@\t]/.test(t) ? `'${t}` : t; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; }).join(',')).join('\r\n'), 'text/csv');
  return html`<${Title} a=${tab === 'kpis' ? 'KPI' : T.label} b=${{ costs: 'By Month', revenues: 'And Deals', kpis: 'Events' }[tab]} />
    <div class="ctls"><${Pull} label="Month" value=${f.month} onChange=${filter('month')} options=${[['', 'All Months'], ...monthsHere.map((m) => [m, monthLabel(m)])]} /><${Pull} label="Source" value=${f.source} onChange=${filter('source')} options=${[['', 'All Sources'], ...uniq(all.map((r) => r.source)).filter(Boolean).sort().map((x) => [x, x])]} />
      ${second && html`<${Pull} label=${second === 'exit' ? 'Exit Strategy' : 'KPI'} value=${f.pick} onChange=${filter('pick')} options=${[['', 'All'], ...uniq([...(second === 'exit' ? KNOWN_EXITS : []), ...all.map((r) => r[second])]).filter(Boolean).sort().map((x) => [x, x])]} />`}
      <label class="ctl grow"><span class="lbl">Search</span><input value=${f.q} placeholder="Address, name, amount…" onInput=${(e) => filter('q')(e.target.value)} /></label>
      <div class="stat"><b>${num(rows.length)}</b><small>${tab === 'revenues' ? 'Deals' : 'Rows'}</small></div>${total !== null && html`<div class="stat"><b>${money(total)}</b><small>Total</small></div>`}</div>
    <div class="actions">${can && html`<${Btn} kind="primary" icon="plus" onClick=${() => setWin({ k: 'row' })}>Add ${T.one}<//>${tab === 'costs' && html`<${Btn} icon="calendar" onClick=${() => setWin({ k: 'month' })}>Post A Month<//>`}<${Btn} icon="upload" onClick=${() => setWin({ k: 'upload' })}>Upload<//>`}<${Btn} icon="download" disabled=${!rows.length} onClick=${csv}>Download<//>${chosen.length > 0 && html`<${Btn} kind="danger" icon="trash" onClick=${() => del(chosen)}>Delete ${plural(chosen.length, 'Row')}<//>`}</div>
    ${can && all.length > 0 && html`<${Note}>Click any cell to change it. It saves when you press Enter or click away.${early ? ` ${plural(early, 'row')} before the start date (${day(ds.start)}) aren't counted anywhere.` : ''}<//>`}
    ${!rows.length ? html`<${Empty}>${all.length ? 'Nothing matches those filters.' : `No ${T.label.toLowerCase()} yet. ${can ? 'Add one, or upload a file.' : ''}`}<//>` : html`<div class="tw"><table class=${`sheet rows ${tab}`}><thead><tr>${can && html`<th class="tick"><input type="checkbox" aria-label="Select all shown" checked=${chosen.length > 0 && chosen.length === Math.min(rows.length, limit)} onChange=${(e) => setMarked(new Set(e.target.checked ? rows.slice(0, limit).map((r) => r.id) : []))} /></th>`}
      ${T.fields.map((x) => html`<th key=${x.key} class=${x.type === 'money' ? '' : 'l'} aria-sort=${sort[0] === x.key ? (sort[1] > 0 ? 'ascending' : 'descending') : undefined}><button type="button" onClick=${() => setSort(([k, d]) => [x.key, k === x.key ? -d : x.type === 'pick' || x.type === 'text' ? 1 : -1])}>${x.label}${sort[0] === x.key ? (sort[1] > 0 ? ' ↑' : ' ↓') : ''}</button></th>`)}${can && html`<th></th>`}</tr></thead>
      <tbody>${rows.slice(0, limit).map((r) => html`<tr key=${r.id} class=${marked.has(r.id) ? 'on' : ''}>${can && html`<td class="tick"><input type="checkbox" aria-label="Select row" checked=${marked.has(r.id)} onChange=${(e) => setMarked((m) => { const n = new Set(m); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} /></td>`}${T.fields.map((x) => html`<td key=${x.key} class=${x.type === 'money' ? '' : 'l'}>${can ? html`<${Cell} ...${{ tab, f: x, row: r }} names=${names[x.key]} />` : shown(x, r[x.key]) || '—'}</td>`)}
        ${can && html`<td class="tools"><button type="button" title="Open" aria-label="Open row" onClick=${() => setWin({ k: 'row', row: r })}><${Icon} name="edit" size=${16} /></button><button type="button" title="Delete" aria-label="Delete row" onClick=${() => del([r])}><${Icon} name="trash" size=${16} /></button></td>`}</tr>`)}</tbody></table></div>
      ${rows.length > limit && html`<div class="row mid"><${Btn} onClick=${() => setLimit(limit + PAGE * 3)}>Show More (${num(rows.length - limit)} Left)<//></div>`}`}
    ${win?.k === 'row' && html`<${RowDialog} tab=${tab} row=${win.row} onDelete=${(r) => del([r])} onClose=${() => setWin(null)} />`}${win?.k === 'month' && html`<${MonthDialog} onClose=${() => setWin(null)} />`}${win?.k === 'upload' && html`<${UploadDialog} tab=${tab} onClose=${() => setWin(null)} />`}`;
}
