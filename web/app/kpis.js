// KPI data: import (adds what is new, updates what changed), export, and a blank template. In Settings and on the PTA page.
import { KPI_STAGES } from '../engine/config.js';
import { uniq } from '../engine/core.js';
import { matchKpis } from '../engine/kpis.js';
import { TABLES, shardOf } from '../engine/rows.js';
import { useEffect, useRef, useState } from '../vendor/ui.js';
import { batchId, needKpis, saveMany, store, useStore } from './data.js';
import { readUpload, toCsv } from './tables.js';
import { Box, Btn, Dialog, Note, Table, downloadFile, html, toast } from './ui.js';
import { num, plural, when } from './format.js';

const T = TABLES.kpis, byShard = (rows) => [...rows].sort((a, b) => (shardOf('kpis', a) < shardOf('kpis', b) ? -1 : 1));
export function ImportKpis({ onClose }) {
  useStore(); const [text, setText] = useState(null), [got, set] = useState(null), [at, setAt] = useState(null), [error, setError] = useState(''), file = useRef(), ready = store.ready.kpis;
  useEffect(needKpis, []);
  useEffect(() => { if (text === null || !ready) return; readUpload('kpis', text).then((r) => { const m = r.missing.length ? {} : matchKpis(store.raw.kpis, r.rows), known = (k) => new Set(store.raw.kpis.map((x) => x[k])); set({ ...r, ...m, news: r.missing.length ? [] : ['acq', 'fus', 'source', 'kpi'].map((k) => [T.fields.find((f) => f.key === k).label, uniq((m.fresh || []).map((x) => x[k])).filter((x) => x && !known(k).has(x) && !(k === 'kpi' && KPI_STAGES.includes(x)))]).filter(([, xs]) => xs.length) }); }, (e) => setError(e.message)); }, [text, ready]);
  const total = got?.fresh ? got.fresh.length + got.changed.length : 0, again = () => { setText(null); set(null); setError(''); };
  const save = async () => { setAt(0); try { await saveMany('kpis', byShard(got.fresh), batchId(), setAt); await saveMany('kpis', byShard(got.changed), '', (n) => setAt(got.fresh.length + n)); toast(`${plural(got.fresh.length, 'KPI')} added, ${num(got.changed.length)} updated`); onClose(); } catch (e) { again(); setError(`${e.message} What was saved so far stays. Import the same file again to finish: nothing is counted twice.`); setAt(null); } };
  return html`<${Dialog} title="Import KPIs" wide onClose=${at === null ? onClose : () => {}} actions=${got && !got.missing.length && html`<${Btn} disabled=${at !== null} onClick=${again}>Choose Another File<//><${Btn} kind="indigo" disabled=${!total || at !== null} onClick=${save}>${at === null ? `Save ${plural(total, 'KPI')}` : `Saving… ${num(at)} of ${num(total)}`}<//>`}>
    ${error && html`<${Box} kind="bad">${error}<//>`}
    ${text === null ? html`<p>Choose the CSV file from your KPIs tab. It can overlap with what is already here: rows already in the app are skipped, and a lead whose Quality changed is updated.</p>
        <input type="file" accept=".csv,text/csv,text/plain" hidden ref=${file} onChange=${async (e) => { const f = e.target.files[0]; if (f) setText(await f.text()); }} /><${Btn} kind="indigo" icon="upload" onClick=${() => file.current.click()}>Choose CSV File<//><textarea placeholder="Or paste rows here, with the header row" onPaste=${(e) => { e.preventDefault(); setText(e.clipboardData.getData('text/plain')); }}></textarea><${Note}>Names and phone numbers are ignored and never leave your computer. The GHL Link is only used to recognize the same lead.<//>`
      : !got ? html`<p>Reading the file and comparing it with the KPIs already here…</p>`
        : got.missing.length ? html`<${Box} kind="bad">This doesn't look like KPIs: ${got.missing.join(', ')} ${got.missing.length > 1 ? 'are' : 'is'} missing from the header row.<//><${Btn} onClick=${again}>Try Again<//>`
          : html`<${Table} cols=${['What It Found', 'Rows', 'What Happens']} rows=${[['New', num(got.fresh.length), 'Added'], ['Changed Since Last Time', num(got.changed.length), 'Updated, never counted twice'], ['Already In The App', num(got.same), 'Skipped'], ["Can't Be Read", num(got.errors.length), got.errors.length ? 'Listed below' : '—']]} />
            ${!got.linked && html`<${Box} kind="warn"><b>There is no GHL Link column.</b> Leads are matched by address instead, which is less certain. Add the column if you can.<//>`}
            ${got.news.length > 0 && html`<${Box} kind="warn"><b>New names.</b> Check them for typos before you save:<ul>${got.news.map(([l, xs]) => html`<li key=${l}>${l}: ${xs.join(', ')}</li>`)}</ul><//>`}
            ${got.errors.length > 0 && html`<${Box} kind="warn"><ul>${got.errors.slice(0, 10).map(([n, m]) => html`<li key=${n}>Row ${n}: ${m}</li>`)}</ul>${got.errors.length > 10 ? `and ${got.errors.length - 10} more.` : ''}<//>`}
            ${got.ignored.length > 0 && html`<${Note}>Ignored: ${got.ignored.join(', ')}.<//>`}`}<//>`;
}
export function KpiData() {
  const s = useStore(), can = s.perms.kpis === 'edit', [open, setOpen] = useState(false), rows = s.raw.kpis, last = rows.reduce((m, r) => { const d = r.date > r.created ? r.date : r.created; return d > m && d.slice(0, 10) <= new Date(Date.now() + 864e5).toISOString().slice(0, 10) ? d : m; }, '');
  useEffect(needKpis, []);
  return html`<div class="card"><h3>KPI Data</h3><${Note}>${s.ready.kpis ? html`${plural(rows.length, 'KPI')}${last ? html` · last one triggered <b>${when(last)}</b>. Next time, send the rows from that day on.` : ''}` : 'Loading…'}<//>
    <div class="row">${can && html`<${Btn} kind="indigo" icon="upload" onClick=${() => setOpen(true)}>Import KPIs<//>`}<${Btn} icon="download" disabled=${!rows.length} onClick=${() => downloadFile('kpis.csv', toCsv(T, rows, [['Lead Key', (r) => r.lk]]), 'text/csv')}>Export KPIs<//>${can && html`<${Btn} icon="download" onClick=${() => downloadFile('kpi-template.csv', `${[...T.fields.map((f) => f.label), T.link].join(',')}\r\n`, 'text/csv')}>Blank Template<//>`}</div>${open && html`<${ImportKpis} onClose=${() => setOpen(false)} />`}</div>`;
}
