// Backtest and Data Quality.
import { ARCHIVED } from '../engine/access.js';
import { DISQUALIFIED, QUALIFIED } from '../engine/config.js';
import { groupBy, sum, uniq } from '../engine/core.js';
import { addMonths, monthLabel, monthOf, monthRange, periodOf } from '../engine/periods.js';
import { METRICS as ALL_METRICS, backtest } from '../engine/targets.js';
import { useMemo, useState } from '../vendor/ui.js';
import { dataset, useStore } from './data.js';
import { Box, Choice, Empty, Head, Note, Pill, Table, Tabs, Tiles, Title, html } from './ui.js';
import { day, money, num, pct, plural } from './format.js';

const METRICS = ALL_METRICS.filter((m) => m !== 'leads' || !ARCHIVED.includes('kpis'));
export function Backtest() {
  const s = useStore(), ds = dataset(), st = s.settings, done = []; for (let q = periodOf(addMonths(periodOf(monthOf(ds.today), 'quarter').months[0], -3), 'quarter'); q.start >= ds.start; q = periodOf(addMonths(q.months[0], -3), 'quarter')) done.push(q);
  const [qk, setQ] = useState(''), [look, setLook] = useState(st.lookback_default), [basis, setBasis] = useState('pred'), target = done.find((q) => q.key === qk) || done[0], b = useMemo(() => target && backtest(ds, target, st, look, basis === 'act'), [ds, target?.key, st, look, basis]);
  if (!target) return html`<${Title} a="Back" b="Test" /><${Empty}>No finished quarter after the start date yet.<//>`;
  const fmt = { budget: money, leads: (v) => num(v, 0), deals: num, revenue: money }, err = (e) => (e == null ? '—' : html`<${Pill} kind=${Math.abs(e) < 0.15 ? 'good' : Math.abs(e) < 0.35 ? 'warn' : 'bad'}>${e > 0 ? '+' : ''}${(e * 100).toFixed(0)}%<//>`);
  return html`<${Title} a="Projection" b="Backtest" /><div class="ctls"><${Choice} label="Quarter" value=${target.key} onChange=${setQ} options=${done.map((q) => [q.key, q.label])} /><${Choice} label="Learn From" value=${look} onChange=${setLook} options=${[['last_quarter', 'Last Quarter'], ['last_2_quarters', 'Last 2 Quarters'], ['all', 'All Since Start']]} /><${Choice} label="Budget Test" value=${basis} onChange=${setBasis} options=${[['pred', 'Using Predicted Deals'], ['act', "Using Actual Deals"]]} /></div>
    ${!b.window.length ? html`<${Box} kind="warn">No complete months before this quarter, so nothing can be predicted.<//>` : html`<${Note}>What the tool would have predicted for <b>${target.label}</b> knowing only <b>${b.windowLabel}</b>, next to what happened.<//>
      <${Table} groups=${[['', 1], ...METRICS.map((m) => [m[0].toUpperCase() + m.slice(1), 3])]} cols=${['Source', ...METRICS.flatMap(() => ['Predicted', 'Actual', 'Error'])]} rows=${[...b.rows.map((r) => ({ key: r.source, cells: [html`${r.source}${r.note && html` <small class="muted">${r.note}</small>`}`, ...METRICS.flatMap((m) => [fmt[m](r.predicted?.[m]), fmt[m](r.actual[m]), err(r.error[m])])] })), { cls: 'tot', cells: ['Average Miss', ...METRICS.flatMap((m) => ['', '', pct(b.mape[m], 0)])] }]} />
      <${Note}>Green = within 15%, amber = within 35%, red = further off. Sources that started after the window can't be predicted from it.<//>`}`;
}

export function Quality() {
  const s = useStore(), ds = dataset(), canMoney = s.perms.reads.costs, withKpis = s.perms.reads.kpis, [tab, setTab] = useState('months'), issues = ds.issues.filter((i) => canMoney || (i.tab !== 'Costs' && i.code !== 'active_not_found')), of = (k) => issues.filter((i) => i.severity === k).length;
  const tables = useMemo(() => {
    const count = (rows, k) => [...groupBy(rows, (r) => r[k] || '(blank)')].map(([v, g]) => [v, num(g.length)]).sort((a, b) => Number(b[1].replace(/,/g, '')) - Number(a[1].replace(/,/g, '')));
    const per = (rows) => groupBy(rows, (r) => r.month), C = per(ds.costs), R = per(ds.revenues), K = per(ds.kpis), L = per(ds.leads), sc = groupBy(ds.costs, (r) => r.source), sr = groupBy(ds.revenues, (r) => r.source), sl = groupBy(ds.leads, (r) => r.source), at = (m, k) => m.get(k) || [];
    const names = uniq([...sc.keys(), ...sr.keys(), ...sl.keys()]).sort(), repCols = ['acq', 'fus', ...(withKpis ? ['lead_agent'] : []), 'agent', 'dispo', 'dispo_lm'], reps = new Map(); for (const t of [ds.revenues, ds.kpis]) for (const r of t) for (const k of repCols) if (r[k]) { if (!reps.has(r[k])) reps.set(r[k], {}); reps.get(r[k])[k] = (reps.get(r[k])[k] || 0) + 1; }
    return {
      months: [['Month', ...(canMoney ? ['Cost Lines', 'Costs'] : []), 'Deals', 'Revenue', ...(withKpis ? ['Leads', 'KPI Rows'] : [])], monthRange(monthOf(ds.start), monthOf(ds.today)).map((m) => [monthLabel(m), ...(canMoney ? [num(at(C, m).length), money(sum(at(C, m), (r) => r.cost))] : []), num(at(R, m).length), money(sum(at(R, m), (r) => r.revenue)), ...(withKpis ? [num(at(L, m).length), num(at(K, m).length)] : [])])],
      sources: [['Source', ...(canMoney ? ['Costs'] : []), ...(withKpis ? ['Leads'] : []), 'Deals', 'Revenue'], names.map((n) => [n || '(blank)', ...(canMoney ? [sc.has(n) ? money(sum(sc.get(n), (r) => r.cost)) : '—'] : []), ...(withKpis ? [num(at(sl, n).length)] : []), num(at(sr, n).length), money(sum(at(sr, n), (r) => r.revenue))])],
      kpis: [['KPI', 'Rows'], count(ds.kpis, 'kpi')], quality: [['Lead Quality', 'Leads'], [QUALIFIED, DISQUALIFIED, 'Pending'].map((q) => [q, num(ds.leads.filter((l) => l.quality === q).length)])], exits: [['Exit Strategy', 'Deals', 'Revenue'], [...groupBy(ds.revenues, (r) => r.exit || '(blank)')].map(([k, g]) => [k, num(g.length), money(sum(g, (r) => r.revenue))])],
      reps: [['Name', 'ACQ', 'FUS', ...(withKpis ? ['Lead Agent'] : []), 'AGENT', 'DISPO', 'DISPO LM'], [...reps].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([n, c]) => [n, ...repCols.map((k) => (c[k] ? num(c[k]) : ''))])],
    };
  }, [ds, canMoney, withKpis]);
  return html`<${Title} a="Data" b="Quality" /><${Tiles} items=${[canMoney && { label: 'Cost Lines', value: num(ds.costs.length), sub: `Since ${day(ds.start)}` }, { label: 'Deals', value: num(ds.revenues.length), sub: 'Every revenue row is a deal' }, withKpis && { label: 'KPI Events', value: num(ds.kpis.length), sub: `${num(ds.leads.length)} leads by date created` }, withKpis && { label: 'Blank KPI Dates', value: num(ds.blank.count), sub: `${num(ds.blank.leadsCounted)} are Pending leads, still counted in All Leads` }, { label: 'To Check', value: num(of('error') + of('warning')), sub: `${plural(of('warning'), 'warning')} · ${plural(of('info'), 'note')}` }]} />
    <${Head} title="Things To Check" note="Checked on every change. Nothing is dropped silently." />${issues.length ? issues.map((i) => html`<details class="card fold issue" key=${i.tab + i.code}><summary><${Pill} kind=${i.severity === 'info' ? '' : i.severity === 'error' ? 'bad' : 'warn'}>${i.tab}<//> ${i.title} <b>${num(i.count)}</b></summary>${i.detail && html`<p>${i.detail}</p>`}${i.examples.length > 0 && html`<ul>${i.examples.map((e) => html`<li key=${e}>${e}</li>`)}</ul>`}</details>`) : html`<${Empty}>Nothing to check.<//>`}
    <${Head} title="What's In The App" /><${Tabs} label="Table" value=${tab} onChange=${setTab} options=${[['months', 'Months'], ['sources', 'Sources'], ['exits', 'Exits'], ...(withKpis ? [['kpis', 'KPIs'], ['quality', 'Lead Quality']] : []), ['reps', 'People']]} /><${Table} cols=${tables[tab][0]} rows=${tables[tab][1]} />`;
}
