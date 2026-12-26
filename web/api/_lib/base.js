// Firebase Admin, sign-in checks and small helpers for the API. Logs hold counts only: never names, emails or amounts.
import { createHmac, randomBytes } from 'node:crypto';
import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldPath, FieldValue } from 'firebase-admin/firestore';
import { permsFor } from '../../engine/access.js';

export { FieldPath, FieldValue };
export class Refuse extends Error { constructor(status, message, more = {}) { super(message); this.status = status; this.more = more; } }
export const refuse = (status, message, more) => { throw new Refuse(status, message, more); };

function app() {
  if (getApps().length) return getApps()[0];
  if (process.env.FIRESTORE_EMULATOR_HOST) return initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) refuse(503, 'The app is not connected to its database yet (FIREBASE_SERVICE_ACCOUNT).');
  let info; try { info = JSON.parse(raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString()); } catch { refuse(503, 'FIREBASE_SERVICE_ACCOUNT is not valid JSON.'); }
  return initializeApp({ credential: cert(info) });
}
let store;
export function db() { if (!store) { store = getFirestore(app()); } return store; }

const list = (v) => (v || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
/** EMAIL_ALIASES: 'second@address=first@address, …' for someone with two company addresses. */
const aliasOf = (e) => Object.fromEntries(list(process.env.EMAIL_ALIASES).map((p) => p.split('=').map((x) => x.trim())))[e] || e;

/** The signed-in person: a verified company Google account. `login` is the address they signed in with. */
export async function person(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!token) refuse(401, 'Please sign in.');
  let t; try { t = await getAuth(app()).verifyIdToken(token); } catch (e) { if (e instanceof Refuse) throw e; refuse(401, 'Your sign-in has expired. Please sign in again.'); }
  const login = (t.email || '').toLowerCase(), domains = list(process.env.ALLOWED_DOMAINS || 'totalchb.com,kpidriver.com');
  if (!t.email_verified || !domains.includes(login.split('@')[1])) refuse(403, 'This account does not have access.', { noAccess: true });
  return { login, email: aliasOf(login), name: t.name || login, photo: t.picture || '' };
}

const TEAM_MINUTES = 10;
/** The team from the Team Hub, kept for 10 minutes (and the last good copy if the Hub can't answer). */
export async function team() {
  const ref = db().doc('meta/team'), saved = (await ref.get()).data(), secret = process.env.HUB_SYNC_SECRET;
  if (!secret || (saved && Date.now() - saved.at < TEAM_MINUTES * 6e4)) return saved?.people || [];
  const body = JSON.stringify({ all: true }), at = Math.floor(Date.now() / 1000);
  try {
    const r = await fetch(`${process.env.HUB_URL || 'https://hub.totalchb.com'}/api/title-agent/team`, { method: 'POST', body, signal: AbortSignal.timeout(6000),
      headers: { 'content-type': 'application/json', 'x-hub-timestamp': String(at), 'x-hub-signature': `sha256=${createHmac('sha256', secret).update(`${at}.${body}`).digest('hex')}` } });
    if (!r.ok) throw new Error(`hub ${r.status}`);
    const people = (await r.json()).people.map((p) => ({ name: p.name || '', email: (p.email || '').toLowerCase(), role: p.role || 'member', dept: p.dept || '', photo: p.photo || '' }));
    await ref.set({ people, at: Date.now() });
    return people;
  } catch (e) { console.error('team: using the last copy,', e.message); return saved?.people || []; }
}
export const isOwner = (email) => list(process.env.OWNER_EMAILS).includes(email);
export async function accessConfig() { return (await db().doc('meta/access').get()).data() || null; }
export function resolve(config, people, email) {
  const who = people.find((p) => p.email === email), owner = isOwner(email);
  return { role: who?.role || '', dept: who?.dept || '', owner, name: who?.name || '', photo: who?.photo || '', perms: permsFor(config, { email, role: who?.role || '', owner }) };
}
/** The person with their current permissions. Checked on every request, never taken from the page. */
export async function signedIn(req) {
  const p = await person(req), [config, people] = await Promise.all([accessConfig(), team()]), r = resolve(config, people, p.email);
  return { ...p, name: r.name || p.name, photo: r.photo || p.photo, role: r.role, dept: r.dept, owner: r.owner, perms: r.perms, people, config };
}
export const ACCESS_MINUTES = 60;
/** What the database rules read: access/{the address they sign in with}. It runs out unless the page keeps checking in. */
export const accessDoc = (r) => ({ reads: r.perms.reads, manage: r.perms.manage, any: r.perms.any, until: new Date(Date.now() + ACCESS_MINUTES * 6e4) });

export const newId = (shard) => `${shard}~${Array.from(randomBytes(12), (b) => 'abcdefghijklmnopqrstuvwxyz012345'[b % 32]).join('')}`;
export const audit = (tx, who, entry) => tx.set(db().collection('audit').doc(), { at: Date.now(), by: who.email, name: who.name, ...entry });
