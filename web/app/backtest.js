// Backtest (put away: see ARCHIVED in engine/access.js).
import { addMonths, monthOf, periodOf } from '../engine/periods.js';
import { METRICS as ALL_METRICS, backtest } from '../engine/targets.js';
import { ARCHIVED } from '../engine/access.js';
import { useMemo, useState } from '../vendor/ui.js';
import { dataset, useStore } from './data.js';
import { Box, Choice, Empty, Note, Pill, Table, Title, html } from './ui.js';
import { money, num, pct } from './format.js';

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
