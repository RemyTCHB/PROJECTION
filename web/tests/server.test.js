// The API and the database rules, against the Firebase emulators with made-up people and rows.
//   npx firebase-tools emulators:exec --project demo-projection "node --test tests/server.test.js"
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../tools/dev.js';
import { db } from '../api/_lib/base.js';
import { FULL, NONE, PRESETS } from '../engine/access.js';
import { newProjection } from '../engine/plan.js';
import { DEFAULT_SETTINGS } from '../engine/config.js';

const PORT = 4188, P = process.env.GCLOUD_PROJECT, AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, FS = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${P}/databases/(default)/documents`;
let server; const tokens = {};
async function token(email, verified = true) {
  if (tokens[email]) return tokens[email];
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ requestUri: 'http://localhost', returnSecureToken: true, postBody: `providerId=google.com&id_token=${encodeURIComponent(JSON.stringify({ sub: email, email, email_verified: verified, name: email.split('@')[0] }))}` }) });
  return (tokens[email] = (await r.json()).idToken);
}
async function call(email, op, data = {}) {
  const r = await fetch(`http://localhost:${PORT}/api/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(email ? { authorization: `Bearer ${await token(email)}` } : {}) }, body: JSON.stringify(data) });
  return { status: r.status, ...(await r.json()) };
}
const read = async (email, path) => (await fetch(`${FS}/${path}`, { headers: { authorization: `Bearer ${await token(email)}` } })).status;
const OWNER = 'owner@totalchb.com', MGR = 'mgr@totalchb.com', LEAD = 'lead@totalchb.com', MEMBER = 'member@totalchb.com';
const cost = { date: '1/31/2026', source: 'PPC A', cost: '$1,250.50' }, deal = { date: '2026-03-04', address: '1 Main St', source: 'PPC A', revenue: '15000', exit: 'Wholesale', acq: 'Rep A' };

before(async () => {
  server = await start(PORT);
  await db().doc('meta/access').set({ roles: { manager: FULL }, people: { [MGR]: FULL } });  // as the first version saved it: roles, and no names
});
after(() => { server.close(); setTimeout(() => process.exit(), 200).unref(); });

test('only verified accounts of people who were added get in', async () => {
  assert.equal((await call(null, 'session')).status, 401);
  assert.equal((await call('someone@gmail.com', 'session')).status, 403);
  await token('fake@totalchb.com', false); assert.equal((await call('fake@totalchb.com', 'session')).status, 403);
});
test('members get what they were given, everyone else nothing', async () => {
  const m = await call(MGR, 'session'); assert.equal(m.perms.costs, 'edit'); assert.equal(m.perms.manage, true);
  const l = await call(LEAD, 'session'); assert.equal(l.perms.any, false);
  assert.equal((await call(LEAD, 'rows', { tab: 'revenues', action: 'save', rows: [deal] })).status, 403);
  assert.equal(await read(MGR, 'costs/2026'), 404); assert.equal(await read(LEAD, 'costs/2026'), 403);
});
let row;
test('rows: add, edit, stale edit, delete, undo, history', async () => {
  const bad = await call(MGR, 'rows', { tab: 'costs', action: 'save', rows: [{ ...cost, cost: 'lots' }] }); assert.equal(bad.status, 400); assert.match(bad.error, /amount/);
  const a = await call(MGR, 'rows', { tab: 'costs', action: 'save', rows: [cost] }); [row] = a.rows;
  assert.deepEqual([row.date, row.cost, row.v], ['2026-01-31', 1250.5, 1]);
  const b = await call(OWNER, 'rows', { tab: 'costs', action: 'save', rows: [{ ...row, cost: 900, date: '2027-01-31' }] }); assert.equal(b.rows[0].v, 2); assert.equal(b.rows[0].id, row.id);
  const stale = await call(MGR, 'rows', { tab: 'costs', action: 'save', rows: [{ ...row, cost: 1 }] }); assert.equal(stale.status, 409); assert.equal(stale.current.cost, 900);
  assert.equal((await call(MGR, 'rows', { tab: 'costs', action: 'save', rows: [{ ...b.rows[0], source: '' }] })).status, 400);  // can't blank what was there
  assert.equal((await call(MGR, 'rows', { tab: 'costs', action: 'delete', rows: [{ id: row.id, v: 1 }] })).status, 409);
  const d = await call(MGR, 'rows', { tab: 'costs', action: 'delete', rows: [{ id: row.id, v: 2 }] }); assert.equal(d.deleted, 1);
  assert.equal((await call(MGR, 'rows', { tab: 'costs', action: 'restore', rows: d.rows })).restored, 1);
  const held = (await db().doc('costs/2026').get()).data().rows; assert.equal(JSON.parse(held[row.id]).cost, 900);
  const log = (await db().collection('audit').where('tab', '==', 'costs').get()).docs.map((x) => x.data().action).sort(); assert.deepEqual(log, ['add', 'delete', 'edit', 'restore']);
});
test('two people editing the same row at once: one wins, one is told', async () => {
  const [r] = (await call(MGR, 'rows', { tab: 'costs', action: 'save', rows: [cost] })).rows;
  const s = (await Promise.all([1, 2].map((n) => call([MGR, OWNER][n - 1], 'rows', { tab: 'costs', action: 'save', rows: [{ ...r, cost: n }] })))).map((x) => x.status).sort();
  assert.deepEqual(s, [200, 409]);
});
test('a Gmail address gets in once it is added, however its dots are typed, and is out when removed', async () => {
  const G = 'jo.field@gmail.com'; assert.equal((await call(G, 'session')).status, 403); assert.equal((await db().doc(`access/${G}`).get()).exists, false);
  const a = await call(MGR, 'access', { action: 'save', isNew: true, email: 'JoField@gmail.com', name: 'Jo Field', grant: { ...NONE, revenues: 'view' } }); assert.equal(a.status, 200); assert.equal((await call(MGR, 'access', { action: 'save', isNew: true, email: G, name: 'Twice', grant: { ...NONE, revenues: 'view' } })).status, 409);
  const s = await call(G, 'session'); assert.deepEqual([s.status, s.perms.revenues, s.perms.costs], [200, 'view', 'none']); await db().doc('revenues/2025').set({ rows: {} }); assert.equal(await read(G, 'revenues/2025'), 200); assert.equal(await read(G, 'costs/2026'), 403);
  assert.equal((await call(MGR, 'access', { action: 'remove', email: 'jofield@gmail.com' })).status, 200); assert.equal(await read(G, 'revenues/2025'), 403); assert.equal((await call(G, 'session')).status, 403); await db().doc('revenues/2025').delete();
});
test('goals: saved by whoever edits the PTA, checked, and two people cannot overwrite each other', async () => {
  const g = { q: '2027-Q1', base: ['2026-07', '2026-11'], rows: [{ role: 'acq', name: 'Rep A', goals: { held: 30, offer: 20, signed: 10, deals: 4 }, months: { deals: [2, 1, 1] }, typed: ['deals'] }] }, save = (who, goals, base) => call(who, 'goals', { goals, base, plan: 4 });
  assert.equal((await save(LEAD, g, 0)).status, 403); assert.equal((await save(OWNER, { ...g, rows: [{ ...g.rows[0], months: { deals: [2, 2, 1] } }] }, 0)).status, 400); assert.equal((await save(OWNER, g, 0)).v, 1); assert.equal((await save(OWNER, g, 0)).status, 409); assert.equal((await save(OWNER, g, 1)).v, 2);
  const kept = (await db().doc('settings/app').get()).data().goals['2027-Q1']; assert.deepEqual([kept.plan, kept.rows[0].months.deals], [4, [2, 1, 1]]); assert.equal((await call(OWNER, 'settings', { changes: { goals: {} } })).status, 400);
});
test('uploads: undo keeps rows edited since; KPIs save for whoever edits the PTA', async () => {
  const up = { ...deal, date: '2026-05-09', address: '9 Oak Street', phone: '555-0100' };
  const u = await call(MGR, 'rows', { tab: 'revenues', action: 'save', batch: 'batch00001', rows: [up, { ...up, exit: 'Novation' }] }); assert.equal(u.rows.length, 2); assert.ok(!('phone' in u.rows[0]));
  await call(MGR, 'rows', { tab: 'revenues', action: 'save', rows: [{ ...u.rows[0], revenue: 5 }] });
  const un = await call(MGR, 'rows', { tab: 'revenues', action: 'undo_upload', batch: 'batch00001' }); assert.deepEqual([un.deleted, un.kept], [1, 1]);
  await db().doc('kpis/2026-05').set({ rows: {} }); await call(OWNER, 'session'); assert.equal(await read(OWNER, 'kpis/2026-05'), 200); assert.equal((await call(OWNER, 'rows', { tab: 'kpis', action: 'save', rows: [{ kpi: 'Lead', created: '2026-05-01' }] })).status, 200);
});
test('a full document continues in a second one', async () => {
  const many = Array.from({ length: 500 }, (_, i) => ({ ...deal, date: '2027-06-02', address: `${i} Elm St` }));
  for (let i = 0; i < 5; i += 1) assert.equal((await call(MGR, 'rows', { tab: 'revenues', action: 'save', batch: 'batch00002', rows: many })).status, 200);
  const ids = (await db().collection('revenues').get()).docs.map((d) => d.id).filter((x) => x.startsWith('2027')); assert.deepEqual(ids.sort(), ['2027', '2027.2']);
  await call(MGR, 'rows', { tab: 'revenues', action: 'undo_upload', batch: 'batch00002' });
});
test('team members: added by hand with their access, enforced by the server and the database at once', async () => {
  const put = (by, email, grant, more = {}) => call(by, 'access', { action: 'save', email, name: 'Some One', grant, isNew: true, ...more });
  assert.equal((await call(LEAD, 'access', { action: 'get' })).status, 403); await call(MEMBER, 'session'); await call(LEAD, 'session');
  const a = await put(MGR, ` ${LEAD.toUpperCase()} `, { ...NONE, revenues: 'edit' }); assert.equal(a.status, 200); assert.deepEqual(a.members.map((m) => m.email), [MGR, LEAD]); assert.equal(a.members[0].grant.manage, true);
  assert.equal((await put(MGR, LEAD, PRESETS.view.grant)).status, 409); assert.equal((await put(MGR, 'x@yahoo.com', PRESETS.view.grant)).status, 400); assert.equal((await put(MGR, 'nope', PRESETS.view.grant)).status, 400); assert.equal((await put(MGR, MEMBER, NONE)).status, 400); assert.equal((await put(MGR, MEMBER, PRESETS.view.grant, { name: ' ' })).status, 400); assert.equal((await put(MGR, OWNER, PRESETS.view.grant)).status, 400);
  assert.equal((await call(LEAD, 'rows', { tab: 'revenues', action: 'save', rows: [deal] })).status, 200); assert.equal((await call(LEAD, 'rows', { tab: 'costs', action: 'save', rows: [cost] })).status, 403);
  assert.equal((await call(LEAD, 'session')).perms.projections, 'none');
  const some = await call(MGR, 'access', { action: 'save', email: MEMBER, name: 'Books', isNew: true, grant: { ...NONE, projections: 'view', costs: 'edit', revenues: 'edit' } }); assert.equal(some.status, 200); assert.equal((await call(MEMBER, 'rows', { tab: 'costs', action: 'save', rows: [{ ...cost, source: 'Books' }] })).status, 200); assert.equal((await call(MEMBER, 'projection', { action: 'save', payload: {}, base: 0 })).status, 403); assert.equal((await call(MEMBER, 'settings', { changes: { scale_cap: 2 } })).status, 403); assert.equal((await call(MGR, 'access', { action: 'remove', email: MEMBER })).status, 200);  // each page on its own
  assert.deepEqual([await read(LEAD, 'revenues/2026'), await read(LEAD, 'costs/2026'), await read(LEAD, 'audit')], [200, 403, 403]);
  assert.equal((await put(MGR, MEMBER, PRESETS.view.grant)).status, 200); assert.deepEqual([await read(MEMBER, 'revenues/2026'), await read(MEMBER, 'costs/2026'), await read(MEMBER, 'meta/access'), await read(MEMBER, `access/${LEAD}`)], [200, 200, 403, 403]);
  assert.equal((await call(MEMBER, 'rows', { tab: 'revenues', action: 'save', rows: [deal] })).status, 403); assert.equal((await call(MEMBER, 'settings', { changes: { scale_cap: 2 } })).status, 403);
  assert.equal((await call(MGR, 'access', { action: 'save', email: MGR, name: 'Me', grant: PRESETS.edit.grant })).status, 400); assert.equal((await call(MGR, 'access', { action: 'remove', email: MGR })).status, 400);  // can't lock yourself out
  assert.equal((await call(MGR, 'access', { action: 'remove', email: MEMBER })).status, 200); assert.equal(await read(MEMBER, 'revenues/2026'), 403);  // taken away straight away
});
test('nobody can write to the database from the page, and an old check-in stops working', async () => {
  const r = await fetch(`${FS}/revenues/2026?updateMask.fieldPaths=x`, { method: 'PATCH', headers: { authorization: `Bearer ${await token(MGR)}`, 'content-type': 'application/json' }, body: '{"fields":{"x":{"stringValue":"y"}}}' }); assert.equal(r.status, 403);
  await db().doc(`access/${MGR}`).update({ until: new Date(Date.now() - 1000) }); assert.equal(await read(MGR, 'costs/2026'), 403);
  await call(MGR, 'session'); assert.equal(await read(MGR, 'costs/2026'), 200);
});
test('projections: versions, conflicts, import', async () => {
  const p = newProjection('2026-Q4', DEFAULT_SETTINGS), save = (who, base, force) => call(who, 'projection', { action: 'save', payload: p, base, force });
  assert.equal((await save(MGR, 0)).version, 1); const c = await save(OWNER, 0); assert.equal(c.status, 409); assert.equal(c.latest, 1);
  assert.equal((await save(OWNER, 0, true)).version, 2);
  assert.equal((await call(MGR, 'projection', { action: 'import', data: { projection_revisions: [{ payload: { quarter_id: 'nope' } }] } })).status, 400);
  assert.equal((await call(MGR, 'projection', { action: 'import', data: { projection_revisions: [{ payload: { ...p, quarter_id: '2026-Q1' }, note: 'Original' }] } })).saved[0].version, 1);
  assert.equal(await read(LEAD, 'projections/2026-Q4'), 403);
  const plan = { v: 2, quarter_id: '2027-Q1', base: { from: '2026-10', to: '2026-11' }, target: { kind: 'profit', value: 5 }, sources: [{ source: 'A', kind: 'marketing', cpd: 10, deals: [1, 0, 0], spend: [10, 0, 0], exits: [{ exit: 'Wholesale', deals: 1, avg: 5 }], locked: false }], non: [], fixed: [] };
  const off = { ...plan, sources: [{ ...plan.sources[0], total: { deals: 1, spend: 500 }, even: { deals: true, spend: false } }] }, no = await call(MGR, 'projection', { action: 'save', payload: off, base: 0 }); assert.equal(no.status, 400); assert.match(no.error, /months/);  // months and quarter must match
  assert.equal((await call(MGR, 'projection', { action: 'save', payload: plan, base: 0 })).version, 1); assert.equal((await call(MGR, 'projection', { action: 'save', payload: { ...plan, sources: [{ ...plan.sources[0], deals: [1.5, 0, 0] }] }, base: 1 })).status, 400);
});
test('a rename reaches every row, setting and saved plan; a name in use is refused; it can be taken back', async () => {
  const go = (who, from, to) => call(who, 'rename', { from, to }), A = 'SEO X (A.CO)', B = 'SEO X (A.COM)', all = async (t) => (await db().collection(t).get()).docs.flatMap((d) => Object.values(d.data().rows).map((x) => JSON.parse(x)));
  await call(MGR, 'rows', { tab: 'costs', action: 'save', rows: [{ ...cost, source: A }, { ...cost, source: 'Kept' }] }); await call(MGR, 'rows', { tab: 'revenues', action: 'save', rows: [{ ...deal, source: A }] });
  await call(MGR, 'settings', { changes: { active_sources: [A, 'PPC A'], payroll: [], quality_done: [`active_not_found|${A}`, 'zero_revenue|x'] } });
  const src = { source: A, kind: 'marketing', cpd: 10, deals: [1, 0, 0], spend: [10, 0, 0], exits: [{ exit: 'Wholesale', deals: 1, avg: 5 }], locked: false }, plan = { v: 2, quarter_id: '2028-Q1', base: { from: null, to: null }, target: { kind: 'profit', value: 5 }, sources: [src], non: [], fixed: [`spend|${A}`] };
  await call(MGR, 'projection', { action: 'save', payload: plan, base: 0 }); await call(MGR, 'projection', { action: 'save', payload: plan, base: 1 });
  const old = { ...newProjection('2028-Q2', DEFAULT_SETTINGS), marketing: [{ source: A, p_cost: 5 }], drivers: { [A]: { kind: 'spend', value: 5, typed: true } } }; await call(MGR, 'projection', { action: 'save', payload: old, base: 0 });
  assert.equal((await go(MEMBER, A, B)).status, 403); assert.equal((await go(MGR, A, 'Kept')).status, 409); for (const x of ['', A, 'Follow Up', 'a|b']) assert.equal((await go(MGR, A, x)).status, 400); assert.equal((await go(MGR, 'Nobody', B)).status, 404);
  const before = (await all('costs')).length, r = await go(MGR, A, ` ${B} `); assert.deepEqual([r.status, r.costs, r.revenues, r.plans], [200, 1, 1, 3]);
  const text = async () => JSON.stringify([await all('costs'), await all('revenues'), (await db().collection('projections').get()).docs.map((d) => d.data()), (await db().doc('projections/2028-Q1').collection('versions').get()).docs.map((d) => d.data())]); let t = await text(); assert.ok(!t.includes(A) && t.includes(B)); assert.equal((await all('costs')).length, before);
  const st = (await db().doc('settings/app').get()).data(); assert.deepEqual(st.active_sources, [B, 'PPC A']); assert.deepEqual(st.quality_done, [`active_not_found|${B}`, 'zero_revenue|x']); assert.match(st.colors[`source|${B}`], /^#/); assert.equal((await db().doc('projections/2028-Q1').get()).data().version, 2);
  const q2 = JSON.parse((await db().doc('projections/2028-Q2').get()).data().payload); assert.deepEqual([q2.marketing[0].source, Object.keys(q2.drivers)], [B, [B]]);
  assert.equal((await go(MGR, B, A)).status, 200); t = await text(); assert.ok(t.includes(A) && !t.includes(B));
});
test('exits and people can be renamed too: in deals, KPIs, lists and saved plans', async () => {
  const go = (kind, from, to, who = MGR) => call(who, 'rename', { kind, from, to }), all = async (t) => (await db().collection(t).get()).docs.flatMap((d) => Object.values(d.data().rows || {}).map((x) => JSON.parse(x))), st = async () => (await db().doc('settings/app').get()).data();
  await call(MGR, 'rows', { tab: 'revenues', action: 'save', rows: [{ ...deal, exit: 'Novation', acq: 'Pat Old', dispo: 'Pat Old', fus: 'Other One' }] }); await db().doc('kpis/2026-06').set({ rows: { '2026-06~aaaaaaaaaaaa': JSON.stringify({ kpi: 'Lead', created: '2026-06-01', acq: 'Pat Old', v: 1 }) } });
  const old = { ...newProjection('2028-Q3', DEFAULT_SETTINGS), revenue: [{ block: 'main', source: 'S', exit: 'Novation Deal', p_deals: 1, p_avg: 5 }] }; await call(MGR, 'projection', { action: 'save', payload: old, base: 0 }); await db().doc('projections/2028-Q3').update({ payload: JSON.stringify(old) });  // as the old app wrote it
  assert.equal((await go('person', 'Pat Old', 'Other One')).status, 409); assert.equal((await go('exit', 'Novation', 'Wholesale')).status, 409); assert.equal((await go('exit', 'Novation', 'Novation Deal')).status, 400); assert.equal((await go('other', 'a', 'b')).status, 400); assert.equal((await go('person', 'Pat Old', 'Pat New', MEMBER)).status, 403);
  const p = await go('person', 'Pat Old', 'Pat New'); assert.deepEqual([p.status, p.revenues, p.kpis], [200, 1, 1]); const row = (await all('revenues')).find((r) => r.acq === 'Pat New'); assert.deepEqual([row.dispo, row.fus], ['Pat New', 'Other One']); assert.equal((await all('kpis')).find((r) => r.acq)?.acq, 'Pat New');
  const e = await go('exit', 'Novation', 'Creative'); assert.equal(e.status, 200); assert.ok((await all('revenues')).every((r) => r.exit !== 'Novation')); const s = await st(); assert.ok(s.dropdowns.exit.includes('Creative') && !s.dropdowns.exit.includes('Novation')); assert.match(s.colors['exit|Creative'], /^#/); assert.equal(JSON.parse((await db().doc('projections/2028-Q3').get()).data().payload).revenue[0].exit, 'Creative');
  await call(MGR, 'rows', { tab: 'revenues', action: 'save', rows: [{ ...deal, address: '9 Flip Rd', exit: 'Fix & Flip Sale' }] }); assert.equal((await go('exit', 'Fix & Flip', 'Flip')).status, 200); assert.ok((await all('revenues')).some((r) => r.exit === 'Flip Sale') && !(await all('revenues')).some((r) => /^Fix/.test(r.exit))); assert.equal((await go('exit', 'Flip', 'Fix & Flip')).status, 200);  // its parts follow
  assert.equal((await go('exit', 'Creative', 'Novation')).status, 200); assert.ok((await st()).dropdowns.exit.includes('Novation'));
});
test('settings are checked', async () => {
  assert.equal((await call(MGR, 'settings', { changes: { scale_cap: 2, active_sources: ['PPC A'] } })).status, 200);
  assert.equal((await call(MGR, 'settings', { changes: { scale_cap: 'big' } })).status, 400); assert.equal((await call(MGR, 'settings', { changes: { other: 1 } })).status, 400);
  assert.equal((await call(MGR, 'settings', { changes: { cost_order: ['A', 'B'], cost_type: { A: 'fixed' }, dropdowns: { acq: ['Bo'], exit: [] } } })).status, 200); for (const changes of [{ cost_type: { A: 'free' } }, { dropdowns: { other: [] } }, { dropdowns: { acq: ['A', 'A'] } }, { cost_order: 'A' }]) assert.equal((await call(MGR, 'settings', { changes })).status, 400);
});
test('colors and source lists: checked, and replaced whole', async () => {
  const set = (changes) => call(MGR, 'settings', { changes }), now = async () => (await db().doc('settings/app').get()).data();
  assert.equal((await set({ colors: { 'source|SEO (A.COM)': '#112233', 'exit|Fix & Flip': '#445566' }, inactive_sources: ['Old'] })).status, 200); assert.equal((await set({ colors: { 'exit|Fix & Flip': '#445566' } })).status, 200); assert.deepEqual((await now()).colors, { 'exit|Fix & Flip': '#445566' }); assert.deepEqual((await now()).inactive_sources, ['Old']);
  for (const colors of [{ 'source|A': 'red' }, { 'other|A': '#112233' }, ['#112233'], { 'source|A': '#112233;}' }]) assert.equal((await set({ colors })).status, 400);
});
