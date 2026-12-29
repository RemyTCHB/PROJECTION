// Data Quality: what to check, with the fix right there. Fixing it, or saying it's right, makes it go away.
import { groupBy, sum, uniq } from '../engine/core.js';
import { monthLabel, monthOf, monthRange } from '../engine/periods.js';
import { qualityChecks } from '../engine/quality.js';
import { TABLES, parseDate, parseMoney } from '../engine/rows.js';
import { useMemo, useState } from '../vendor/ui.js';
import { api, dataset, saveRows, store, useStore } from './data.js';
import { Btn, Chip, DateField, Empty, Head, Note, Pick, Pill, Table, Tabs, Tiles, Title, ask, html, toast } from './ui.js';
import { day, money, num, plural } from './format.js';

/** Send a fix, and remember how to take it back. Returns the undo. */
async function run(ops) {
  const back = [];
  for (const [tab, rows] of Object.entries(ops.save || {})) {
    const old = rows.filter((r) => r.id).map((r) => store.raw[tab].find((x) => x.id === r.id)).filter(Boolean);
    for (let i = 0; i < rows.length; i += 400) { const made = (await saveRows(tab, rows.slice(i, i + 400))).rows, fresh = made.filter((r) => !rows.some((x) => x.id === r.id)), was = made.filter((r) => rows.some((x) => x.id === r.id)).map((r) => ({ ...old.find((o) => o.id === r.id), v: r.v })); if (fresh.length) back.push(() => api('rows', { tab, action: 'delete', rows: fresh })); if (was.length) back.push(() => saveRows(tab, was)); }
  }
  for (const [tab, rows] of Object.entries(ops.remove || {})) if (rows.length) { const gone = (await api('rows', { tab, action: 'delete', rows })).rows; back.push(() => api('rows', { tab, action: 'restore', rows: gone })); }
  if (Object.keys(ops.settings || {}).length) { const was = Object.fromEntries(Object.keys(ops.settings).map((k) => [k, store.settings[k]])); await api('settings', { changes: ops.settings }); back.push(() => api('settings', { changes: was })); }
  return async () => { for (const f of back.reverse()) await f(); };
}
const allowed = (perms, ops) => (!ops.settings || !Object.keys(ops.settings).length || perms.settings === 'edit') && [...Object.entries(ops.save || {}), ...Object.entries(ops.remove || {})].every(([t, r]) => !r.length || perms[TABLES[t].edit] === 'edit');

function Fix({ item, busy, act, perms }) {
  const [v, set] = useState(''), i = item.input, value = !i ? null : i.type === 'money' ? parseMoney(v) : i.type === 'date' ? parseDate(v) : v.trim(), ok = i && value !== '' && value !== null;
  const send = () => { if (ok) act(i.ops(value)); }, enter = (e) => { if (e.key === 'Enter') send(); };
  return html`<div class="fix">${item.fixes.filter((f) => allowed(perms, f.ops)).map((f, k) => html`<${Btn} key=${f.label} kind=${k === 0 && !f.choice ? 'indigo' : ''} disabled=${busy} onClick=${() => act(f.ops)}>${f.label}<//>`)}
    ${i && allowed(perms, i.ops(i.type === 'money' ? 0 : i.options?.[0] || '')) && html`<span class="fixin">${i.type === 'pick' ? html`<${Pick} value=${v} options=${i.options} placeholder=${i.label} onChange=${(x) => set(x)} onKeyDown=${enter} />` : i.type === 'date' ? html`<${DateField} value=${v} label=${i.label} onChange=${(x) => set(x)} onKeyDown=${enter} />` : html`<input value=${v} inputmode="decimal" placeholder=${i.label} aria-label=${i.label} onInput=${(e) => set(e.target.value)} onKeyDown=${enter} />`}<${Btn} disabled=${busy || !ok} onClick=${send}>${i.button}<//></span>`}
    ${item.link && html`<a class="link" href=${`#${item.link[0]}`}>${item.link[1]}</a>`}</div>`;
}

export function Quality() {
  const s = useStore(), ds = dataset(), st = s.settings, costsSeen = s.perms.reads.costs, canSettle = s.perms.settings === 'edit', [tab, setTab] = useState('months'), [busy, setBusy] = useState(false), [past, setPast] = useState(false), [more, setMore] = useState({});
  const groups = useMemo(() => qualityChecks(s.raw, ds, st, costsSeen), [s.raw, ds, st, costsSeen]), open = groups.map((g) => ({ ...g, items: g.items.filter((i) => !i.done) })).filter((g) => g.items.length), settled = groups.flatMap((g) => g.items.filter((i) => i.done).map((i) => ({ ...i, title: g.title }))), left = sum(open, (g) => g.items.length);
  const act = async (ops, text = 'Fixed') => { setBusy(true); try { const undo = await run(ops); toast(text, { action: 'Undo', ms: 8000, onAction: () => undo().catch((e) => toast(e.message, { ms: 7000 })) }); } catch (e) { toast(e.message, { ms: 7000 }); } setBusy(false); };
  const settle = (ids) => act({ settings: { quality_done: uniq([...st.quality_done, ...ids]).slice(-3000) } }, ids.length > 1 ? `${ids.length} marked right` : 'Marked right');
  const all = async (g) => { const ops = { save: {} }; for (const i of g.items) for (const [t, r] of Object.entries(i.fixes[0].ops.save || {})) (ops.save[t] ||= []).push(...r); if (await ask({ title: `${g.bulk}?`, text: `${plural(g.items.length, 'row')} will be changed. You can undo it right after.`, ok: g.bulk })) act(ops, `${plural(g.items.length, 'row')} fixed`); };
  const tables = useMemo(() => {
    const per = (rows) => groupBy(rows, (r) => r.month), C = per(ds.costs), R = per(ds.revenues), sc = groupBy(ds.costs, (r) => r.source), sr = groupBy(ds.revenues, (r) => r.source), at = (m, k) => m.get(k) || [], names = uniq([...sc.keys(), ...sr.keys()]).sort(), cols = ['acq', 'fus', 'agent', 'dispo', 'dispo_lm'], people = new Map();
    for (const r of ds.revenues) for (const k of cols) if (r[k]) { if (!people.has(r[k])) people.set(r[k], {}); people.get(r[k])[k] = (people.get(r[k])[k] || 0) + 1; }
    return {
      months: [['Month', ...(costsSeen ? ['Cost Rows', 'Costs'] : []), 'Deals', 'Revenue'], monthRange(monthOf(ds.start), monthOf(ds.today)).map((m) => [monthLabel(m), ...(costsSeen ? [num(at(C, m).length), money(sum(at(C, m), (r) => r.cost))] : []), num(at(R, m).length), money(sum(at(R, m), (r) => r.revenue))])],
      sources: [['Source', ...(costsSeen ? ['Costs'] : []), 'Deals', 'Revenue'], names.map((n) => [html`<${Chip} name=${n || '(blank)'} />`, ...(costsSeen ? [sc.has(n) ? money(sum(sc.get(n), (r) => r.cost)) : '—'] : []), num(at(sr, n).length), money(sum(at(sr, n), (r) => r.revenue))])],
      exits: [['Exit Strategy', 'Deals', 'Revenue'], [...groupBy(ds.revenues, (r) => r.exit || '(blank)')].map(([k, g]) => [html`<${Chip} kind="exit" name=${k} />`, num(g.length), money(sum(g, (r) => r.revenue))])],
      people: [['Name', 'ACQ', 'FUS', 'AGENT', 'DISPO', 'DISPO LM'], [...people].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([n, c]) => [n, ...cols.map((k) => (c[k] ? num(c[k]) : '—'))])],
    };
  }, [ds, costsSeen]);
  return html`<${Title} a="Data" b="Quality" /><${Tiles} items=${[{ label: 'To Check', value: num(left), cls: left ? '' : 'good', sub: left ? 'Fix each one, or say it is right' : 'Everything looks right' }, costsSeen && { label: 'Cost Rows', value: num(ds.costs.length), sub: `Since ${day(ds.start)}` }, { label: 'Deals', value: num(ds.revenues.length), sub: 'Every revenue row is a deal' }]} />
    <${Head} title="Things To Check" note="A check disappears as soon as it's fixed or you say it's right. If that data changes later, it is checked again." />
    ${open.length ? open.map((g) => { const full = g.whole || more[g.code] || g.items.length <= 6, list = full ? g.items : g.items.slice(0, 5); return html`<div class="card qual" key=${g.code}><div class="qualtop"><span><h3>${g.title} <${Pill} kind="warn">${g.items.length}<//></h3><small>${g.why}</small></span><span class="fix">${g.bulk && g.items.length > 1 && g.items.every((i) => allowed(s.perms, i.fixes[0].ops)) && html`<${Btn} kind="indigo" disabled=${busy} onClick=${() => all(g)}>${g.bulk}<//>`}${canSettle && g.items.length > 1 && g.items.every((i) => i.sure !== false) && html`<${Btn} icon="check" disabled=${busy} onClick=${() => settle(g.items.map((i) => i.id))}>All Are Right<//>`}</span></div>
      ${list.map((i) => html`<div class="qitem" key=${i.id}><span>${i.text}</span><${Fix} key=${i.id} ...${{ item: i, busy, act, perms: s.perms }} />${canSettle && i.sure !== false && html`<${Btn} icon="check" disabled=${busy} onClick=${() => settle([i.id])}>It's Right<//>`}</div>`)}${!full && html`<button type="button" class="link" onClick=${() => setMore((o) => ({ ...o, [g.code]: true }))}>Show All ${g.items.length}</button>`}</div>`; }) : html`<${Empty}>Nothing to check. Everything looks right.<//>`}
    ${settled.length > 0 && html`<div class="row mid"><${Btn} icon=${past ? 'up' : 'down'} onClick=${() => setPast(!past)}>${past ? 'Hide' : 'Show'} What You Marked Right (${settled.length})<//></div>${past && html`<div class="card qual">${settled.map((i) => html`<div class="qitem" key=${i.id}><span><small>${i.title}</small><br />${i.text}</span>${canSettle && html`<${Btn} disabled=${busy} onClick=${() => act({ settings: { quality_done: st.quality_done.filter((x) => x !== i.id) } }, 'Back on the list')}>Check It Again<//>`}</div>`)}</div>`}`}
    <${Head} title="What's In The App" /><${Tabs} label="Table" value=${tab} onChange=${setTab} options=${[['months', 'Months'], ['sources', 'Sources'], ['exits', 'Exits'], ['people', 'People']]} /><${Table} cols=${tables[tab][0]} rows=${tables[tab][1]} /><${Note}>Counts everything since the start date in Settings.<//>`;
}
