// Projection versions, settings and the access panel.
import { DEFAULT_SETTINGS, LOOKBACKS } from '../../engine/config.js';
import { DEFAULT_ACCESS, cleanAccess } from '../../engine/access.js';
import { normalizeAny } from '../../engine/planner.js';
import { parseDate } from '../../engine/rows.js';
import { accessConfig, accessDoc, audit, db, isOwner, refuse, resolve } from './base.js';

const payload = (x) => { try { return normalizeAny(x); } catch (e) { return refuse(400, e.message); } };
async function addVersion(who, p, note, base) {
  const ref = db().doc(`projections/${p.quarter_id}`);
  return db().runTransaction(async (tx) => {
    const now = (await tx.get(ref)).data(), latest = now?.version || 0;
    if (base != null && base !== latest) refuse(409, `${now?.name || 'Someone else'} saved version #${latest} while you were working.`, { latest });
    const doc = { version: latest + 1, payload: JSON.stringify(p), note: String(note || '').slice(0, 300), by: who.email, name: who.name, at: Date.now() };
    tx.set(ref, doc); tx.set(ref.collection('versions').doc(String(doc.version).padStart(5, '0')), doc);
    audit(tx, who, { tab: 'projections', action: 'save', count: 1, what: `${p.quarter_id} version #${doc.version}`, items: '[]' });
    return doc.version;
  });
}
export async function projection(who, input) {
  if (who.perms.projections !== 'edit') refuse(403, "You can't change projections.");
  if (input.action === 'save') {
    if (!Number.isInteger(input.base)) refuse(400, 'Missing the version you started from.');
    const p = payload(input.payload); return { quarter: p.quarter_id, version: await addVersion(who, p, input.note, input.force === true ? null : input.base) };
  }
  if (input.action === 'import') {  // a backup of either app: every version is checked before anything is saved
    const list = input.data?.projection_revisions; if (!Array.isArray(list) || !list.length || list.length > 300) refuse(400, 'No projections in that file.');
    const ready = list.map((r) => [payload(r.payload), r.note || 'Imported']), saved = [];
    for (const [p, note] of ready) saved.push({ quarter: p.quarter_id, version: await addVersion(who, p, note, null) });
    return { saved };
  }
  return refuse(400, 'Unknown action.');
}

const names = (v) => Array.isArray(v) && v.length <= 200 && v.every((s) => typeof s === 'string' && s && s.length <= 200) && new Set(v).size === v.length;
const between = (a, b) => (v) => typeof v === 'number' && v >= a && v <= b;
const CHECK = {
  start_date: (v) => /^\d{4}-\d\d-\d\d$/.test(v) && Boolean(parseDate(v)), non_marketing: names, payroll: names, active_sources: names, pct_base_excluded_exits: names,
  low_conf_min_leads: between(0, 1e5), low_conf_min_deals: between(0, 1e4), scale_cap: between(1, 100), cohort_immature_months: between(0, 24),
  quality_done: (v) => Array.isArray(v) && v.length <= 3000 && v.every((s) => typeof s === 'string' && s && s.length <= 300) && new Set(v).size === v.length,
  lookback_default: (v) => Object.hasOwn(LOOKBACKS, v) && v !== 'custom',
};
export async function settings(who, input) {
  if (who.perms.settings !== 'edit') refuse(403, "You can't change settings.");
  const ch = input.changes || {}, keys = Object.keys(ch);
  if (!keys.length) refuse(400, 'Nothing to save.');
  for (const k of keys) if (!Object.hasOwn(CHECK, k) || !CHECK[k](ch[k])) refuse(400, `That value for ${k.replace(/_/g, ' ')} isn't valid.`);
  await db().runTransaction(async (tx) => {
    const ref = db().doc('settings/app'), now = { ...DEFAULT_SETTINGS, ...(await tx.get(ref)).data() };
    tx.set(ref, { ...ch, updated: Date.now() }, { merge: true });
    audit(tx, who, { tab: 'settings', action: 'edit', count: keys.length, items: JSON.stringify(keys.map((k) => ({ id: k, before: now[k], after: ch[k] }))) });
  });
  return { ok: true };
}

export async function access(who, input) {
  if (!who.perms.manage) refuse(403, "You can't change who has access.");
  if (input.action === 'get') return { config: who.config || DEFAULT_ACCESS, people: who.people, owners: who.people.filter((p) => isOwner(p.email)).map((p) => p.email) };
  let config; try { config = cleanAccess(input.config); } catch (e) { refuse(400, e.message); }
  if (!who.owner && !resolve(config, who.people, who.email).perms.manage) refuse(400, 'That would lock you out of this panel. Ask the owner to make this change.');
  await db().runTransaction(async (tx) => {
    const ref = db().doc('meta/access'), before = (await tx.get(ref)).data() || DEFAULT_ACCESS;
    tx.set(ref, config); audit(tx, who, { tab: 'access', action: 'edit', count: 1, items: JSON.stringify([{ id: 'access', before, after: config }]) });
  });
  // everyone signed in gets their new permissions now, not at their next check-in
  const docs = (await db().collection('access').get()).docs, batch = db().batch();
  for (const d of docs) batch.update(d.ref, (({ reads, manage, any }) => ({ reads, manage, any, changed: Date.now() }))(accessDoc(resolve(config, who.people, d.data().email || d.id))));
  await batch.commit();
  return { config };
}
export async function session(who) {
  const login = db().doc(`access/${who.login}`);
  await login.set({ email: who.email, ...accessDoc(who) }, { merge: true });
  return { me: { email: who.email, login: who.login, name: who.name, photo: who.photo, role: who.role, dept: who.dept, owner: who.owner }, perms: who.perms, now: Date.now(),
    team: who.perms.any ? who.people.map(({ name, email, role, dept, photo }) => ({ name, email, role, dept, photo })) : [] };
}
export { accessConfig };
