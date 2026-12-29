// Sign-in, live data and saving. Pages read `store` through useStore(); every change goes through api().
import * as fb from '../vendor/firebase.js';
import { useEffect, useState } from '../vendor/ui.js';
import { buildDataset } from '../engine/dataset.js';
import { DEFAULT_SETTINGS } from '../engine/config.js';
import { unpack } from '../engine/rows.js';
import { PAGES } from '../engine/access.js';
import { easternDay } from './format.js';

export const store = { phase: 'boot', message: '', me: null, perms: null, settings: DEFAULT_SETTINGS, projections: {}, presence: {},
  raw: { costs: [], revenues: [], kpis: [] }, ready: { settings: false }, sync: 'live', lastSaved: 0, failed: '', offset: 0, version: 0 };
const subs = new Set();
let queued = false;
export function changed() { store.version += 1; if (!queued) { queued = true; queueMicrotask(() => { queued = false; for (const f of subs) f(); }); } }
export function useStore() {
  const [, set] = useState(0), seen = store.version;
  // anything that changed between drawing and listening is drawn again, or the page could stay on an old screen
  useEffect(() => { const f = () => set((n) => n + 1); subs.add(f); if (store.version !== seen) f(); return () => subs.delete(f); }, []);
  return store;
}
export const now = () => Date.now() + store.offset;

let auth, base, emulators = false;
const tables = ['costs', 'revenues', 'kpis'];
/** KPIs are many, so they are only fetched once a page needs them. */
let wantKpis = false;
export function needKpis() { if (wantKpis) return; wantKpis = true; if (store.perms?.reads.kpis && !store.ready.kpis) stops.push(listenRows('kpis')); }

// ---------- the dataset every page reads, rebuilt when rows, settings or the day change
let built = null, builtOn = [];
export function dataset() {
  const on = [store.raw.costs, store.raw.revenues, store.raw.kpis, store.settings, easternDay(now())];
  if (!built || on.some((x, i) => x !== builtOn[i])) { built = buildDataset(store.raw, store.settings, on[4]); builtOn = on; }
  return built;
}
export const dataReady = (page) => store.perms && store.ready.settings && [...tables, 'projections'].every((t) => (t === 'kpis' && page !== 'pta') || !store.perms.reads[t] || store.ready[t]);

// ---------- live listeners, one set per permission
let stops = [];
function stopAll() { for (const s of stops) s(); stops = []; }
function listenRows(tab) {
  const docs = new Map();
  return fb.onSnapshot(fb.collection(base, tab), (snap) => {
    for (const c of snap.docChanges()) {
      if (c.type === 'removed') docs.delete(c.doc.id); else docs.set(c.doc.id, Object.entries(c.doc.data().rows || {}).map(([id, t]) => unpack(tab, id, t)));
    }
    store.raw = { ...store.raw, [tab]: [...docs.values()].flat() }; store.ready[tab] = true; online(snap); changed();
  }, trouble);
}
function online(snap) { if (store.sync === 'offline' && !snap.metadata.fromCache) store.sync = 'live'; }
let retry = 0;
function trouble(e) { console.error('listener', e.code); clearTimeout(retry); retry = setTimeout(checkIn, 1500, true); }
function listen() {
  stopAll(); const { reads, any } = store.perms;
  for (const t of tables) if (reads[t] && (t !== 'kpis' || wantKpis)) stops.push(listenRows(t)); else { store.raw = { ...store.raw, [t]: [] }; store.ready[t] = false; }
  if (any) {
    stops.push(fb.onSnapshot(fb.doc(base, 'settings/app'), (d) => { store.settings = { ...DEFAULT_SETTINGS, ...d.data(), ...Object.fromEntries(Object.entries(waiting).map(([k, x]) => [k, x.value])) }; store.ready.settings = true; changed(); }, trouble));
    stops.push(fb.onSnapshot(fb.collection(base, 'presence'), (s) => { store.presence = Object.fromEntries(s.docs.map((d) => [d.id, d.data()])); changed(); }, trouble));
  }
  if (reads.projections) stops.push(fb.onSnapshot(fb.collection(base, 'projections'), (s) => { store.projections = Object.fromEntries(s.docs.map((d) => [d.id, d.data()])); store.ready.projections = true; changed(); }, trouble)); else store.projections = {};
}

// ---------- settings changed here and still on their way: they win over what the server last sent
const waiting = {}; let queue = Promise.resolve(), turn = 0;
/** Save settings. They show at once, and quick changes one after another build on each other and arrive in order. */
export function saveSettings(changes) {
  const was = store.settings, id = (turn += 1), keys = Object.keys(changes), done = () => { for (const k of keys) if (waiting[k]?.id === id) delete waiting[k]; };
  for (const k of keys) waiting[k] = { id, value: changes[k] }; store.settings = { ...was, ...changes }; changed();
  const sent = queue.then(() => api('settings', { changes })).then(done, (e) => { done(); store.settings = { ...store.settings, ...Object.fromEntries(keys.filter((k) => !waiting[k]).map((k) => [k, was[k]])) }; changed(); throw e; });
  queue = sent.catch(() => {}); return sent;
}

// ---------- the API
export class ApiError extends Error { constructor(status, data) { super(data.error || 'Something went wrong.'); this.status = status; Object.assign(this, { data }); } }
export async function api(op, data = {}, quiet = false) {
  if (!quiet) { store.sync = 'saving'; store.failed = ''; changed(); }
  let r;
  try {
    r = await fetch(`/api/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await auth.currentUser.getIdToken()}` }, body: JSON.stringify(data) });
  } catch { store.sync = 'offline'; store.failed = "Couldn't reach the server. Your last change was not saved."; changed(); throw new ApiError(0, { error: store.failed }); }
  const out = await r.json().catch(() => ({}));
  if (!r.ok) { if (!quiet) { store.sync = r.status >= 500 ? 'failed' : 'live'; store.failed = out.error || ''; changed(); } throw new ApiError(r.status, out); }
  if (!quiet) { store.sync = 'live'; store.lastSaved = now(); changed(); }
  return out;
}
export const saveRows = (tab, rows, more = {}) => api('rows', { tab, action: 'save', rows, ...more });
/** Rows in chunks, telling `progress` how many are in. Stops at the first refusal. */
export async function saveMany(tab, rows, batch, progress = () => {}) {
  for (let i = 0; i < rows.length; i += 400) { await saveRows(tab, rows.slice(i, i + 400), { batch }); progress(Math.min(rows.length, i + 400)); }
}
export const batchId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => 'abcdefghijklmnopqrstuvwxyz012345'[b % 32]).join('');
export const fetchDocs = async (path, by, n) => (await fb.getDocs(fb.query(fb.collection(base, path), fb.orderBy(by, 'desc'), fb.limit(n)))).docs.map((d) => ({ id: d.id, ...d.data() }));

// ---------- signing in and checking in
let checkedAt = 0, watching = null;
async function checkIn(again = false) {
  if (!auth.currentUser) return;
  try {
    const t = Date.now(), s = await api('session', {}, true), was = JSON.stringify(store.perms);
    store.offset = s.now - (t + Date.now()) / 2; checkedAt = Date.now(); Object.assign(store, { me: s.me, perms: s.perms, phase: s.perms.any ? 'ready' : 'denied' });
    if (again || was !== JSON.stringify(s.perms)) listen();
    if (!watching) watching = fb.onSnapshot(fb.doc(base, `access/${s.me.login}`), (() => { let seen; return (d) => { const c = d.data()?.changed ?? null; if (seen !== undefined && c !== seen) checkIn(); seen = c; }; })(), () => {});
    present(); changed();
  } catch (e) {
    if (e.status === 403) store.phase = 'denied'; else if (e.status === 401) { await fb.signOut(auth); return; } else if (!store.perms) { store.phase = 'error'; store.message = e.message; }
    changed();
  }
}
const DEVICE = (() => { try { return (sessionStorage.device ||= batchId()); } catch { return batchId(); } })();
/** What someone is, in a word or two: under their name in the menu and in Online Now. */
export const roleOf = (me, perms) => (me.owner ? 'Owner' : perms.manage ? 'Manager' : Object.keys(PAGES).some((k) => perms[k] === 'edit') ? 'Can Edit' : 'View Only');
const presence = (at) => { if (store.perms?.any) fb.setDoc(fb.doc(base, `presence/${store.me.login}`), { name: store.me.name, photo: store.me.photo || '', dept: roleOf(store.me, store.perms), devices: { [DEVICE]: at ? { at, phone: innerWidth < 640 } : fb.deleteField() } }, { merge: true }).catch(() => {}); };
const present = () => presence(now());
export async function signIn() { const p = new fb.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); try { await fb.signInWithPopup(auth, p); } catch (e) { if (!/popup-closed|cancelled/.test(e.code || '')) { store.message = "Google sign-in didn't finish. Please try again."; changed(); } } }
export async function signOut() { presence(0); await new Promise((r) => { setTimeout(r, 150); }); await fb.signOut(auth); }
export async function boot() {
  try {
    const r = await fetch('/api/config'), c = await r.json(); if (!r.ok) throw new Error(c.error);
    emulators = c.firebase.emulators; const app = fb.initializeApp(c.firebase); auth = fb.getAuth(app); base = fb.getFirestore(app);
    if (emulators) {  // local tests only: a real project never sends this flag
      fb.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); fb.connectFirestoreEmulator(base, '127.0.0.1', 8080);
      window.testSignIn = (email, name) => fb.signInWithCredential(auth, fb.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, name })));
    }
  } catch (e) { store.phase = 'error'; store.message = e.message || "The app couldn't start."; changed(); return; }
  fb.onAuthStateChanged(auth, (u) => {
    stopAll(); if (watching) { watching(); watching = null; }
    Object.assign(store, { me: null, perms: null, projections: {}, presence: {}, raw: { costs: [], revenues: [], kpis: [] }, ready: { settings: false }, message: '' });
    if (u) { store.phase = 'boot'; changed(); checkIn(true); } else { store.phase = 'signin'; changed(); }
  });
  setInterval(() => { if (store.phase === 'ready') present(); if (auth.currentUser && Date.now() - checkedAt > 6e5) checkIn(); }, 6e4);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && auth.currentUser && Date.now() - checkedAt > 6e5) checkIn(); });
  addEventListener('offline', () => { store.sync = 'offline'; store.failed = "You're offline. Numbers may be out of date and changes can't be saved."; changed(); });
  addEventListener('online', () => { store.sync = 'live'; store.failed = ''; changed(); checkIn(true); });
}
