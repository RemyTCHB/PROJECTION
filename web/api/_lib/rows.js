// Adding, editing, deleting and uploading rows in Costs, Revenues and KPIs. Everything is one transaction per document,
// each row carries a version (v) so two people can't overwrite each other, and every change goes to the Change History.
import { ROW_ID, TABLES, cleanRow, isTable, pack, shardOf, shardOfId, unpack } from '../../engine/rows.js';
import { leadKey } from '../../engine/keys.js';
import { FieldPath, FieldValue, audit, db, newId, refuse } from './base.js';

const MAX_CALL = 500, MAX_DOC = 2000;
const byShard = (items, f) => { const m = new Map(); for (const x of items) { const k = f(x); m.set(k, [...(m.get(k) || []), x]); } return m; };

async function save(who, tab, input) {
  if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > MAX_CALL) refuse(400, `Send 1 to ${MAX_CALL} rows at a time.`);
  const batch = /^[a-z0-9]{8,20}$/.test(input.batch || '') ? input.batch : '', rows = [];
  for (const [i, x] of input.rows.entries()) {
    const { row, errors } = cleanRow(tab, x, x.id ? {} : null);  // an edit is checked against the row it changes, below
    if (Object.keys(errors).length) refuse(400, `Row ${i + 1}: ${Object.values(errors)[0]}`, { row: i, errors });
    if (tab === 'kpis' && x.link) row.lk = await leadKey(x.link);
    if (x.id != null && !ROW_ID.test(x.id)) refuse(400, 'Bad row.');
    rows.push({ id: x.id || '', v: Number(x.v) || 0, row });
  }
  const out = [], now = Date.now();
  for (const [shard, group] of byShard(rows, (r) => (r.id ? shardOfId(r.id) : shardOf(tab, r.row)))) {
    out.push(...await db().runTransaction(async (tx) => {
      let name = shard, ref, held;
      for (let n = 2; ; n += 1) {  // a full document continues in the next one: 2026-03, 2026-03.2, …
        ref = db().doc(`${tab}/${name}`); held = (await tx.get(ref)).data()?.rows || {};
        if (group[0].id || Object.keys(held).length + group.length <= MAX_DOC) break;
        name = `${shard}.${n}`;
      }
      const done = [], items = [], fields = {};
      for (const { id, v, row } of group) {
        const before = id ? held[id] && unpack(tab, id, held[id]) : null;
        if (id && !before) refuse(409, 'Someone else deleted this row. Your change was not saved.');
        if (id && before.v !== v) refuse(409, `${before.byName || 'Someone else'} changed this row a moment ago. Check it and try again.`, { current: before });
        if (before) { const bad = Object.values(cleanRow(tab, row, before).errors)[0]; if (bad) refuse(400, bad); }
        const key = id || newId(name), next = { ...row, lk: row.lk || before?.lk || '', v: (before?.v || 0) + 1, by: who.email, byName: who.name, at: now, b: before?.b || batch };
        fields[key] = pack(next); done.push({ ...next, id: key });
        items.push({ id: key, before: before || null, after: next });
      }
      if (Object.keys(held).length) tx.update(ref, ...Object.entries(fields).flatMap(([k, t]) => [new FieldPath('rows', k), t]));
      else tx.set(ref, { rows: fields });
      const added = items.filter((x) => !x.before).length;
      audit(tx, who, { tab, action: batch ? 'upload' : added === items.length ? 'add' : 'edit', count: items.length, shard: name, batch, items: JSON.stringify(batch ? [] : items.slice(0, 20)) });
      return done;
    }));
  }
  console.log(`rows ${tab}: saved ${out.length}`);
  return { rows: out };
}

async function remove(who, tab, input) {
  const ids = input.rows || [];
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_CALL || ids.some((x) => !ROW_ID.test(x?.id || ''))) refuse(400, 'Nothing to delete.');
  let count = 0; const gone = [];
  for (const [shard, group] of byShard(ids, (x) => shardOfId(x.id))) {
    await db().runTransaction(async (tx) => {
      const ref = db().doc(`${tab}/${shard}`), held = (await tx.get(ref)).data()?.rows || {}, items = [];
      for (const { id, v } of group) {
        if (!held[id]) continue;
        const before = unpack(tab, id, held[id]);
        if (before.v !== v) refuse(409, `${before.byName || 'Someone else'} changed this row a moment ago. Check it before deleting.`, { current: before });
        items.push({ id, before, after: null });
      }
      if (!items.length) return;
      tx.update(ref, ...items.flatMap((x) => [new FieldPath('rows', x.id), FieldValue.delete()]));
      audit(tx, who, { tab, action: 'delete', count: items.length, shard, items: JSON.stringify(items.slice(0, 20)) });
      count += items.length; gone.push(...items.map((x) => x.before));
    });
  }
  return { deleted: count, rows: gone };
}
/** Put deleted rows back under their own ids (Undo). */
async function restore(who, tab, input) {
  const rows = (input.rows || []).slice(0, MAX_CALL); let count = 0;
  if (!rows.length || rows.some((x) => !ROW_ID.test(x?.id || ''))) refuse(400, 'Nothing to put back.');
  for (const [shard, group] of byShard(rows, (x) => shardOfId(x.id))) {
    await db().runTransaction(async (tx) => {
      const ref = db().doc(`${tab}/${shard}`), held = (await tx.get(ref)).data()?.rows || {}, fields = {}, items = [];
      for (const x of group) {
        const { row, errors } = cleanRow(tab, x);
        if (held[x.id] || Object.keys(errors).length) continue;
        const next = { ...row, v: (Number(x.v) || 0) + 1, by: who.email, byName: who.name, at: Date.now() };
        fields[x.id] = pack(next); items.push({ id: x.id, before: null, after: next });
      }
      if (!items.length) return;
      tx.set(ref, { rows: fields }, { merge: true });
      audit(tx, who, { tab, action: 'restore', count: items.length, shard, items: JSON.stringify(items.slice(0, 20)) }); count += items.length;
    });
  }
  return { restored: count };
}
/** Take out every row one upload added that nobody has edited since. */
async function undoUpload(who, tab, input) {
  if (!/^[a-z0-9]{8,20}$/.test(input.batch || '')) refuse(400, 'Bad upload.');
  let count = 0, kept = 0;
  for (const { ref } of (await db().collection(tab).get()).docs) {
    await db().runTransaction(async (tx) => {
      const held = (await tx.get(ref)).data()?.rows || {}, all = Object.entries(held).filter(([id, t]) => JSON.parse(t).b === input.batch && id);
      const mine = all.filter(([, t]) => JSON.parse(t).v === 1); kept += all.length - mine.length;
      if (!mine.length) return;
      tx.update(ref, ...mine.flatMap(([id]) => [new FieldPath('rows', id), FieldValue.delete()]));
      audit(tx, who, { tab, action: 'undo_upload', count: mine.length, shard: ref.id, batch: input.batch, items: '[]' }); count += mine.length;
    });
  }
  return { deleted: count, kept };
}
/** Empty a table before loading it again. A copy of every document is kept in trash/ (server only). */
async function clear(who, tab) {
  if (!who.perms.manage) refuse(403, 'Only people who manage access can clear a table.');
  const docs = (await db().collection(tab).get()).docs, stamp = Date.now(); let count = 0;
  for (const { ref } of docs) await db().runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data(); if (!data) return;
    tx.set(db().doc(`trash/${stamp}-${tab}-${ref.id}`), { ...data, tab, shard: ref.id, by: who.email, at: stamp });
    tx.delete(ref); count += Object.keys(data.rows || {}).length;
  });
  await db().runTransaction(async (tx) => audit(tx, who, { tab, action: 'clear', count, items: '[]' }));
  return { deleted: count };
}

export async function rows(who, input) {
  const { tab, action } = input;
  if (!isTable(tab)) refuse(400, 'Unknown table.');
  if (who.perms[TABLES[tab].edit] !== 'edit') refuse(403, `You can't change ${TABLES[tab].label}.`);
  const run = { save, delete: remove, restore, undo_upload: undoUpload, clear }[action];
  return run ? run(who, tab, input) : refuse(400, 'Unknown action.');
}
