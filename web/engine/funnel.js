// Lead lifecycle: stage counts, conversions (same period and cohort) and money per stage.
//   Lead = All Leads by Date Created · Net Lead = Qualified Lead rows by Date · others = KPI rows by Date
import { ALL_CONVERSIONS, CLOSED_DEAL, LEAD, LEAKAGE, NET_LEAD, PREVIOUS, STAGES } from './config.js';
import { costCompleteMonths, inMonths, isNetLead, marketingNames, ratio, sum } from './core.js';

/** filters: {sources: Set|null, repCol: 'acq'|'fus'|null, rep} */
export const applyFilters = (rows, f = {}) => rows.filter((r) => (!f.sources || f.sources.has(r.source)) && (!f.repCol || r[f.repCol] === f.rep));

export function stageEvents(ds, f = {}) {
  const known = new Set(STAGES);
  const ev = ds.leads.map((r) => ({ ...r, stage: LEAD, at: r.created }));
  for (const r of ds.kpis) {
    if (isNetLead(r)) ev.push({ ...r, stage: NET_LEAD, at: r.when });
    else if (r.kpi !== LEAD && known.has(r.kpi)) ev.push({ ...r, stage: r.kpi, at: r.when });
  }
  return applyFilters(ev, f);
}
const zero = () => Object.fromEntries(STAGES.map((s) => [s, 0]));
export function stageCounts(ds, months, f = {}) {
  const out = zero();
  for (const e of inMonths(stageEvents(ds, f), months)) out[e.stage] += 1;
  return out;
}
/** Leads created in the months (lead_key known) -> the set of stages each reached on or after its lead date. */
export function cohortReach(ds, months, f = {}) {
  const ev = stageEvents(ds, f).filter((e) => e.lead_key), first = new Map(), set = new Set(months);
  for (const e of ev) if (e.stage === LEAD && set.has(e.month) && (!first.has(e.lead_key) || e.at < first.get(e.lead_key))) first.set(e.lead_key, e.at);
  const reach = new Map([...first.keys()].map((k) => [k, new Set()]));
  for (const e of ev) if (first.has(e.lead_key) && e.at >= first.get(e.lead_key)) reach.get(e.lead_key).add(e.stage);
  return reach;
}
export function cohortCounts(ds, months, f = {}) {
  const out = zero();
  for (const s of cohortReach(ds, months, f).values()) for (const x of s) out[x] += 1;
  return out;
}
/** Every listed pair. period: count(B) ÷ count(A). cohort: of the leads that reached A, the share that reached B. */
export function conversionRates(ds, months, f = {}, method = 'period') {
  if (method === 'period') { const c = stageCounts(ds, months, f); return ALL_CONVERSIONS.map(([a, b]) => ({ from: a, to: b, rate: ratio(c[b], c[a]) })); }
  const reach = [...cohortReach(ds, months, f).values()];
  return ALL_CONVERSIONS.map(([a, b]) => { const at = reach.filter((s) => s.has(a)); return { from: a, to: b, rate: ratio(at.filter((s) => s.has(b)).length, at.length) }; });
}

/** Count, conversion and money per stage. Closed Deal money is per revenue row. Revenue, cost and profit use the
 *  cost-complete months only; cohort mode shows no revenue or profit (the period's revenue isn't the cohort's). */
export function stageTable(ds, months, st, f = {}, method = 'period') {
  const done = new Set(costCompleteMonths(ds)), cmonths = months.filter((m) => done.has(m)), cohort = method === 'cohort';
  const count = cohort ? cohortCounts : stageCounts, counts = count(ds, months, f), ccounts = count(ds, cmonths, f);
  const revs = applyFilters(inMonths(ds.revenues, months), f), crevs = applyFilters(inMonths(ds.revenues, cmonths), f);
  const rev = sum(revs, (r) => r.revenue), crev = sum(crevs, (r) => r.revenue);
  const costs = inMonths(ds.costs, cmonths), mkt = marketingNames(ds, st), byRep = Boolean(f.repCol);
  const mktCost = sum(costs.filter((c) => mkt.has(c.source) && (!f.sources || f.sources.has(c.source))), (c) => c.cost);
  const allCost = sum(costs, (c) => c.cost), company = !f.sources && !byRep, withCosts = cmonths.length > 0 && !byRep;
  const rows = STAGES.map((s) => {
    const perDeal = s === CLOSED_DEAL && !cohort, n = perDeal ? revs.length : counts[s], cn = perDeal ? crevs.length : ccounts[s];
    return {
      stage: s, leak: LEAKAGE.includes(s), count: counts[s],
      from_previous: PREVIOUS[s] ? ratio(counts[s], sum(PREVIOUS[s], (p) => counts[p])) : null,
      from_lead: ratio(counts[s], counts[LEAD]),
      revenue_per: cohort ? null : withCosts ? ratio(crev, cn) : ratio(rev, n),
      cost_per: withCosts ? ratio(mktCost, cn) : null,
      profit_per: withCosts && !cohort ? ratio(crev - mktCost, cn) : null,
      all_in_cost_per: company && withCosts ? ratio(allCost, cn) : null,
      all_in_profit_per: company && withCosts && !cohort ? ratio(crev - allCost, cn) : null,
    };
  });
  return { rows, cmonths, counts, deals: revs.length, kpiClosed: stageCounts(ds, months, f)[CLOSED_DEAL] };
}
