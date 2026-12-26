import { KPI_STAGES } from '../engine/config.js';
import { uniq } from '../engine/core.js';
import { isRecent, monthLabel, monthOf, monthRange, periodsInRange } from '../engine/periods.js';
import { LEADERBOARD, leaderboard, repTable } from '../engine/pta.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from '../vendor/ui.js';
import { dataset, useStore } from './data.js';
import { Box, Choice, Empty, Head, Note, Pull, Table, Title, html } from './ui.js';
import { money, num, pct } from './format.js';

const FMT = { 'Qual. Rate': pct, 'Lead→Deal': pct, Revenue: money, 'Avg Deal': money }, show = (k, v) => (FMT[k] || num)(v);
// fixed order, checked for colour-blind readers on both themes; past six, the rest share a grey
const PALETTE = { light: ['#4D458A', '#E8710A', '#1BAF7A', '#BD2239', '#2A78D6', '#EDA100'], dark: ['#8A80E0', '#D95926', '#1EAF7C', '#C9304A', '#3987E5', '#C98500'] };
function useTheme() { const [t, set] = useState(document.documentElement.dataset.theme || 'light'); useEffect(() => { const f = () => set(document.documentElement.dataset.theme); addEventListener('themechange', f); return () => removeEventListener('themechange', f); }, []); return t; }
function Arrow({ now, before }) { if (now == null || before == null || now === before) return ''; return html` <span class=${now > before ? 'good' : 'bad'} title="Compared with the period before">${now > before ? '▲' : '▼'}</span>`; }

function Trend({ labels, series, metric }) {
  const box = useRef(), [w, setW] = useState(900), [at, setAt] = useState(null), H = 300, L = 62, R = 14, T = 14, B = 30;
  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setW(e.contentRect.width)); o.observe(box.current); return () => o.disconnect(); }, []);
  const vals = series.flatMap((s) => s.ys).filter((v) => v != null), hi = Math.max(0, ...vals), lo = Math.min(0, ...vals), span = hi - lo || 1, raw = span / 4, mag = 10 ** Math.floor(Math.log10(raw)), whole = !FMT[metric];
  let step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw); if (whole) step = Math.max(1, Math.ceil(step));
  const top = Math.ceil(hi / step - 1e-9) * step || step, bottom = Math.floor(lo / step + 1e-9) * step, ticks = []; for (let v = bottom; v <= top + step / 1e6; v += step) ticks.push(v);
  const x = (i) => L + (labels.length === 1 ? (w - L - R) / 2 : (i * (w - L - R)) / (labels.length - 1)), y = (v) => T + (1 - (v - bottom) / (top - bottom)) * (H - T - B);
  const path = (ys) => { let d = '', pen = false; ys.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; }); return d; }, every = Math.ceil((labels.length * 62) / (w - L - R));
  const move = (e) => { const r = box.current.getBoundingClientRect(), i = Math.round(((e.clientX - r.left - L) / (w - L - R)) * (labels.length - 1)); setAt(Math.max(0, Math.min(labels.length - 1, labels.length === 1 ? 0 : i))); };
  return html`<div class="chart" ref=${box} onPointerMove=${move} onPointerDown=${move} onPointerLeave=${() => setAt(null)}><svg width=${w} height=${H} role="img" aria-label=${`${metric} per rep over time`}>${ticks.map((v) => html`<g key=${v}><line x1=${L} x2=${w - R} y1=${y(v)} y2=${y(v)} class=${Math.abs(v) < 1e-9 ? 'zero' : 'grid'} /><text x=${L - 8} y=${y(v) + 4} text-anchor="end">${FMT[metric] === pct ? pct(v, 0) : show(metric, v)}</text></g>`)}
      ${labels.map((t, i) => (i % every ? '' : html`<text key=${t} x=${x(i)} y=${H - 8} text-anchor=${i === 0 && labels.length > 1 ? 'start' : i === labels.length - 1 && labels.length > 1 ? 'end' : 'middle'}>${t}</text>`))}${at !== null && html`<line x1=${x(at)} x2=${x(at)} y1=${T} y2=${H - B} class="cursor" />`}
      ${series.map((s) => html`<g key=${s.name}><path d=${path(s.ys)} fill="none" stroke=${s.color} stroke-width="2" stroke-linejoin="round" />${s.ys.map((v, i) => v != null && html`<circle key=${i} cx=${x(i)} cy=${y(v)} r=${i === at ? 5 : 3.5} fill=${s.color} stroke="var(--surface-card)" stroke-width="1.5" />`)}</g>`)}</svg>
    ${at !== null && html`<div class="tip" style=${x(at) > w / 2 ? `right:${w - x(at) + 12}px` : `left:${x(at) + 12}px`}><b>${labels[at]}</b>${[...series].sort((a, b) => (b.ys[at] ?? -1e18) - (a.ys[at] ?? -1e18)).map((s) => html`<span key=${s.name}><i style=${`background:${s.color}`}></i>${s.name}<em>${show(metric, s.ys[at])}</em></span>`)}</div>`}</div>
    <div class="legend">${series.map((s) => html`<span key=${s.name}><i style=${`background:${s.color}`}></i>${s.name}</span>`)}</div>`;
}

export function Pta() {
  const s = useStore(), ds = dataset(), theme = useTheme(), months = monthRange(monthOf(ds.start), monthOf(ds.today)), full = months.at(-2) || months.at(-1);
  const [dim, setDim] = useState('acq'), [src, setSrc] = useState(''), [grain, setGrain] = useState('month'), [conv, setConv] = useState('period'), [range, setRange] = useState([months[0], full]), [picked, setPicked] = useState({}), [metric, setMetric] = useState('Deals');
  const sources = useMemo(() => uniq([...ds.leads, ...ds.revenues].map((r) => r.source)).filter(Boolean).sort(), [ds]), only = useMemo(() => (src ? new Set([src]) : null), [src]);
  const periods = useMemo(() => periodsInRange(range[0], range[1], grain), [range, grain]), cur = periods.at(-1), prev = periods.at(-2);
  const boards = useMemo(() => periods.map((p) => leaderboard(ds, p.months, dim, only, conv)), [ds, periods, dim, only, conv]), all = useMemo(() => [...leaderboard(ds, periods.flatMap((p) => p.months), dim, only).keys()], [ds, periods, dim, only]);
  const mine = picked[dim]?.filter((r) => all.includes(r)), reps = mine?.length ? mine : all.slice(0, 6), color = (r) => PALETTE[theme === 'dark' ? 'dark' : 'light'][all.indexOf(r)] || (theme === 'dark' ? '#6B6886' : '#9A98A8');
  const board = boards.at(-1), before = boards.at(-2), rows = reps.filter((r) => board.has(r)).sort((a, b) => board.get(b).Revenue - board.get(a).Revenue || board.get(b).Leads - board.get(a).Leads), n = s.settings.cohort_immature_months, recent = periods.filter((p) => isRecent(p.months, ds.today, n)).map((p) => p.label), counts = repTable(ds, cur.months, dim, only), stages = KPI_STAGES.filter((k) => k !== 'Lead');
  const toggle = (r) => setPicked((o) => ({ ...o, [dim]: reps.includes(r) ? reps.filter((x) => x !== r) : [...reps, r] })), Rep = ({ r }) => html`<i class="sw" style=${`background:${color(r)}`}></i>${r}`;
  return html`<${Title} a="Rep" b="Performance" /><div class="ctls"><${Choice} label="View" value=${dim} onChange=${setDim} options=${[['acq', 'ACQ'], ['fus', 'FUS']]} /><${Choice} label="Group By" value=${grain} onChange=${setGrain} options=${[['month', 'Monthly'], ['quarter', 'Quarterly']]} /><${Choice} label="Lead → Deal" value=${conv} onChange=${setConv} options=${[['period', 'Period Ratio'], ['cohort', 'Cohort']]} />
      <${Pull} label="Source" value=${src} onChange=${setSrc} options=${[['', 'All Sources'], ...sources.map((x) => [x, x])]} /><${Pull} label="From" value=${range[0]} onChange=${(m) => setRange([m, m > range[1] ? m : range[1]])} options=${months.map((m) => [m, monthLabel(m)])} /><${Pull} label="To" value=${range[1]} onChange=${(m) => setRange([m < range[0] ? m : range[0], m])} options=${months.map((m) => [m, monthLabel(m)])} /></div>
    <div class="chips" role="group" aria-label="Reps">${all.map((r) => html`<button type="button" key=${r} aria-pressed=${String(reps.includes(r))} onClick=${() => toggle(r)}><${Rep} r=${r} /></button>`)}</div>
    ${conv === 'cohort' && html`<${Box} kind=${recent.length ? 'warn' : 'info'}>Cohort: of the leads created in a period, the share whose address later closed.${recent.length ? html` <b>Still maturing:</b> ${recent.join(', ')}. Those leads haven't had time to close yet, so their Lead→Deal will keep rising.` : ''}<//>`}
    <${Head} title="Leaderboard" note=${`${cur.label}${prev ? ` · arrows compare with ${prev.label}` : ''}${cur.months.includes(monthOf(ds.today)) ? ` · ${monthLabel(monthOf(ds.today))} is month to date` : ''}`} />
    ${rows.length ? html`<${Table} cols=${[`${dim.toUpperCase()} Rep`, ...LEADERBOARD]} rows=${rows.map((r) => ({ key: r, cells: [html`<${Rep} r=${r} />`, ...LEADERBOARD.map((k) => html`${show(k, board.get(r)[k])}<${Arrow} now=${board.get(r)[k]} before=${before?.get(r)?.[k]} />`)] }))} />` : html`<${Empty}>No activity for these reps in this period.<//>`}
    <div class="card"><div class="cardtop"><h3>Trend Per Rep</h3><${Pull} label="Metric" value=${metric} onChange=${setMetric} options=${LEADERBOARD.map((k) => [k, k])} /></div><${Trend} labels=${periods.map((p) => p.label)} metric=${metric} series=${reps.map((r) => ({ name: r, color: color(r), ys: boards.map((b) => b.get(r)?.[metric] ?? null) }))} /></div>
    <${Head} title="KPI Counts By Type" note=${`${cur.label}, by KPI date (leads by the day they came in)`} /><${Table} cols=${['Rep', 'Lead', 'Qualified', 'Disqualified', ...stages]} rows=${counts.filter((t) => reps.includes(t.rep)).map((t) => ({ key: t.rep, cells: [html`<${Rep} r=${t.rep} />`, num(t.leads), num(t.qualified), num(t.disqualified), ...stages.map((k) => num(t.kpis[k] || 0))] }))} />
    <${Note}>Lead counts every lead by the day it came in, Pending included. Qualified and Disqualified count on the day the Quality changed.<//>`;
}
