// The three tables people edit: their fields, checks, and how rows are kept. Shared by the page and the server.
import { canonicalKpi } from './dataset.js';
import { KNOWN_EXITS, KPI_STAGES, RENAMED_EXITS } from './config.js';

export const TABLES = {
  costs: {
    label: 'Costs', one: 'Cost', edit: 'costs', amount: 'cost',
    fields: [
      { key: 'date', label: 'Date', type: 'date', required: true, help: 'Costs are month totals: any day in the month works.' },
      { key: 'source', label: 'Source', shown: 'Category', type: 'pick', list: 'source', required: true, exact: true, wide: true },
      { key: 'cost', label: 'Cost', type: 'money', required: true, help: 'Type 0 when there was no charge.' }],
  },
  revenues: {
    label: 'Revenues', one: 'Deal', edit: 'revenues', amount: 'revenue',
    fields: [
      { key: 'date', label: 'Date Closed', type: 'date', required: true },
      { key: 'address', label: 'Address', type: 'text', wide: true },
      { key: 'source', label: 'Source', type: 'pick', list: 'source', required: true, exact: true },
      { key: 'revenue', label: 'Revenue', type: 'money', required: true, help: 'A loss is a negative number.' },
      { key: 'exit', label: 'Exit Strategy', type: 'pick', list: 'exit', required: true, options: KNOWN_EXITS },
      { key: 'agent', label: 'AGENT', type: 'pick', list: 'agent' }, { key: 'fus', label: 'FUS', type: 'pick', list: 'fus' },
      { key: 'acq', label: 'ACQ', type: 'pick', list: 'acq' }, { key: 'dispo', label: 'DISPO', type: 'pick', list: 'dispo' },
      { key: 'dispo_lm', label: 'DISPO LM', type: 'pick', list: 'dispo_lm' }],
  },
  kpis: {
    label: 'KPIs', one: 'KPI', edit: 'kpis',
    fields: [
      { key: 'date', label: 'Date', type: 'date', time: true, help: 'The day it happened. On a Lead, the day its Quality changed (blank = still Pending).' },
      { key: 'created', label: 'Date Created', type: 'date', time: true, help: 'The day the lead came in. Leads need it to be counted.' },
      { key: 'kpi', label: 'KPI', type: 'pick', list: 'kpi', required: true, options: KPI_STAGES },
      { key: 'quality', label: 'Quality', type: 'pick', list: 'quality', options: ['Qualified', 'Disqualified', 'Pending'], help: 'Only used on Lead rows.' },
      { key: 'source', label: 'Source', type: 'pick', list: 'source', exact: true },
      { key: 'acq', label: 'ACQ', type: 'pick', list: 'acq' }, { key: 'fus', label: 'FUS', type: 'pick', list: 'fus' },
      { key: 'lead_agent', label: 'Lead Agent', type: 'pick', list: 'lead_agent' }, { key: 'stage', label: 'Stage', type: 'pick', list: 'stage' },
      { key: 'address', label: 'Property Address', type: 'text', wide: true }],
    link: 'GHL Link',  // read from an upload or the form only to make the one-way lead key, then dropped
  },
};
export const isTable = (t) => Object.hasOwn(TABLES, t);

const EPOCH = Date.UTC(1899, 11, 30), pad = (n) => String(n).padStart(2, '0');
/** 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM:SS' from what people and spreadsheets write; '' if blank, null if unreadable. */
export function parseDate(v) {
  if (v == null) return '';
  const t = String(v).trim(); if (!t) return '';
  let y, m, d, h = 0, mi = 0, s = 0, x;
  if (/^\d{5}(\.\d+)?$/.test(t)) { const u = new Date(Math.round((EPOCH + Number(t) * 864e5) / 1000) * 1000); [y, m, d, h, mi, s] = [u.getUTCFullYear(), u.getUTCMonth() + 1, u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes(), u.getUTCSeconds()]; } else if ((x = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/))) { [, y, m, d, h, mi, s] = x; } else if ((x = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?:,? (\d{1,2}):(\d{2})(?::(\d{2}))? ?([AaPp][Mm])?)?$/))) {
    [, m, d, y, h, mi, s] = x; if (y.length === 2) y = `20${y}`;
    if (x[7]) h = (Number(h) % 12) + (/p/i.test(x[7]) ? 12 : 0);
  } else return null;
  [y, m, d, h, mi, s] = [y, m, d, h, mi, s].map((n) => Number(n || 0));
  const u = new Date(Date.UTC(y, m - 1, d));
  if (u.getUTCMonth() !== m - 1 || u.getUTCDate() !== d || y < 2000 || y > 2100 || h > 23 || mi > 59 || s > 59) return null;
  const day = `${y}-${pad(m)}-${pad(d)}`;
  return h || mi || s ? `${day}T${pad(h)}:${pad(mi)}:${pad(s)}` : day;
}
/** A number from '$1,234.56', '(500)', '-12'; '' if blank, null if unreadable. */
export function parseMoney(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let t = v.trim().replace(/−/g, '-'); if (!t) return '';
  const neg = /^\(.*\)$/.test(t); t = t.replace(/[\s$,()]/g, '');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  return neg ? -Math.abs(Number(t)) : Number(t);
}
/** {row, errors: {field: message}} with only the table's own fields, trimmed (Source keeps its exact text).
 *  `before`: the row as it was; what was already blank may stay blank, so a row can be fixed one field at a time. */
export function cleanRow(tab, input, before = null) {
  const row = {}, errors = {};
  for (const f of TABLES[tab].fields) {
    const raw = input[f.key];
    if (f.type === 'date') {
      const d = parseDate(raw);
      if (d === null) errors[f.key] = `${f.label}: write it like 11/30/2026.`;
      row[f.key] = d ? (f.time ? d : d.slice(0, 10)) : '';
    } else if (f.type === 'money') {
      const n = parseMoney(raw);
      if (n === null || Math.abs(n) > 1e9) errors[f.key] = `${f.label}: write an amount like 1,250.00.`;
      row[f.key] = n === '' || n === null ? null : Math.round(n * 100) / 100;
    } else {
      const t = raw == null ? '' : String(raw);
      row[f.key] = f.exact ? (t.trim() ? t : '') : t.trim();
      if (t.length > 300) errors[f.key] = `${f.label} is too long.`;
    }
    const blank = (v) => v === '' || v == null;
    if (f.required && blank(row[f.key]) && !(before && blank(before[f.key])) && !errors[f.key]) errors[f.key] = `${f.label} is needed.`;
  }
  if (tab === 'revenues') row.exit = RENAMED_EXITS[row.exit] || row.exit;
  if (tab === 'kpis') {
    row.kpi = canonicalKpi(row.kpi);
    row.lk = /^[0-9a-f]{16}$/.test(input.lk || '') ? input.lk : '';
    if (!row.date && !row.created && !errors.date && !errors.created) errors.created = 'Add a Date or a Date Created.';
  }
  return { row, errors };
}
/** Same content (ids, versions and who edited ignored): used to skip rows an upload already added. */
export const fingerprint = (tab, r) => JSON.stringify([...TABLES[tab].fields.map((f) => r[f.key] ?? (f.type === 'money' ? null : '')), tab === 'kpis' ? r.lk || '' : '']);

// ---------- how rows are kept: a few documents per table, each holding many rows as text. A row's id starts with its
// document's name, so an edited date never moves the row: 'kpis/2026-03' holds '2026-03~k3j9…'.
export const shardOf = (tab, row) => { const d = tab === 'kpis' ? row.created || row.date : row.date; return tab === 'kpis' ? d.slice(0, 7) : d.slice(0, 4); };
export const shardOfId = (id) => id.slice(0, id.indexOf('~'));
export const ROW_ID = /^\d{4}(-\d{2})?(\.\d+)?~[a-z0-9]{12}$/;
export function pack(row) { const out = {}; for (const [k, v] of Object.entries(row)) if (v !== '' && v != null && k !== 'id') out[k] = v; return JSON.stringify(out); }
export function unpack(tab, id, text) {
  const r = JSON.parse(text), out = { ...r, id };
  for (const f of TABLES[tab].fields) out[f.key] ??= f.type === 'money' ? null : '';
  return out;
}
