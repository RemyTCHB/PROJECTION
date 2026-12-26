import { PAGES } from '../engine/access.js';
import { useStore } from './data.js';
import { Dialog, html } from './ui.js';

const TEXT = {
  projections: ['Pick a quarter and its base: the months it is built on. The plan starts as those months repeated, scaled to a full quarter.', 'Look through Check The Base first. It points out one-time deals and costs that would mislead the plan, each with a one-click fix.', 'Change any number and everything follows at once. Deals move the spend at the cost per deal; spend buys whole deals. Open a source to change its exits. Work Month By Month when you need to.', 'Set a target in the bar at the bottom. Close The Gap works out which sources to grow; lock a source to leave it alone.', 'Undo takes back any step. Nobody else sees your changes until you click Save, and every version is kept. Present hides the buttons for a meeting.'],
  costs: ['Costs are month totals, one row per source. Post A Month shows every line you had the month before, so nothing is missed.', "A month's costs start to count once payroll and every active source that spent the month before has a row. Type $0 when there was no charge."],
  revenues: ['Every row is a deal, even at $0 or a loss (a negative number). Revenue counts in the month it closed.', 'Click a cell to change it; it saves when you press Enter or click away. If someone changed the same row a moment before you, the app tells you instead of overwriting their change.'],
  kpis: ['One row per event. On a Lead, Date Created is the day it came in and Date is the day its Quality changed.', 'Upload takes a CSV. Rows already in the app are skipped, and a whole upload can be undone in Change History.'],
  pta: ['Each rep’s leads, appointments, offers, contracts, deals and revenue, with arrows against the period before.'],
  funnel: ['How leads move through each stage, what each stage costs and brings in, and every stage-to-stage conversion. Cohort follows the same leads; Period Ratio compares counts from the same period.'],
  backtest: ['What the tool would have predicted for a finished quarter, next to what happened.'],
  quality: ['Anything odd in the data: missing costs, near-duplicate names, deals without a source.'],
  settings: ['The start date, the active sources and their order, the cost groups, and backups.'],
};
export function Help({ onClose }) {
  const s = useStore();
  return html`<${Dialog} title="Help" wide onClose=${onClose}>${Object.entries(PAGES).filter(([k]) => s.perms[k] !== 'none').map(([k, p]) => html`<section key=${k}><h3>${p.label}</h3><ul>${TEXT[k].map((t) => html`<li key=${t}>${t}</li>`)}</ul></section>`)}
    ${s.perms.manage && html`<section><h3>Access Panel</h3><ul><li>Set what each role can open and change, and give one person something different. It applies right away.</li><li>With See Costs And Profit off, every cost, profit and ROAS number is hidden, and the database refuses to send them.</li></ul></section>`}<//>`;
}
