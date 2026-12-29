// Projection versions, settings and team members.
import { DEFAULT_SETTINGS, LOOKBACKS } from '../../engine/config.js';
import { cleanGrant, isEmail, membersOf, permsFor } from '../../engine/access.js';
import { checkColors } from '../../engine/colors.js';
import { checkCostType, checkDropdowns } from '../../engine/lists.js';
import { mismatches, normalizeAny } from '../../engine/planner.js';
import { badName, planHas, renamePlan, renameSettings, settingsHave } from '../../engine/rename.js';
import { pack, parseDate, unpack } from '../../engine/rows.js';
import { FieldPath, accessDoc, aliasOf, audit, companyDomains, companyEmail, db, isOwner, ownerEmails, refuse, resolve } from './base.js';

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
    const p = payload(input.payload); if (p.v === 2 && mismatches(p).length) refuse(400, "The months don't add up to the quarter yet. Match them, then save.");
    return { quarter: p.quarter_id, version: await addVersion(who, p, input.note, input.force === true ? null : input.base) };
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
  inactive_sources: names, cost_order: names, cost_type: checkCostType, dropdowns: (v) => checkDropdowns(v, names), colors: checkColors,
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
    tx.set(ref, { ...ch, updated: Date.now() }, { mergeFields: [...keys, 'updated'] });  // a list or map is replaced whole
    audit(tx, who, { tab: 'settings', action: 'edit', count: keys.length, items: JSON.stringify(keys.map((k) => ({ id: k, before: now[k], after: ch[k] }))) });
  });
  return { ok: true };
}

/** Renames a source or cost line in every cost, deal, KPI, setting and saved plan, all or nothing. An existing name is
 *  refused: that would join two sources, which can't be taken apart again. */
export async function rename(who, input) {
  for (const k of ['settings', 'costs', 'revenues', 'projections']) if (who.perms[k] !== 'edit') refuse(403, 'Renaming changes costs, revenues, projections and settings, so you need to be able to edit all of them.');
  const from = String(input.from || ''), to = String(input.to || '').trim().replace(/\s+/g, ' '), bad = badName(from, to); if (!from || bad) refuse(400, bad || 'Choose a name to change.');
  return db().runTransaction(async (tx) => {
    const at = Date.now(), ref = db().doc('settings/app'), st = { ...DEFAULT_SETTINGS, ...(await tx.get(ref)).data() }, count = { costs: 0, revenues: 0, kpis: 0, plans: 0 }, writes = [], held = {};
    for (const tab of ['costs', 'revenues', 'kpis']) held[tab] = (await tx.get(db().collection(tab))).docs;
    const plans = (await tx.get(db().collection('projections'))).docs, all = [...plans]; for (const d of plans) all.push(...(await tx.get(d.ref.collection('versions'))).docs);
    let taken = settingsHave(st, to), known = settingsHave(st, from);
    for (const [tab, docs] of Object.entries(held)) for (const d of docs) {
      const mine = [];
      for (const [id, text] of Object.entries(d.data().rows || {})) {
        const row = unpack(tab, id, text); if (row.source === to) taken = true; if (row.source !== from) continue;
        const { id: _, ...rest } = row; mine.push(new FieldPath('rows', id), pack({ ...rest, source: to, v: row.v + 1, by: who.email, byName: who.name, at })); count[tab] += 1;
      }
      if (mine.length) writes.push([d.ref, mine]);
    }
    for (const d of all) { const p = JSON.parse(d.data().payload); if (planHas(p, to)) taken = true; if (planHas(p, from)) { writes.push([d.ref, ['payload', JSON.stringify(renamePlan(p, from, to))]]); if (d.ref.parent.id === 'versions') count.plans += 1; } }
    if (taken) refuse(409, `"${to}" is already in use. Renaming would join the two for good, so choose a name nothing else has.`);
    if (!known && !writes.length) refuse(404, `Nothing is called "${from}" any more.`);
    for (const [r, fields] of writes) tx.update(r, ...fields);
    const changes = renameSettings(st, from, to); tx.set(ref, { ...changes, updated: at }, { mergeFields: [...Object.keys(changes), 'updated'] });
    audit(tx, who, { tab: 'settings', action: 'edit', count: 1, what: `Renamed "${from}" to "${to}": ${count.costs} costs, ${count.revenues} deals, ${count.plans} saved plan versions`, items: '[]' });
    return { ok: true, to, ...count };
  });
}

/** Team Members: the list, adding or changing one person, removing one. Each is its own change, so two managers can't undo each other. */
export async function access(who, input) {
  if (!who.perms.manage) refuse(403, "You can't manage team members.");
  const list = (config) => ({ members: membersOf(config).map((m) => ({ ...m, owner: isOwner(m.email) })), owners: ownerEmails(), domains: companyDomains() });
  if (input.action === 'get') return list(who.config);
  const email = aliasOf(String(input.email || '').trim().toLowerCase()), name = String(input.name || '').trim().slice(0, 100);
  if (!isEmail(email)) refuse(400, 'Type a full email address.');
  if (isOwner(email)) refuse(400, 'The owner always has full access. It is set in Vercel.');
  let grant = null;
  if (input.action === 'save') {
    if (!name) refuse(400, 'Type their name.');
    if (!companyEmail(email)) refuse(400, `Only ${companyDomains().map((d) => `@${d}`).join(' and ')} addresses can sign in.`);
    try { grant = cleanGrant(input.grant); } catch (e) { refuse(400, e.message); }
    if (!permsFor({ people: { [email]: grant } }, { email }).any) refuse(400, 'Give them access to at least one page.');
  } else if (input.action !== 'remove') refuse(400, 'Unknown action.');
  if (email === who.email && !who.owner && !grant?.manage) refuse(400, 'You would lose access to this page yourself. Ask another manager to do it.');
  const config = await db().runTransaction(async (tx) => {
    const ref = db().doc('meta/access'), now = (await tx.get(ref)).data() || {}, people = Object.fromEntries(membersOf(now).map((m) => [m.email, { name: m.name, ...m.grant }])), before = people[email] || null;
    if (input.action === 'save' && input.isNew && before) refuse(409, `${before.name || email} is already a member.`);
    if (grant) people[email] = { name, ...grant }; else delete people[email];
    tx.set(ref, { people });
    audit(tx, who, { tab: 'access', action: !before ? 'add' : grant ? 'edit' : 'delete', count: 1, what: `${name || before?.name || email} (${email})`, items: '[]' });
    return { people };
  });
  // if they are signed in, it applies now rather than at their next check-in
  const docs = (await db().collection('access').where('email', '==', email).get()).docs;
  await Promise.all(docs.map((d) => { const { reads, manage, any } = accessDoc(resolve(config, email)); return d.ref.update({ reads, manage, any, changed: Date.now() }); }));
  return list(config);
}
export async function session(who) {
  await db().doc(`access/${who.login}`).set({ email: who.email, ...accessDoc(who) }, { merge: true });
  return { me: { email: who.email, login: who.login, name: who.name, photo: who.photo, owner: who.owner }, perms: who.perms, now: Date.now() };
}
