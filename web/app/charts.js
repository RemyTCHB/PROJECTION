// The charts on the PTA page. Point at one (or tap it) to read its numbers; every chart also has its numbers as a table.
import { useEffect, useLayoutEffect, useRef, useState } from '../vendor/ui.js';
import { html } from './ui.js';

// fixed order, checked for colour-blind readers on both themes; past six, the rest share a grey
const PALETTE = { light: ['#4D458A', '#E8710A', '#1BAF7A', '#BD2239', '#2A78D6', '#EDA100'], dark: ['#8A80E0', '#D95926', '#1EAF7C', '#C9304A', '#3987E5', '#C98500'] };
export function useColors() { const [t, set] = useState(document.documentElement.dataset.theme || 'light'); useEffect(() => { const f = () => set(document.documentElement.dataset.theme); addEventListener('themechange', f); return () => removeEventListener('themechange', f); }, []); const p = PALETTE[t === 'dark' ? 'dark' : 'light']; return { of: (i) => p[i] || (t === 'dark' ? '#6B6886' : '#9A98A8'), main: p[0], lost: p[3], won: t === 'dark' ? '#1EAF7C' : '#109648', soft: t === 'dark' ? '#6B6886' : '#9A98C4' }; }
/** Round tick marks from 0 (or below it) to just past the biggest value. */
export function scale(vals, whole, parts = 4) {
  const hi = Math.max(0, ...vals), lo = Math.min(0, ...vals), raw = (hi - lo || 1) / parts, mag = 10 ** Math.floor(Math.log10(raw)); let step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw - 1e-9); if (whole) step = Math.max(1, Math.ceil(step));
  const top = Math.ceil(hi / step - 1e-9) * step || step, bottom = Math.floor(lo / step + 1e-9) * step, ticks = []; for (let v = bottom; v <= top + step / 1e6; v += step) ticks.push(v); return { top, bottom, ticks };
}
function useWidth(first) { const box = useRef(), [w, set] = useState(first); useLayoutEffect(() => { const o = new ResizeObserver(([e]) => set(Math.max(180, e.contentRect.width))); o.observe(box.current); return () => o.disconnect(); }, []); return [box, w]; }

/** Lines over time. series: [{name, color, ys, dash}]; a null leaves a gap. Named at their ends when there is room, always in the legend. */
export function Lines({ labels, series, show, whole, height = 270, label, max, legend = true }) {
  const [box, w] = useWidth(900), [at, setAt] = useState(null), small = w < 520, named = legend && !small && series.length <= 4, H = height, L = 52, R = named ? 118 : 16, T = 16, B = 26, n = labels.length;
  const s = max ? { top: max, bottom: 0, ticks: [0, max / 2, max] } : scale(series.flatMap((x) => x.ys).filter((v) => v != null), whole, height < 200 ? 2 : 4), x = (i) => L + (n === 1 ? (w - L - R) / 2 : (i * (w - L - R)) / (n - 1)), y = (v) => T + (1 - (v - s.bottom) / (s.top - s.bottom)) * (H - T - B);
  const path = (ys) => { let d = '', pen = false; ys.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; }); return d; }, every = Math.ceil((n * 44) / (w - L - R));
  const move = (e) => { const r = box.current.getBoundingClientRect(); setAt(Math.max(0, Math.min(n - 1, n === 1 ? 0 : Math.round(((e.clientX - r.left - L) / (w - L - R)) * (n - 1))))); };
  let below = -99; const ends = named ? [...series].map((q) => { const i = q.ys.findLastIndex((v) => v != null); return { q, i, y: i < 0 ? 0 : y(q.ys[i]) + 4 }; }).filter((e) => e.i >= 0).sort((a, b) => a.y - b.y).map((e) => { below = Math.max(e.y, below + 15); return { ...e, y: below }; }) : [];
  return html`<div class="chart" ref=${box} onPointerMove=${move} onPointerDown=${move} onPointerLeave=${() => setAt(null)}><svg width=${w} height=${H} role="img" aria-label=${label}>${s.ticks.map((v) => html`<g key=${v}><line x1=${L} x2=${w - R} y1=${y(v)} y2=${y(v)} class=${Math.abs(v) < 1e-9 ? 'zero' : 'grid'} /><text x=${L - 8} y=${y(v) + 4} text-anchor="end">${show(v)}</text></g>`)}
      ${labels.map((t, i) => (i % every ? '' : html`<text key=${t} x=${x(i)} y=${H - 7} text-anchor="middle">${t}</text>`))}${at !== null && html`<line x1=${x(at)} x2=${x(at)} y1=${T} y2=${H - B} class="cursor" />`}
      ${series.map((q) => html`<g key=${q.name}><path d=${path(q.ys)} fill="none" stroke=${q.dash ? 'var(--text-muted)' : q.color} stroke-width=${q.dash ? 1.5 : 2} stroke-dasharray=${q.dash ? '6 4' : undefined} stroke-linejoin="round" />${!q.dash && q.ys.map((v, i) => v != null && html`<circle key=${i} cx=${x(i)} cy=${y(v)} r=${i === at ? 5 : 4} fill=${q.color} stroke="var(--surface-card)" stroke-width="2" />`)}</g>`)}
      ${ends.map((e) => html`<text key=${e.q.name} x=${x(e.i) + 11} y=${e.y} class="end">${e.q.name}</text>`)}</svg>
    ${at !== null && html`<div class="tip" style=${x(at) > w / 2 ? `right:${w - x(at) + 12}px` : `left:${x(at) + 12}px`}><b>${labels[at]}</b>${series.map((q) => html`<span key=${q.name}><i style=${`background:${q.dash ? 'var(--text-muted)' : q.color}`}></i>${q.name}<em>${show(q.ys[at])}</em></span>`)}</div>`}</div>
    ${legend && html`<div class="legend">${series.map((q) => html`<span key=${q.name}><i style=${`background:${q.dash ? 'var(--text-muted)' : q.color}`}></i>${q.name}</span>`)}</div>`}`;
}
/** Columns for one person. The highest is labelled; pointing at one shows it at the top right instead of `total`. */
export function Columns({ title, total, labels, vals, show, max, color, onTitle }) {
  const [box, w] = useWidth(380), [at, setAt] = useState(null), H = 158, L = 48, T = 18, B = 22, n = labels.length, s = { top: max, ticks: [0, max / 2, max] }, slot = (w - L - 6) / n, bw = Math.min(24, slot * 0.64), y = (v) => T + (1 - Math.max(0, v) / s.top) * (H - T - B), best = vals.indexOf(Math.max(...vals)), every = Math.ceil(30 / slot);
  const move = (e) => { const r = box.current.getBoundingClientRect(), i = Math.floor((e.clientX - r.left - L) / slot); setAt(i >= 0 && i < n ? i : null); };
  return html`<div class="card small"><div class="cardrow">${onTitle ? html`<button type="button" class="namebtn" onClick=${onTitle}>${title}</button>` : html`<b>${title}</b>`}<small>${at === null ? total : html`${labels[at]}: <b>${show(vals[at])}</b>`}</small></div><div ref=${box} onPointerMove=${move} onPointerDown=${move} onPointerLeave=${() => setAt(null)}><svg class="mini-chart" width=${w} height=${H} role="img" aria-label=${`${title}: ${labels.map((l, i) => `${l} ${show(vals[i])}`).join(', ')}`}>
    ${s.ticks.map((v) => html`<g key=${v}><line x1=${L} x2=${w - 6} y1=${y(v)} y2=${y(v)} class=${v ? 'grid' : 'zero'} /><text x=${L - 7} y=${y(v) + 4} text-anchor="end">${show(v)}</text></g>`)}
    ${vals.map((v, i) => { const X = L + slot * i + (slot - bw) / 2, h = H - B - y(v), r = Math.min(4, h); return html`<g key=${labels[i]}>${h > 0 && html`<path d=${`M${X},${H - B}V${y(v) + r}Q${X},${y(v)} ${X + r},${y(v)}H${X + bw - r}Q${X + bw},${y(v)} ${X + bw},${y(v) + r}V${H - B}Z`} fill=${color} opacity=${at === null || at === i ? 1 : 0.45} />`}${i === best && v > 0 && html`<text x=${X + bw / 2} y=${y(v) - 5} text-anchor="middle" class="end">${show(v)}</text>`}${i % every === 0 && html`<text x=${L + slot * (i + 0.5)} y=${H - 5} text-anchor="middle">${labels[i]}</text>`}</g>`; })}</svg></div></div>`;
}
/** One whole split between people. */
export function Share({ title, note, parts, onPick }) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0); return html`<div class="card"><h3>${title}</h3><p class="note">${note}</p><div class="seg">${parts.filter((p) => p.value > 0).map((p) => { const f = p.value / total; return html`<span key=${p.name} style=${`flex:${f};background:${p.color}`} title=${`${p.name}: ${p.text}`}>${f > 0.07 ? `${Math.round(p.share * 100)}%` : ''}</span>`; })}</div><div class="legend">${parts.map((p) => html`<button type="button" key=${p.name} onClick=${() => onPick(p.name)}><i style=${`background:${p.color}`}></i>${p.name} <b>${p.text}</b></button>`)}</div></div>`;
}
