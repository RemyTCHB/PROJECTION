// Projections: build a quarter on its projection base. Table edits are collected and applied together; Save makes a
// new version everyone sees. Unsaved work stays in `drafts` while the page is open, one per quarter.
import { BLOCK_LABELS, FOLLOW_UP, KNOWN_EXITS } from '../engine/config.js';
import { bySource, inMonths, marketingNames, ratio, sum, uniq } from '../engine/core.js';
import { elapsedDays, monthLabel, monthOf, periodOf, quarterOptions } from '../engine/periods.js';
import * as pl from '../engine/plan.js';
import { actualRoas, allExits, costPace, dailyPace, dealList, projectedRoas, quarterView, reconcile } from '../engine/quarter.js';
import { profitPlans } from '../engine/targets.js';
import { useEffect, useMemo, useState } from '../vendor/ui.js';
import { api, dataset, fetchDocs, store, useStore } from './data.js';
import { Box, Btn, Choice, Dialog, Head, Note, NumCell, Pick, Pill, Pull, SortList, Table, Tiles, Title, ask, html, toast } from './ui.js';
import { day, money, num, pct, plural, stamp, times } from './format.js';

const drafts = {};  // quarter -> {p, base (the version it started from), dirty}
export const hasUnsaved = () => Object.values(drafts).some((d) => d.dirty);
const SET_BY = { spend: 'Spend', revenue: 'Revenue', deals: 'Deals', exits: 'Exit Rows', manual: 'Manual' };
const KIND = { marketing: 'Marketing', no_cost: 'No Spend', follow_up: 'Follow Up' };
const deals1 = (v) => num(v, Number.isInteger(v) ? 0 : 1);

/** The working copy of a quarter: the saved version, or a new quarter filled from its base (or its own actuals). */
function start(qid, period, ds, st) {
  const saved = store.projections[qid], finished = period.end < ds.today; let d = drafts[qid];
  if (!d || (!d.dirty && (d.base !== (saved?.version || 0) || (!saved && d.on !== ds)))) {
    d = { p: saved ? pl.normalize(JSON.parse(saved.payload)) : pl.newProjection(qid, st), base: saved?.version || 0, dirty: false, on: ds, note: '' };
    if (!pl.hasNumbers(d.p)) { const fresh = finished ? pl.prefillActuals(ds, period, st, d.p) : pl.prefill(ds, period, st, d.p); if (pl.hasNumbers(fresh)) d.p = fresh; }
    const fixed = pl.relink(d.p, pl.backbone(ds, d.p, period)); if (saved && fixed.length) { d.dirty = true; d.fixed = fixed; }
    drafts[qid] = d;
  }
  return d;
}

function DealsDialog({ ds, p, bb, shown, exit, onClose }) {
  const [when, setWhen] = useState('actual'), [ex, setEx] = useState(exit || ''), [src, setSrc] = useState('');
  const months = when === 'actual' ? shown.months.filter((m) => m <= monthOf(ds.today)) : bb.months, rows = dealList(ds, months, p, ex || null, src || null), total = sum(rows, (r) => r.revenue);
  return html`<${Dialog} title="Deals" wide onClose=${onClose}><div class="ctls"><${Choice} label="Deals From" options=${[['actual', 'Actual'], ['base', 'Projection Base']]} value=${when} onChange=${setWhen} />
      <${Pull} label="Exit Strategy" options=${[['', 'All'], ...allExits(KNOWN_EXITS, ds.revenues.map((r) => r.exit)).map((e) => [e, e])]} value=${ex} onChange=${setEx} />
      <${Pull} label="Source" options=${[['', 'All'], ...[...p.marketing.map((c) => c.source), FOLLOW_UP].map((e) => [e, e])]} value=${src} onChange=${setSrc} /></div>
    <${Note}>${when === 'actual' ? `Actual · ${shown.label} to date` : `Projection Base · ${bb.label}`} · <b>${plural(rows.length, 'deal')}</b> · revenue ${money(total)}${rows.length ? ` · avg ${money(total / rows.length)}` : ''}<//>
    ${rows.length ? html`<${Table} left=${[0, 1, 2, 3, 5, 6, 7, 8, 9]} cols=${['Date Closed', 'Address', 'Source', 'Exit Strategy', 'Revenue', 'ACQ', 'FUS', 'DISPO', 'DISPO LM', 'AGENT']} rows=${rows.map((r) => ({ key: r.id, cells: [day(r.date), r.address, r.source, r.exit, money(r.revenue), r.acq, r.fus, r.dispo, r.dispo_lm, r.agent] }))} />` : html`<p>No deals for this choice.</p>`}<//>`;
}
function RoasDialog({ ds, p, rows, view, scale, shown, base, bb, st, onClose }) {
  const pr = projectedRoas(p, rows), ac = view.costMonths.length ? actualRoas(ds, p, view.costMonths, st) : null, x = (v) => (v ? money(v * scale) : '—');
  const joined = (P, A, key) => uniq([...P, ...A].map(key)).map((k) => { const a = P.find((r) => key(r) === k), b = A.find((r) => key(r) === k), r = a || b; return { key: k, cells: [r.source, ...(r.exit ? [r.exit] : []), x(a?.spend), a ? money(a.revenue * scale) : '—', times(a?.roas), money(b?.spend), money(b?.revenue), times(b?.roas)] }; });
  const cols = ['Spend', 'Revenue', 'ROAS', 'Spend', 'Revenue', 'ROAS'];
  return html`<${Dialog} title="ROAS Breakdown" wide onClose=${onClose}><${Note}>ROAS = revenue ÷ marketing spend. Projected = ${shown.label}. ${ac ? `Actual = ${view.costsLabel}, with revenue from the same months.` : 'No cost month has posted yet, so there is no actual ROAS.'} Per exit, a source's spend is shared by deals.<//>
    <${Table} cols=${['Overall', 'Spend', 'Revenue', 'ROAS']} rows=${[['Projected', money(pr.spend * scale), money(pr.revenue * scale), times(pr.roas)], ['Actual', money(ac?.spend), money(ac?.revenue), times(ac?.roas)], [`Projection Base (${bb.label})`, money(base.marketing), money(base.revenue), times(ratio(base.revenue, base.marketing))]]} />
    <h3>By Source</h3><${Table} groups=${[['', 1], ['Projected', 3], ['Actual', 3]]} cols=${['Source', ...cols]} rows=${joined(pr.sources, ac?.sources || [], (r) => r.source)} />
    <h3>By Exit Strategy</h3><${Table} left=${[0, 1]} groups=${[['', 2], ['Projected', 3], ['Actual', 3]]} cols=${['Source', 'Exit', ...cols]} rows=${joined(pr.exits, ac?.exits || [], (r) => `${r.source}|${r.exit}`)} /><//>`;
}
function Versions({ qid, onOpen, onClose }) {
  const [list, set] = useState(null);
  useEffect(() => { fetchDocs(`projections/${qid}/versions`, 'version', 100).then(set, () => set([])); }, [qid]);
  return html`<${Dialog} title="Saved Versions" wide onClose=${onClose}>${!list ? html`<p>Loading…</p>` : !list.length ? html`<p>Nothing saved for this quarter yet.</p>` : html`<${Note}>Opening a version loads it as your working copy. Save to make it the current one; nothing is ever overwritten.<//><${Table} left=${[0, 1, 2, 3]} cols=${['Version', 'Saved', 'By', 'Note', '']} rows=${list.map((v) => [`#${v.version}`, stamp(v.at), v.name || v.by, v.note, html`<${Btn} onClick=${() => onOpen(v)}>Open<//>`])} />`}<//>`;
}
function AddDialog({ title, onClose, onAdd, children, disabled }) { return html`<${Dialog} title=${title} onClose=${onClose} actions=${html`<${Btn} onClick=${onClose}>Cancel<//><${Btn} kind="indigo" disabled=${disabled} onClick=${onAdd}>Add<//>`}>${children}<//>`; }
function AddSource({ ds, st, p, onClose, onAdd }) {
  const [name, set] = useState(''), on = new Set([...p.marketing, ...p.non_marketing].map((c) => c.source));
  const options = uniq([...marketingNames(ds, st), ...ds.revenues.map((r) => r.source), ...ds.leads.map((r) => r.source)]).filter((s) => s && !on.has(s)).sort();
  return html`<${AddDialog} title="Add Source" onClose=${onClose} disabled=${!name.trim() || on.has(name.trim())} onAdd=${() => onAdd(name.trim())}><label class="ctl full"><span class="lbl">Source</span><${Pick} value=${name} onChange=${set} options=${options} /></label><${Note}>Must match the source's name exactly to pick up actuals.<//><//>`;
}
function AddExit({ p, onClose, onAdd }) {
  const srcs = [...p.marketing.map((c) => c.source), FOLLOW_UP], [s, setS] = useState(srcs[0]), [e, setE] = useState(KNOWN_EXITS[0]);
  return html`<${AddDialog} title="Add Exit Row" onClose=${onClose} onAdd=${() => onAdd(s, e)}><div class="ctls"><${Pull} label="Source" options=${srcs.map((x) => [x, x])} value=${s} onChange=${setS} /><${Pull} label="Exit Strategy" options=${KNOWN_EXITS.map((x) => [x, x])} value=${e} onChange=${setE} /></div><//>`;
}
function ProfitTarget({ ds, p, bb, st, canEdit, setTarget, use, label }) {
  const plans = p.profit_target != null && bb.months.length ? profitPlans(ds, p, bb.months, st, p.profit_target) : null, about = [`Cheapest cost per deal first, up to ${st.scale_cap}× each source's best quarter.`, 'Your current main-revenue deals, all scaled by one factor.'];
  return html`<details class="card fold"><summary>Work Back From A Profit Target</summary><div class="ctls"><label class="ctl"><span class="lbl">Target Profit For ${label}</span><${NumCell} value=${p.profit_target} show=${(v) => (v == null ? '—' : money(v))} disabled=${!canEdit} onEdit=${setTarget} label="Target profit" /></label></div>
    ${!plans ? html`<${Note}>${p.profit_target == null ? 'Type the profit you want. Non-marketing costs, Follow Up, Fix & Flip and Buy & Hold stay as projected; the plans work out the marketing deals and spend needed.' : "No projection base before this quarter, so the plans can't be worked out."}<//>` : html`<${Note}>Fixed costs ${money(plans.fixedCosts)} · fixed revenue ${money(plans.fixedRevenue)} · marketing sources must bring <b>${money(plans.needed)}</b> after their own spend.<//>
      <div class="two">${plans.plans.map((x, i) => html`<div key=${i}><h3>Plan ${x.name}${x.k != null ? ` · ×${x.k.toFixed(2)}` : ''}</h3><${Note}>${about[i]}<//><${Table} cols=${['Source', 'Deals', 'Spend', 'Brings In']} rows=${[...x.lines.map((l) => [html`${l.source} ${l.over && html`<${Pill} kind="warn">Over Cap<//>`}`, num(l.deals, 1), money(l.budget), money(l.contribution)]), { cls: 'tot', cells: ['Plan Total', '', money(x.budget), money(x.achieved)] }]} />
        ${x.shortfall > 0.5 && html`<${Box} kind="bad">Short of target by ${money(x.shortfall)}: the usable sources hit their caps.<//>`}${canEdit && x.lines.length > 0 && html`<${Btn} onClick=${() => use(x)}>Use Plan ${x.name[0]}<//>`}</div>`)}</div>`}</details>`;
}

export function Projections() {
  const s = useStore(), ds = dataset(), st = s.settings, canEdit = s.perms.projections === 'edit', [, redraw] = useState(0);
  const options = useMemo(() => quarterOptions(ds.start, ds.today), [ds.start, ds.today]), current = periodOf(monthOf(ds.today), 'quarter').key;
  const [picked, setPicked] = useState(null), qid = picked || (options.some((o) => o.key === current) ? current : options.at(-1).key), period = options.find((o) => o.key === qid) || options.at(-1);
  const [showing, setShow] = useState('quarter'), show = period.months.includes(showing) ? showing : 'quarter', [win, setWin] = useState(null), [busy, setBusy] = useState(false);
  const [edits, setEdits] = useState({ sources: {}, exits: {}, costs: {} }), nEdits = sum(Object.values(edits), (e) => Object.keys(e).length);
  const saved = s.projections[qid], d = start(qid, period, ds, st), p = d.p, finished = period.end < ds.today;
  const bb = useMemo(() => pl.backbone(ds, p, period), [ds, p, qid, p.lookback, p.lookback_from, p.lookback_to, p.marketing.length, p.revenue.length]);
  const clearEdits = () => setEdits({ sources: {}, exits: {}, costs: {} });
  const put = (next, dirty = true) => { d.p = next; d.dirty = dirty; clearEdits(); redraw((n) => n + 1); };
  /** Change a copy of the working projection, then keep its costs in step. */
  const change = (f) => { const next = pl.clone(p), b = pl.backbone(ds, next, period); f(next, b); pl.syncCosts(next, pl.backbone(ds, next, period)); put(next); };
  const edit = (table, key, more) => setEdits((e) => ({ ...e, [table]: { ...e[table], [key]: { ...e[table][key], ...more } } }));
  const leave = async (f) => { if (!nEdits || await ask({ title: 'Leave Without Applying?', text: `${plural(nEdits, 'row')} edited but not applied yet. Those edits will be dropped.`, ok: 'Drop Edits' })) { clearEdits(); f(); } };

  const whole = show === 'quarter', editing = canEdit && whole, scale = whole ? 1 : 1 / 3, shown = whole ? period : periodOf(show, 'month');
  const rows = pl.sourceRows(p, bb), tot = pl.totals(p, rows), view = useMemo(() => quarterView(ds, whole ? p : pl.scaleProjection(p, 1 / 3), shown, st), [ds, p, show, qid, st, p.revenue.length, p.marketing.length]);
  const q = bb.quarters || 1, bR = inMonths(ds.revenues, bb.months), bC = inMonths(ds.costs, bb.months), mkt = marketingNames(ds, st), per = (v) => (v / q) * scale;
  const base = { revenue: per(sum(bR, (r) => r.revenue)), cost: per(sum(bC, (r) => r.cost)), deals: per(bR.length), marketing: per(sum(bC.filter((c) => mkt.has(c.source)), (c) => c.cost)) }; base.profit = base.revenue - base.cost;
  const inProgress = shown.start <= ds.today && ds.today <= shown.end, pRev = tot.revenue * scale, pCost = tot.cost * scale, pProfit = tot.profit * scale, hasCosts = view.costMonths.length > 0;
  const pRoas = ratio(tot.revenue, tot.marketing), bRoas = ratio(base.revenue, base.marketing), aRoas = hasCosts ? ratio(view.a_revenue_cost_months, view.a_marketing) : null;

  const save = async (force = false) => {
    setBusy(true);
    try { const r = await api('projection', { action: 'save', payload: p, note: d.note, base: d.base, force }); drafts[qid] = { ...d, base: r.version, dirty: false, note: '', fixed: null }; toast(`Saved version #${r.version}`); redraw((n) => n + 1); } catch (e) {
      if (e.status === 409 && await ask({ title: 'Someone Else Saved First', text: `${e.message} Save yours as a new version on top? Theirs stays under Saved Versions.`, ok: 'Save Mine On Top' })) { setBusy(false); await save(true); return; }
      if (e.status !== 409) toast(e.message);
    }
    setBusy(false);
  };
  const apply = () => { change((next, b) => { const noHistory = new Set(rows.filter((r) => r.kind !== 'follow_up' && r.unit.avg == null).map((r) => r.source)); const exits = edits.exits, lines = next.revenue.slice(); pl.applySources(next, b, edits.sources, noHistory);
    // exit edits name the row they were typed on, which may have moved when its source changed
    const mapped = {}; for (const [i, ch] of Object.entries(exits)) { const at = next.revenue.indexOf(lines[i]); if (at >= 0) mapped[at] = ch; } pl.applyExits(next, b, mapped);
    for (const [i, ch] of Object.entries(edits.costs)) next.non_marketing[i].p_cost = ch.cost; }); };
  const discard = () => { delete drafts[qid]; clearEdits(); redraw((n) => n + 1); };
  const reset = async () => { if (await ask({ title: finished ? 'Reset To Actuals?' : 'Reset To Projection Base?', text: `Every number starts again from ${finished ? `${period.label}'s own actuals` : `the ${bb.label} actuals`}. Nothing changes for others until you save.`, ok: 'Reset' })) put((finished ? pl.prefillActuals : pl.prefill)(ds, period, st, p)); };

  const active = uniq(st.active_sources), on = p.marketing.map((c) => c.source), missing = active.filter((a) => !on.includes(a)), extra = on.filter((x) => !active.includes(x));
  const forecast = inProgress ? [dailyPace(shown, ds.today, pRev, view.a_revenue), costPace(shown, view.costMonths, pCost, view.a_cost)] : null, gap = view.a_profit - pProfit;
  const tiles = [
    { label: 'Projected Profit', value: money(pProfit), sub: html`Revenue ${money(pRev)} − cost ${money(pCost)}<br />Margin ${pct(ratio(pProfit, pRev))} · ${deals1(tot.deals * scale)} deals` },
    { label: 'ROAS · Projected', value: times(pRoas), sub: html`Base ${times(bRoas)} · actual ${times(aRoas)}<br /><button type="button" class="link" onClick=${() => setWin({ k: 'roas' })}>View ROAS Breakdown</button>` },
    { label: `Projection Base · ${bb.label}`, value: money(base.profit), sub: html`Revenue ${money(base.revenue)} − cost ${money(base.cost)}<br />${deals1(base.deals)} deals${bb.quarters > 1 ? ' (per quarter)' : ''}` },
    forecast ? { label: `Revenue So Far · ${forecast[0].basis}`, value: money(view.a_revenue), sub: html`Expected by today ${money(forecast[0].expected)} (${pct(forecast[0].pace)} of pace)<span class="meter"><i style=${`width:${Math.min(100, (ratio(view.a_revenue, pRev) || 0) * 100)}%`}></i><b style=${`left:${Math.min(100, (ratio(forecast[0].expected, pRev) || 0) * 100)}%`}></b></span>` }
      : { label: 'Actual Profit', value: hasCosts ? money(view.a_profit) : '—', sub: `Revenue ${money(view.a_revenue_cost_months)} − cost ${money(view.a_cost)} · ${view.costsLabel}` },
    forecast ? { label: `End-Of-${whole ? 'Quarter' : 'Month'} Forecast`, value: money(forecast[0].forecast - forecast[1].forecast), sub: `Revenue at the current pace ${money(forecast[0].forecast)} − cost ${money(forecast[1].forecast)} (${forecast[1].basis})` }
      : { label: 'Actual Vs Projected', value: !hasCosts ? '—' : Math.abs(gap) < 0.5 ? '$0' : `${gap > 0 ? '▲' : '▼'} ${money(gap)}`, cls: !hasCosts || Math.abs(gap) < 0.5 ? '' : gap > 0 ? 'good' : 'bad', sub: `Revenue ${money(view.a_revenue - pRev)} · cost ${money(view.a_cost - pCost)}` }];

  // ---------- table 1: sources
  const actualOf = (src) => { const lines = view.revenue.filter((x) => x.source === src); return [view.costs.find((c) => c.source === src)?.a_cost || 0, sum(lines, (x) => x.a_deals), sum(lines, (x) => x.a_revenue)]; };
  const unplaced = rows.some((r) => r.unallocated != null && Math.abs(r.unallocated) >= 0.5), times1 = (v) => (v == null ? null : v * scale);
  const sourceTable = html`<${Table} cls="edit" left=${[0]} groups=${[['', 1], ['Projected', unplaced ? 7 : 6], ['Projection Base', 6], ['Actual', 4], ['', editing ? 3 : 2]]}
    cols=${['Source', { h: 'Manual', title: 'Type Spend, Revenue and Deals each on their own (for sources with no history)' }, 'Spend', 'Revenue', 'Deals', 'ROAS', { h: 'Set By', title: 'The number you typed for this source' }, ...(unplaced ? ['No Exit Row'] : []), 'Spend', 'Deals', 'Revenue', 'ROAS', 'Cost / Deal', 'Avg Deal', 'Spend', 'Deals', 'Revenue', 'ROAS', 'Type', 'Notes', ...(editing ? [''] : [])]}
    rows=${rows.map((r) => {
      const e = edits.sources[r.source] || {}, fu = r.kind === 'follow_up', [aS, aD, aR] = actualOf(r.source), u = r.unit, cell = (k, show1, v) => html`<${NumCell} label=${`${r.source} ${k}`} value=${times1(v)} edited=${e[k]} show=${show1} disabled=${!editing} onEdit=${(n) => edit('sources', r.source, { [k]: n })} />`;
      return { key: r.source, cls: e.remove ? 'gone' : '', cells: [r.source, fu ? '' : html`<input type="checkbox" aria-label=${`${r.source} manual`} disabled=${!editing} checked=${e.manual ?? r.driver.kind === 'manual'} onChange=${(x) => edit('sources', r.source, { manual: x.target.checked })} />`,
        fu ? '—' : cell('spend', money, r.spend), cell('revenue', money, r.revenue), cell('deals', deals1, r.deals), times(fu ? null : ratio(r.revenue, r.spend)), r.driver.typed || r.driver.kind === 'exits' ? SET_BY[r.driver.kind] : 'Projection Base',
        ...(unplaced ? [r.unallocated == null ? '—' : num(r.unallocated * scale, 0)] : []), money(u.cost * scale), deals1(u.deals * scale), money(u.revenue * scale), times(ratio(u.revenue, u.cost)), money(u.cpd), money(u.avg),
        money(aS), num(aD), money(aR), times(ratio(aR, aS)), KIND[r.kind], html`<span class="notes">${r.notes.join(' · ')}</span>`,
        ...(editing ? [fu ? '' : html`<${Btn} icon=${e.remove ? 'undo' : 'trash'} title=${e.remove ? 'Keep' : 'Remove From This Quarter'} onClick=${() => edit('sources', r.source, { remove: !e.remove })} />`] : [])] };
    })} />`;

  // ---------- table 2: exit rows
  const actualRev = new Map(view.revenue.filter((x) => x.kind !== 'unprojected').map((x) => [`${x.source}|${x.exit}`, x])), loose = view.revenue.filter((x) => x.kind === 'unprojected');
  const cpdOf = (src) => { const x = p.drivers[src]; return x?.kind === 'manual' && x.deals ? x.spend / x.deals : rows.find((r) => r.source === src)?.unit.cpd; };
  const exitTable = html`<${Table} cls="edit" left=${[0, 1]} groups=${[['', 2], ['Projected', 4], ['Projection Base', 2], ['Actual', 2], ['', editing ? 2 : 1]]} cols=${['Source', 'Exit', 'Deals', 'Avg Deal', 'Revenue', 'ROAS', 'Deals', 'Avg Deal', 'Deals', 'Revenue', 'Block', ...(editing ? [''] : [])]}
    rows=${p.revenue.map((r, i) => {
      const e = edits.exits[i] || {}, [bD, bA] = bb.units[r.source]?.exits[r.exit] || [0, null], a = actualRev.get(`${r.source}|${r.exit}`), cpd = cpdOf(r.source), cell = (k, show1, v) => html`<${NumCell} label=${`${r.source} ${r.exit} ${k}`} value=${v} edited=${e[k]} show=${show1} disabled=${!editing} onEdit=${(n) => edit('exits', i, { [k]: n })} />`;
      return { key: `${r.source}|${r.exit}`, cls: `${e.remove ? 'gone' : ''} ${i && p.revenue[i - 1].source !== r.source ? 'gap' : ''}`, cells: [r.source, r.exit, cell('deals', deals1, r.p_deals * scale), cell('avg', money, r.p_avg), cell('revenue', money, pl.revenueOf(r) * scale), times(cpd ? ratio(r.p_avg * r.p_deals, r.p_deals * cpd) : null), deals1(bD * scale), money(bA), num(a?.a_deals || 0), money(a?.a_revenue || 0), BLOCK_LABELS[r.block],
        ...(editing ? [html`<${Btn} icon=${e.remove ? 'undo' : 'trash'} title=${e.remove ? 'Keep' : 'Remove Row'} onClick=${() => edit('exits', i, { remove: !e.remove })} />`] : [])] };
    })} />`;
  const fuActual = {}; for (const x of view.revenue) if (x.source === FOLLOW_UP) for (const [k, [n, r]] of Object.entries(x.contributors)) { const c = (fuActual[k] ||= [0, 0]); c[0] += n; c[1] += r; }
  const named = pl.projectedSources(p), fuBase = bySource({ costs: [], leads: [], kpis: [], revenues: bR.filter((r) => !named.has(r.source)) }, bb.months), fuNames = uniq([...Object.keys(fuActual), ...fuBase.keys()]).sort();

  // ---------- table 4: totals
  const exitsAll = allExits(KNOWN_EXITS, p.revenue.map((r) => r.exit), view.revenue.map((r) => r.exit), bR.map((r) => r.exit)), ex = new Set(st.pct_base_excluded_exits);
  const lines = exitsAll.map((e) => ({ label: `Revenue · ${e}`, exit: e, b: per(sum(bR.filter((r) => r.exit === e), (r) => r.revenue)), p: sum(p.revenue.filter((r) => r.exit === e), pl.revenueOf) * scale, a: sum(view.revenue.filter((r) => r.exit === e), (r) => r.a_revenue), up: true })).filter((x) => x.b || x.p || x.a || KNOWN_EXITS.includes(x.exit));
  if (Math.abs(tot.not_placed) >= 0.5) lines.push({ label: 'Revenue · No Exit Row Yet', b: 0, p: tot.not_placed * scale, a: 0, up: true });
  const nonA = view.a_cost - view.a_marketing;
  lines.push({ label: 'Revenue', b: base.revenue, p: pRev, a: view.a_revenue, up: true, cls: 'sub' }, { label: 'Marketing Cost', b: base.marketing, p: tot.marketing * scale, a: view.a_marketing }, { label: 'Non-Marketing Cost', b: base.cost - base.marketing, p: tot.non_marketing * scale, a: nonA }, { label: 'Cost', b: base.cost, p: pCost, a: view.a_cost, cls: 'sub' }, { label: 'Profit', b: base.profit, p: pProfit, a: hasCosts ? view.a_profit : null, up: true, profit: true, cls: 'tot' });
  const revShare = elapsedDays(shown, ds.today) / shown.days, costShare = view.costMonths.length / shown.months.length;
  const diff = (x) => { if (x.a == null) return '—'; const want = inProgress ? x.p * (x.up && !x.profit ? revShare : costShare) : x.p, v = x.up ? x.a - want : want - x.a; return Math.abs(v) < 0.5 ? '$0' : html`<span class=${v > 0 ? 'good' : 'bad'}>${v > 0 ? '▲' : '▼'} ${money(Math.abs(v))}</span>`; };
  const pBase = (sum(p.revenue.filter((r) => !ex.has(r.exit)), pl.revenueOf) + tot.not_placed) * scale, bBase = per(sum(bR.filter((r) => !ex.has(r.exit)), (r) => r.revenue)), rec = reconcile(ds, view);
  const totals = html`<${Table} cols=${['', `Projection Base (${bb.label})`, 'Projected', 'Actual', inProgress ? 'Vs Pace By Today' : 'Difference']} rows=${[...lines.map((x) => ({ cls: x.cls || '', cells: [x.exit ? html`<button type="button" class="link" onClick=${() => setWin({ k: 'deals', exit: x.exit })}>${x.label}</button>` : x.label, money(x.b), money(x.p), money(x.a), diff(x)] })),
    ['ROAS (Revenue ÷ Marketing Cost)', times(bRoas), times(pRoas), times(aRoas), ''], [`Cost % (of revenue excl. ${[...ex].sort().join(', ') || 'nothing'})`, pct(ratio(base.cost, bBase)), pct(ratio(pCost, pBase)), pct(view.a_pct), '']]} />`;

  const close = () => setWin(null), newer = saved && saved.version > d.base && d.dirty;
  const status = finished ? 'Complete: actuals are final.' : period.start <= ds.today ? `In progress: revenue to ${day(ds.today)}, costs post at month end.` : 'Future quarter.';
  return html`<${Title} a="Quarter" b="Projections" />
    <div class="ctls"><${Choice} label="Quarter" value=${qid} onChange=${(k) => leave(() => setPicked(k))} options=${options.map((o) => [o.key, `${o.label.replace(' 20', " '")}${o.key === current ? ' · Live' : o.end < ds.today ? '' : ' · Next'}`])} />
      <${Choice} label="Show" value=${show} onChange=${(k) => leave(() => setShow(k))} options=${[['quarter', 'Whole Quarter'], ...period.months.map((m) => [m, monthLabel(m).slice(0, 3)])]} />
      ${editing ? html`<${Choice} label="Projection Base (Actuals It Is Built On)" value=${p.lookback} onChange=${(k) => leave(() => change((n) => { n.lookback = k; if (k === 'custom') { n.lookback_from ||= bb.longer[0] || null; n.lookback_to ||= bb.longer.at(-1) || null; } }))} options=${[['last_quarter', 'Last Quarter'], ['last_2_quarters', 'Last 2 Quarters'], ['all', 'All Since Start'], ['custom', 'Custom']]} />` : ''}
      ${editing && p.lookback === 'custom' && bb.longer.length ? html`<${Pull} label="From" value=${p.lookback_from} options=${bb.longer.map((m) => [m, monthLabel(m)])} onChange=${(m) => change((n) => { n.lookback_from = m; if (n.lookback_to < m) n.lookback_to = m; })} /><${Pull} label="To" value=${p.lookback_to} options=${bb.longer.map((m) => [m, monthLabel(m)])} onChange=${(m) => change((n) => { n.lookback_to = m; if (n.lookback_from > m) n.lookback_from = m; })} />` : ''}</div>
    <${Note}>${status} Projection base: <b>${bb.label}</b> actuals${bb.quarters > 1 ? ' per quarter' : ''} · ${saved ? `Version #${d.base || saved.version}, saved ${stamp(saved.at)} by ${saved.name || saved.by}` : 'Not saved yet'}${d.dirty ? html` · <b class="bad">Unsaved Changes</b>` : ''}<//>
    ${newer && html`<${Box} kind="warn">${saved.name || 'Someone else'} saved version #${saved.version} while you were working. Your changes are still here. <button type="button" class="link" onClick=${discard}>Drop Mine And Open Theirs</button><//>`}
    ${d.fixed && html`<${Box}>Exit rows were put back in step with their sources (${d.fixed.join(', ')}). Save to keep it.<//>`}
    ${!saved && whole && html`<${Box} kind=${bb.months.length || finished ? 'info' : 'warn'}>${finished ? `${period.label} is finished, so it starts as a copy of its own actuals. Change any number back to what was projected, then Save.` : bb.months.length ? `Filled with the ${bb.label} actuals. Change what you plan to do differently, then Save.` : "No complete months before this quarter, so there's no projection base: type every number yourself."}<//>`}
    ${editing && !finished && !pl.isEmpty(p) && (missing.length || extra.length) ? html`<${Box} kind="warn">This quarter doesn't match your active source list (Settings).${missing.length ? html` <b>Missing here:</b> ${missing.join(', ')}.` : ''}${extra.length ? html` <b>Not on the active list:</b> ${extra.join(', ')}.` : ''}<div class="row">${missing.length > 0 && html`<${Btn} icon="plus" onClick=${() => change((n) => pl.addActiveSources(n, ds, period, st))}>Add Missing Sources<//>`}<${Btn} icon="reset" disabled=${!bb.months.length} onClick=${reset}>Rebuild From Projection Base<//></div><//>` : ''}
    ${canEdit && html`<div class="actions"><${Btn} kind="primary" icon="save" disabled=${(!d.dirty && saved) || nEdits > 0 || busy} title=${nEdits ? 'Apply or cancel your table edits first' : undefined} onClick=${() => save()}>Save<//><${Btn} icon="undo" disabled=${!d.dirty} onClick=${discard}>Discard<//><${Btn} icon="reset" disabled=${!finished && !bb.months.length} onClick=${reset}>${finished ? 'Reset To Actuals' : 'Reset To Projection Base'}<//><${Btn} icon="history" onClick=${() => setWin({ k: 'versions' })}>Saved Versions<//><input class="grow" placeholder="Note: what changed (optional)" value=${d.note || ''} onInput=${(e) => { d.note = e.target.value; redraw((n) => n + 1); }} /></div>`}
    ${!canEdit && html`<div class="actions"><${Btn} icon="history" onClick=${() => setWin({ k: 'versions' })}>Saved Versions<//></div>`}
    <${Tiles} items=${tiles} />
    <${Head} n="1" title="Sources" note=${editing ? 'Type the spend, the revenue or the deals; the other two follow from the base cost per deal and avg deal, in whole deals, and the exit rows below follow too. No history: tick Manual and type all three.' : ''} />${sourceTable}
    ${editing && html`<div class="row"><${Btn} icon="sort" onClick=${() => leave(() => setWin({ k: 'order', what: 'sources' }))}>Reorder Sources<//><${Btn} icon="plus" onClick=${() => leave(() => setWin({ k: 'source' }))}>Add Source<//></div>`}
    <${Head} n="2" title="Deals By Exit Strategy" note=${editing ? "Each source's deals on its exits, in whole deals. Type deals, avg deal or revenue on a row and the source follows its rows." : ''} />${exitTable}
    ${loose.length > 0 && html`<${Table} left=${[0, 1]} cols=${['Actual Deals Without An Exit Row', 'Exit Strategy', 'Deals', 'Revenue']} rows=${loose.map((x) => [x.source, x.exit || '(no exit)', num(x.a_deals), money(x.a_revenue)])} />`}
    ${fuNames.length > 0 && html`<details class="card fold"><summary>Follow Up Sources</summary><${Table} cols=${['Source', 'Base Deals', 'Base Revenue', 'Actual Deals', 'Actual Revenue']} rows=${fuNames.map((k) => [k || '(blank)', deals1(per(fuBase.get(k)?.deals || 0)), money(per(fuBase.get(k)?.revenue || 0)), num(fuActual[k]?.[0] || 0), money(fuActual[k]?.[1] || 0)])} /></details>`}
    <div class="row">${editing && html`<${Btn} icon="sort" onClick=${() => leave(() => setWin({ k: 'order', what: 'exits' }))}>Reorder Exit Rows<//><${Btn} icon="plus" onClick=${() => leave(() => setWin({ k: 'exit' }))}>Add Exit Row<//><${Btn} icon="reset" disabled=${!rows.some((r) => Object.keys(r.unit.exits).length && r.deals)} onClick=${() => leave(() => change((n, b) => { for (const r of rows) if (Object.keys(r.unit.exits).length && r.deals) pl.splitByMix(n, r.source, b); }))}>Reset Exit Mix To Base<//>`}<${Btn} icon="search" onClick=${() => setWin({ k: 'deals' })}>View Deals<//></div>
    <${Head} n="3" title="Non-Marketing Costs" note=${editing ? 'Payroll, consulting and general expenses: typed, starting at the projection base.' : ''} />
    <${Table} cls="edit" left=${[0, 1]} cols=${['Line', 'Group', 'Base Cost', 'Projected Cost', 'Actual Cost']} rows=${p.non_marketing.map((c, i) => [c.source, st.payroll.includes(c.source) ? 'Payroll' : 'Other', money(per(sum(bC.filter((r) => r.source === c.source), (r) => r.cost))), html`<${NumCell} label=${`${c.source} projected cost`} value=${c.p_cost * scale} edited=${edits.costs[i]?.cost} show=${money} disabled=${!editing} onEdit=${(n) => edit('costs', i, { cost: n })} />`, money(view.costs.find((x) => x.source === c.source)?.a_cost || 0)])} />
    ${editing && html`<div class="row"><${Btn} icon="sort" onClick=${() => leave(() => setWin({ k: 'order', what: 'costs' }))}>Reorder Lines<//></div>`}
    <${Head} n="4" title="Totals" note=${`${shown.label} · actuals: ${view.costsLabel}. Click a revenue line to see its deals.`} />${totals}
    <${Note}>${rec.ok ? '✓ Actuals add up' : "⚠ Actuals don't add up"}: costs ${money(rec.cost, 2)}, revenue ${money(rec.revenue, 2)} from ${plural(rec.deals, 'deal')}. ${inProgress ? 'Vs pace compares actuals with the share of the projection expected by today (revenue by days, costs by completed months). ' : ''}Green = better.<//>
    ${whole && html`<${ProfitTarget} ...${{ ds, p, bb, st, canEdit }} label=${period.label} setTarget=${(v) => change((n) => { n.profit_target = v; })} use=${(x) => change((n, b) => pl.usePlan(n, x, b))} />`}
    ${editing && nEdits > 0 && html`<div class="applybar"><span><b>${plural(nEdits, 'Row')} Edited</b> · not applied yet</span><${Btn} kind="primary" icon="check" onClick=${apply}>Apply Changes<//><${Btn} onClick=${clearEdits}>Cancel Edits<//></div>`}
    ${win?.k === 'deals' && html`<${DealsDialog} key=${win.exit || 'all'} ...${{ ds, p, bb, shown, exit: win.exit }} onClose=${close} />`}
    ${win?.k === 'roas' && html`<${RoasDialog} ...${{ ds, p, rows, view, scale, shown, base, bb, st }} onClose=${close} />`}
    ${win?.k === 'versions' && html`<${Versions} qid=${qid} onClose=${close} onOpen=${async (v) => { if (d.dirty && !await ask({ title: 'Open This Version?', text: 'Your unsaved changes will be lost.', ok: 'Open' })) return; put(pl.normalize(JSON.parse(v.payload)), v.version !== d.base); close(); }} />`}
    ${win?.k === 'source' && html`<${AddSource} ...${{ ds, st, p }} onClose=${close} onAdd=${(n) => { change((x) => pl.addSource(x, n)); close(); }} />`}
    ${win?.k === 'exit' && html`<${AddExit} p=${p} onClose=${close} onAdd=${(a, b) => { change((x) => pl.addExitRow(x, a, b)); close(); }} />`}
    ${win?.k === 'order' && html`<${Dialog} title="Drag To Reorder" onClose=${close} actions=${html`${win.what === 'sources' && html`<${Btn} onClick=${() => change((n) => pl.reorder(n, active))}>Default Order<//>`}<${Btn} kind="indigo" onClick=${close}>Done<//>`}><${Note}>${win.what === 'exits' ? 'Rows stay under their own source.' : win.what === 'sources' ? 'The exit rows follow. Follow Up stays last.' : ''}<//>
      <${SortList} items=${win.what === 'exits' ? p.revenue.map((r) => [`${r.source}|${r.exit}`, `${r.source} · ${r.exit}`]) : (win.what === 'sources' ? p.marketing : p.non_marketing).map((c) => [c.source, c.source])} onMove=${(i, j) => change((n) => { if (win.what === 'exits') pl.moveExit(n, i, j); else { const l = win.what === 'sources' ? n.marketing : n.non_marketing, order = l.map((c) => c.source), [x] = order.splice(i, 1); order.splice(j, 0, x); if (win.what === 'sources') pl.reorder(n, order); else l.sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source)); } })} /><//>`}`;
}
