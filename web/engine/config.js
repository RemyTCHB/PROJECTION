// Business settings (editable on the Settings page, stored in the database) and the names the engine knows.
export const DEFAULT_SETTINGS = {
  start_date: '2026-01-01',
  non_marketing: ['ACQ Payroll', 'OPS Payroll', 'TC Payroll', 'DISPO Payroll', 'CONSULTING', 'General Expenses'],
  payroll: ['ACQ Payroll', 'OPS Payroll', 'TC Payroll', 'DISPO Payroll'],
  // projected on their own, in this order; every other source is projected as one Follow Up group
  active_sources: ['PPC NW RDS', 'PPC NW SM3', 'SEO HESEL (WEBUYSOUTHFL.COM)', 'SEO MEGA (TOTALCHB.CO)',
    'Facebook Ads (HESEL)', 'SEO CARROT (TOTALCHB.COM)', 'SEO (NW WordPress)', 'SEO (GMB TCHB)', 'SELF GEN', 'Referral',
    'PPC FL RDS'],
  pct_base_excluded_exits: ['Fix & Flip', 'Buy & Hold'],
  low_conf_min_leads: 30,
  low_conf_min_deals: 3,
  scale_cap: 1.5,
  lookback_default: 'last_quarter',
  cohort_immature_months: 2,
  inactive_sources: [],  // named as inactive in Settings; any other source that isn't active counts as inactive too
  cost_order: [],  // cost lines in the order they show in every month (engine/lists.js)
  cost_type: {},  // {source: 'fixed' | 'variable'}; SEO sources are fixed unless this says otherwise
  split_flips: true,  // count Fix & Flip deals as Purchase or Sale (engine/flips.js)
  dropdowns: {},  // {acq: [names], …} what each Revenues dropdown offers; not set = every name in use
  colors: {},  // picked in Settings; the rest use the suggestions in colors.js
  renames: [],  // [{from, to}] in order, so unsaved plans kept in someone's browser follow too (engine/rename.js)
  goals: {},  // {quarter: team goals}, saved from the PTA (engine/goals.js)
  quality_done: [],  // Data Quality checks someone said are right
};

export const FOLLOW_UP = 'Follow Up';
export const KNOWN_EXITS = ['Novation', 'Wholesale', 'Retail Listing', 'Fix & Flip', 'Buy & Hold'];
export const RENAMED_EXITS = { 'Novation Deal': 'Novation' };   // renamed by the owner, 2026-10-21
export const BLOCKS = ['main', 'fix_flip', 'buy_hold'];
export const BLOCK_LABELS = { main: 'Revenue', fix_flip: 'Fix & Flip', buy_hold: 'Buy & Hold' };
export const blockOf = (exit) => (/^Fix & Flip( Purchase| Sale)?$/.test(exit) ? 'fix_flip' : exit === 'Buy & Hold' ? 'buy_hold' : 'main');

export const LEAD = 'Lead', NET_LEAD = 'Net Lead', LIVE_TRANSFER = 'Live Transfer Successful', CLOSED_DEAL = 'Closed Deal';
export const QUALIFIED = 'Qualified', DISQUALIFIED = 'Disqualified', PENDING = 'Pending';

export const KPI_STAGES = ['Lead', 'Lead Assigned', 'Appointment Set', 'Live Transfer Successful',
  'Live Transfer Unsuccessful', 'Appointment Held', 'No-show', 'Appointment Cancelled', 'Offer Made', 'Rejected Offer',
  'Contract Sent', 'Contract Rejected', 'Contract Signed', 'Closed Deal', 'Cancelled Deal'];
export const MAIN_PATH = ['Lead', NET_LEAD, 'Lead Assigned', 'Appointment Set', LIVE_TRANSFER, 'Appointment Held',
  'Offer Made', 'Contract Sent', 'Contract Signed', 'Closed Deal'];
export const LEAKAGE = ['Live Transfer Unsuccessful', 'No-show', 'Appointment Cancelled', 'Rejected Offer',
  'Contract Rejected', 'Cancelled Deal'];
export const STAGES = [...MAIN_PATH, ...LEAKAGE];

const AFTER_OFFER = ['Rejected Offer', 'Contract Sent', 'Contract Signed', 'Contract Rejected', 'Closed Deal', 'Cancelled Deal'];
const from = (a, tos) => tos.map((b) => [a, b]);
export const ADDED = [['Lead', NET_LEAD], [NET_LEAD, 'Appointment Set'], [NET_LEAD, 'Closed Deal']];
export const ALL_CONVERSIONS = [...ADDED,
  ...from('Lead', ['Appointment Set', 'Appointment Held', 'No-show', 'Appointment Cancelled', 'Offer Made',
    'Rejected Offer', 'Contract Sent', 'Contract Signed', 'Contract Rejected', 'Closed Deal', 'Cancelled Deal']),
  ...from('Appointment Set', ['Appointment Held', 'No-show', 'Appointment Cancelled', 'Offer Made', 'Rejected Offer',
    'Contract Sent', 'Contract Rejected', 'Contract Signed', 'Closed Deal', 'Cancelled Deal']),
  ...from('Appointment Held', ['Offer Made', ...AFTER_OFFER]),
  ['Lead', LIVE_TRANSFER],
  ...from(LIVE_TRANSFER, ['Offer Made', ...AFTER_OFFER]),
  ...from('Offer Made', AFTER_OFFER),
  ...from('Rejected Offer', ['Contract Sent', 'Contract Signed', 'Closed Deal', 'Cancelled Deal']),
  ...from('Contract Sent', ['Contract Rejected', 'Contract Signed', 'Closed Deal', 'Cancelled Deal']),
  ...from('Contract Rejected', ['Contract Signed', 'Closed Deal', 'Cancelled Deal']),
  ['Contract Signed', 'Closed Deal'], ['Contract Signed', 'Cancelled Deal'], ['Closed Deal', 'Cancelled Deal']];
// the stage(s) each stage is measured against for "from previous"
export const PREVIOUS = {
  [NET_LEAD]: ['Lead'], 'Lead Assigned': ['Lead'], 'Appointment Set': ['Lead Assigned'],
  [LIVE_TRANSFER]: ['Lead Assigned'], 'Appointment Held': ['Appointment Set'],
  'Offer Made': ['Appointment Held', LIVE_TRANSFER], 'Contract Sent': ['Offer Made'],
  'Contract Signed': ['Contract Sent'], 'Closed Deal': ['Contract Signed'], 'No-show': ['Appointment Set'],
  'Appointment Cancelled': ['Appointment Set'], 'Live Transfer Unsuccessful': ['Lead Assigned'],
  'Rejected Offer': ['Offer Made'], 'Contract Rejected': ['Contract Sent'], 'Cancelled Deal': ['Contract Signed'],
};
export const LOOKBACKS = { last_quarter: 'Last Quarter', last_2_quarters: 'Last 2 Quarters', all: 'All Since Start', custom: 'Custom' };
