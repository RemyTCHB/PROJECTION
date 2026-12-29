// The small shared pieces every page uses.
import { html, useEffect, useLayoutEffect, useMemo, useRef, useState } from '../vendor/ui.js';
import { parseDate, parseMoney } from '../engine/rows.js';
import { addMonths, daysIn, lastDay } from '../engine/periods.js';
import { PALETTE, cleanHex, colorOf } from '../engine/colors.js';
import { store } from './data.js';
import { day as showDay, easternDay } from './format.js';

export { html };
const PATHS = {
  plus: 'M12 5v14M5 12h14', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', upload: 'M12 16V4M7 9l5-5 5 5M4 16v4h16v-4', download: 'M12 4v12M7 11l5 5 5-5M4 16v4h16v-4',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5', moon: 'M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z', settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6', users: 'M9 11a4 4 0 100-8 4 4 0 000 8M2 21c0-4 3-6 7-6s7 2 7 6M16 3.5a4 4 0 010 7M18 15c2.5.7 4 2.5 4 6',
  key: 'M14 10a4 4 0 10-3.5 4L13 16.5h3v3h4V16l-6-6z', history: 'M3 12a9 9 0 103-6.7M3 4v4h4M12 7v5l3 2', help: 'M12 21a9 9 0 100-18 9 9 0 000 18M9.5 9a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.5M12 17v.01', out: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9', check: 'M5 12l5 5L20 7', x: 'M6 6l12 12M18 6L6 18',
  phone: 'M7 2h10a2 2 0 012 2v16a2 2 0 01-2 2H7a2 2 0 01-2-2V4a2 2 0 012-2M12 18h.01', desktop: 'M4 3h16a2 2 0 012 2v10a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2M8 21h8M12 17v4',
  grip: 'M9 6v.01M15 6v.01M9 12v.01M15 12v.01M9 18v.01M15 18v.01', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', search: 'M11 18a7 7 0 100-14 7 7 0 000 14M16 16l5 5', save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6', undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 010 10h-3', calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5', chart: 'M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6', reset: 'M20 12a8 8 0 11-2.5-5.800M20 3v4h-4', sort: 'M7 4v16M4 17l3 3 3-3M14 6h7M14 11h5M14 16h3',
};
export const Icon = ({ name, size = 18 }) => html`<svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${PATHS[name]} /></svg>`;
/** A source or exit in its color (picked in Settings, or the suggestion). The text is darkened so any color stays readable. */
export const Chip = ({ kind = 'source', name }) => (name ? html`<span class="chip" style=${`--c:${colorOf(store.settings, kind, name)}`}>${name}</span>` : '—');
export const Btn = ({ icon, children, kind = '', cls = '', ...p }) => html`<button type="button" class=${`g-btn g-sm ${kind ? `g-${kind}` : ''} ${children ? '' : 'g-icon'} ${cls}`} ...${p}>${icon && html`<${Icon} name=${icon} />`}${children}</button>`;
export const Tabs = ({ options, value, onChange, label }) => html`<div class="g-tabs fade-x" role="group" aria-label=${label}>${options.map(([k, t]) => html`<button type="button" key=${k} aria-pressed=${String(k === value)} onClick=${() => onChange(k)}>${t}</button>`)}</div>`;
export const Choice = ({ label, options, value, onChange }) => html`<div class="ctl"><span class="lbl">${label}</span><${Tabs} ...${{ options, value, onChange, label }} /></div>`;
export const Pull = ({ label, options, value, onChange, title }) => html`<label class="ctl" title=${title}><span class="lbl">${label}</span><select value=${value} onChange=${(e) => onChange(e.target.value)}>${options.map(([k, t]) => html`<option key=${k} value=${k} selected=${k === value}>${t}</option>`)}</select></label>`;
export const Box = ({ kind = 'info', children }) => html`<div class=${`box ${kind}`}>${children}</div>`;
export const Note = ({ children }) => html`<p class="note">${children}</p>`;
export const Head = ({ n, title, note, children }) => html`<div class="head"><h2>${n && html`<span class="n">${n}</span>`}${title}</h2>${children}${note && html`<p class="note">${note}</p>`}</div>`;
export const Title = ({ a, b }) => html`<h1 class="title">${a} <span>${b}</span></h1>`;
export const Tiles = ({ items }) => html`<div class="tiles">${items.filter(Boolean).map((t) => html`<div class="tile" key=${t.label}><span class="lbl">${t.label}</span><b class=${t.cls || ''}>${t.value}</b><small>${t.sub}</small></div>`)}</div>`;
export const Pill = ({ children, kind = '' }) => html`<span class=${`pill ${kind}`}>${children}</span>`;
export const Empty = ({ children }) => html`<div class="empty">${children}</div>`;

/** cols: [{h, l (left), title, group}] or plain strings; rows: [{key, cls, cells}] or arrays. The first column is left and sticks. */
export function Table({ cols, rows, groups, cls = '', left = [0] }) {
  const cs = cols.map((c) => (typeof c === 'string' ? { h: c } : c)), over = (groups || []).flatMap(([t, n]) => Array(n).fill(t)), labelOf = (i) => [over[i], cs[i]?.h].filter(Boolean).join(' ');
  return html`<div class="tw"><table class=${`sheet ${cls}`}><thead>${groups && html`<tr class="groups">${groups.map(([t, n], i) => html`<th key=${i} colspan=${n}>${t}</th>`)}</tr>`}
    <tr>${cs.map((c, i) => html`<th key=${i} class=${left.includes(i) ? 'l' : ''} title=${c.title}>${c.h}</th>`)}</tr></thead>
    <tbody>${rows.map((r, n) => { const x = Array.isArray(r) ? { cells: r } : r; return html`<tr key=${x.key ?? n} class=${x.cls || ''} onClick=${x.onClick}>${x.cells.map((c, i) => html`<td key=${i} class=${left.includes(i) ? 'l' : ''} data-l=${labelOf(i)}>${c}</td>`)}</tr>`; })}</tbody></table></div>`;
}

export function Dialog({ title, onClose, children, wide = false, actions }) {
  const ref = useRef();
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.open && d.close(); }, []);
  return html`<dialog class=${`g-window ${wide ? 'wide' : ''}`} ref=${ref} aria-label=${title} onCancel=${(e) => { if (e.target === ref.current) { e.preventDefault(); onClose(); } }}>
    <div class="dlg-top"><h2>${title}</h2><${Btn} icon="x" title="Close" onClick=${onClose} /></div>${children}${actions && html`<div class="g-actions">${actions}</div>`}</dialog>`;
}

/** Text field with the names already in use to pick from. Anything can be typed. */
export function Pick({ value, onChange, options, id, kind, onKeyDown, onBlur, autoFocus, placeholder, invalid }) {
  const [open, setOpen] = useState(false), [at, setAt] = useState(-1), [typed, setTyped] = useState(false), box = useRef(), pop = useRef();
  const q = typed ? value.trim().toLowerCase() : '', shown = useMemo(() => options.filter((o) => o && (!q || o.toLowerCase().includes(q))).slice(0, 60), [options, q]);
  const show = open && shown.length > 0;
  useLayoutEffect(() => {
    const p = pop.current; if (!p) return undefined;
    const r = box.current.getBoundingClientRect(), below = innerHeight - r.bottom - 12, up = below < 180 && r.top > below, h = Math.min(260, up ? r.top - 12 : below);
    p.showPopover?.(); Object.assign(p.style, { left: `${Math.min(r.left, innerWidth - Math.max(r.width, 210) - 8)}px`, minWidth: `${Math.max(r.width, 210)}px`, maxHeight: `${h}px`, top: up ? 'auto' : `${r.bottom + 4}px`, bottom: up ? `${innerHeight - r.top + 4}px` : 'auto' });
    const away = (e) => { if (!p.contains(e.target)) setOpen(false); };
    addEventListener('scroll', away, true); return () => removeEventListener('scroll', away, true);
  }, [show]);
  const pick = (o) => { onChange(o, true); setOpen(false); setAt(-1); };
  const key = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); setAt((i) => Math.max(0, Math.min(shown.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))); return; }
    if (e.key === 'Enter' && show && at >= 0) { e.preventDefault(); e.stopPropagation(); pick(shown[at]); return; }
    if (e.key === 'Escape' && show) { e.preventDefault(); e.stopPropagation(); setOpen(false); return; }
    onKeyDown?.(e);
  };
  return html`<input ref=${box} id=${id} value=${value} placeholder=${placeholder} autocomplete="off" autoFocus=${autoFocus} class=${invalid ? 'g-invalid' : ''} role="combobox" aria-expanded=${String(show)}
      onFocus=${() => { setTyped(false); setOpen(true); }} onClick=${() => setOpen(true)} onInput=${(e) => { setTyped(true); setAt(-1); setOpen(true); onChange(e.target.value, false); }} onKeyDown=${key} onBlur=${(e) => { setOpen(false); onBlur?.(e); }} />
    ${show && html`<div class="g-pop pick" popover="manual" ref=${pop} role="listbox">${shown.map((o, i) => html`<button type="button" key=${o} class=${`g-item ${i === at ? 'at' : ''}`} role="option" aria-selected=${String(o === value)} onMouseDown=${(e) => { e.preventDefault(); pick(o); }}>${kind ? html`<${Chip} kind=${kind} name=${o} />` : o}</button>`)}</div>`}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** A date you type or pick from a glass calendar. value and onChange use text like 11/30/2026; onChange(text, picked). */
export function DateField({ value, onChange, id, invalid, onKeyDown, onBlur, autoFocus, monthEnd = false, disabled, label }) {
  const parsed = parseDate(value) || '', today = easternDay(Date.now()), [open, setOpen] = useState(false), [at, setAt] = useState(''), [years, setYears] = useState(false), box = useRef(), pop = useRef();
  const focus = at || (parsed || today).slice(0, 10), month = focus.slice(0, 7), first = new Date(`${month}-01T00:00:00Z`).getUTCDay(), n = daysIn(month), iso = (d) => `${month}-${String(d).padStart(2, '0')}`;
  const show = () => { if (!disabled) { setAt(''); setYears(false); setOpen(true); } }, hide = () => { setOpen(false); setAt(''); };
  const pick = (d) => { onChange(showDay(d), true); hide(); }, step = (days) => { const u = new Date(`${focus}T00:00:00Z`); u.setUTCDate(u.getUTCDate() + days); setAt(u.toISOString().slice(0, 10)); }, turn = (k) => { const m = addMonths(month, k); setAt(`${m}-${String(Math.min(Number(focus.slice(8)), daysIn(m))).padStart(2, '0')}`); };
  useLayoutEffect(() => {
    const p = pop.current; if (!p) return undefined;
    const r = box.current.getBoundingClientRect(), w = 300, h = 372, up = innerHeight - r.bottom < h + 12 && r.top > innerHeight - r.bottom;
    p.showPopover?.(); Object.assign(p.style, { width: `${w}px`, left: `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8))}px`, top: up ? 'auto' : `${Math.min(r.bottom + 6, innerHeight - h - 8)}px`, bottom: up ? `${innerHeight - r.top + 6}px` : 'auto' });
    const away = (e) => { if (!p.contains(e.target)) hide(); }; addEventListener('scroll', away, true); return () => removeEventListener('scroll', away, true);
  }, [open]);
  const key = (e) => {
    const move = { ArrowDown: 7, ArrowUp: -7, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (open && move && (at || e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); if (at) step(move); else setAt(focus); return; }
    if (open && (e.key === 'PageUp' || e.key === 'PageDown')) { e.preventDefault(); turn(e.key === 'PageUp' ? -1 : 1); return; }
    if (e.key === 'ArrowDown' && !open) { e.preventDefault(); show(); return; }
    if (open && e.key === 'Enter' && at) { e.preventDefault(); e.stopPropagation(); pick(at); return; }
    if (open && e.key === 'Escape' && at) { e.preventDefault(); e.stopPropagation(); hide(); return; }
    onKeyDown?.(e);
  };
  const hold = (e) => e.preventDefault();  // keeps the cursor in the field, so clicking the calendar never saves early
  return html`<span class="datefield"><input ref=${box} id=${id} value=${value} aria-label=${label} disabled=${disabled} autocomplete="off" inputmode="numeric" placeholder="MM/DD/YYYY" autoFocus=${autoFocus} class=${invalid ? 'g-invalid' : ''} aria-haspopup="dialog" aria-expanded=${String(open)}
      onFocus=${show} onClick=${show} onInput=${(e) => { setAt(''); onChange(e.target.value, false); }} onKeyDown=${key} onBlur=${(e) => { hide(); onBlur?.(e); }} /><${Icon} name="calendar" size=${16} />
    ${open && html`<div class="g-pop cal" popover="manual" ref=${pop} role="dialog" aria-label="Choose a date" onMouseDown=${hold}>
      <div class="calhead"><button type="button" class="calnav" tabindex="-1" aria-label="Month before" onClick=${() => turn(years ? -12 : -1)}>‹</button><button type="button" class="calmonth" tabindex="-1" onClick=${() => setYears(!years)}>${years ? month.slice(0, 4) : `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`}</button><button type="button" class="calnav" tabindex="-1" aria-label="Month after" onClick=${() => turn(years ? 12 : 1)}>›</button></div>
      ${years ? html`<div class="calmonths">${MONTHS.map((m, i) => html`<button type="button" tabindex="-1" key=${m} class=${Number(month.slice(5)) === i + 1 ? 'on' : ''} onClick=${() => { setAt(`${month.slice(0, 4)}-${String(i + 1).padStart(2, '0')}-01`); setYears(false); }}>${m.slice(0, 3)}</button>`)}</div>`
        : html`<div class="calgrid">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => html`<i key=${`h${i}`}>${d}</i>`)}${Array.from({ length: first }, (_, i) => html`<span key=${`b${i}`}></span>`)}${Array.from({ length: n }, (_, i) => i + 1).map((d) => html`<button type="button" tabindex="-1" key=${d} class=${`${iso(d) === parsed.slice(0, 10) ? 'on' : ''} ${iso(d) === today ? 'today' : ''} ${iso(d) === at ? 'at' : ''}`} aria-label=${`${MONTHS[Number(month.slice(5)) - 1]} ${d}`} onClick=${() => pick(iso(d))}>${d}</button>`)}</div>`}
      <div class="calfoot"><button type="button" tabindex="-1" class="link" onClick=${() => pick(today)}>Today</button>${monthEnd && html`<button type="button" tabindex="-1" class="link" onClick=${() => pick(lastDay(month))}>End Of Month</button>`}</div></div>`}</span>`;
}

/** A round swatch that opens the colors: pick one, type a code, or go back to the suggestion (onPick('')). */
export function ColorPick({ kind, name, onPick, disabled }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(''), box = useRef(), pop = useRef(), now = colorOf(store.settings, kind, name), hex = cleanHex(text), done = (v) => { setOpen(false); if (v !== now) onPick(v); };
  useLayoutEffect(() => {
    const p = pop.current; if (!p) return undefined; setText(now);
    const r = box.current.getBoundingClientRect(), w = 268, h = 262, up = innerHeight - r.bottom < h + 12 && r.top > innerHeight - r.bottom; p.showPopover?.(); Object.assign(p.style, { width: `${w}px`, left: `${Math.max(8, Math.min(r.left - 10, innerWidth - w - 8))}px`, top: up ? 'auto' : `${r.bottom + 6}px`, bottom: up ? `${innerHeight - r.top + 6}px` : 'auto' });
    const away = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !p.contains(e.target) && !box.current?.contains(e.target)) { if (e.type === 'keydown') e.stopPropagation(); setOpen(false); } }; addEventListener('pointerdown', away, true); addEventListener('scroll', away, true); addEventListener('keydown', away, true); return () => { removeEventListener('pointerdown', away, true); removeEventListener('scroll', away, true); removeEventListener('keydown', away, true); };
  }, [open]);
  return html`<button type="button" ref=${box} class="swatch" style=${`--c:${now}`} disabled=${disabled} title="Change color" aria-label=${`Color of ${name}`} onClick=${() => setOpen(!open)}></button>
    ${open && html`<div class="g-pop colors" popover="manual" ref=${pop} role="dialog" aria-label=${`Color of ${name}`}><div class="palette">${Object.entries(PALETTE).map(([n, v]) => html`<button type="button" key=${n} class=${`swatch big ${v === now ? 'on' : ''}`} style=${`--c:${v}`} title=${n} aria-label=${n} onClick=${() => done(v)}></button>`)}</div>
      <div class="hexrow"><span class="swatch big" style=${`--c:${hex || now}`}></span><input value=${text} aria-label="Color code" maxlength="7" onInput=${(e) => setText(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && hex) done(hex); }} /><${Btn} disabled=${!hex} onClick=${() => done(hex)}>Use<//></div><button type="button" class="link" onClick=${() => { setOpen(false); onPick(''); }}>Use The Suggested Color</button></div>`}`;
}

/** A number you type in a table: formatted until you click it. onEdit gets the number, or undefined when it's put back. */
export function NumCell({ value, edited, show, onEdit, disabled, label }) {
  const [text, setText] = useState(null), shown = edited !== undefined ? edited : value, bad = text !== null && [null, ''].includes(parseMoney(text)) && text.trim() !== '';
  const done = () => { if (text === null) return; const n = parseMoney(text); setText(null); if (typeof n === 'number') { if (shown == null || Math.abs(n - shown) > 0.004) onEdit(n); } };
  if (disabled) return show(shown);
  return html`<input class=${`numcell ${edited !== undefined ? 'edited' : ''} ${bad ? 'g-invalid' : ''}`} aria-label=${label} inputmode="decimal" value=${text ?? (shown == null ? '' : show(shown))} placeholder="—"
    onFocus=${(e) => { setText(shown == null ? '' : String(Math.round(shown * 100) / 100)); const t = e.target; requestAnimationFrame(() => t.select()); }} onInput=${(e) => setText(e.target.value)} onBlur=${done}
    onKeyDown=${(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { setText(null); const t = e.target; setTimeout(() => t.blur()); } }} />`;
}

/** Close something open when you click elsewhere or press Escape. */
export function useAway(open, close) { const ref = useRef(); useEffect(() => { if (!open) return undefined; const f = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) close(); }; addEventListener('pointerdown', f); addEventListener('keydown', f); return () => { removeEventListener('pointerdown', f); removeEventListener('keydown', f); }; }, [open]); return ref; }
/** Drag rows up and down (or use the arrows). items: [[key, label]]; onMove(from, to). */
export function SortList({ items, onMove }) {
  const [drag, setDrag] = useState(null), list = useRef();
  const start = (i) => (e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ from: i, to: i }); };
  const move = (e) => { if (!drag) return; const rows = [...list.current.children], to = rows.findIndex((r) => e.clientY < r.getBoundingClientRect().bottom); setDrag({ ...drag, to: to < 0 ? rows.length - 1 : to }); };
  const drop = () => { if (drag && drag.from !== drag.to) onMove(drag.from, drag.to); setDrag(null); };
  return html`<ul class="sortlist" ref=${list}>${items.map(([k, t], i) => html`<li key=${k} class=${drag ? `${i === drag.from ? 'moving' : ''} ${i === drag.to && drag.to !== drag.from ? (drag.to > drag.from ? 'after' : 'before') : ''}` : ''}>
    <span class="grip" onPointerDown=${start(i)} onPointerMove=${move} onPointerUp=${drop} onPointerCancel=${() => setDrag(null)}><${Icon} name="grip" /></span><span class="t">${t}</span>
    <${Btn} icon="up" title="Move up" disabled=${!i} onClick=${() => onMove(i, i - 1)} /><${Btn} icon="down" title="Move down" disabled=${i === items.length - 1} onClick=${() => onMove(i, i + 1)} /></li>`)}</ul>`;
}
export const moved = (xs, i, j) => { const out = [...xs], [x] = out.splice(i, 1); out.splice(j, 0, x); return out; };
export const toast = (t, o) => window.Glass?.toast(t, o);
export const ask = (o) => (window.Glass ? window.Glass.confirm(o) : Promise.resolve(false));
export function downloadFile(name, text, type = 'application/json') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }
export function useSaved(key, first) { const [v, set] = useState(() => { try { return JSON.parse(localStorage.getItem(key)) ?? first; } catch { return first; } }); return [v, (x) => { set(x); try { localStorage.setItem(key, JSON.stringify(x)); } catch { /* no storage */ } }]; }
