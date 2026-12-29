// Firebase Admin, sign-in checks and small helpers for the API. Logs hold counts only: never names, emails or amounts.
import { randomBytes } from 'node:crypto';
import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldPath, FieldValue } from 'firebase-admin/firestore';
import { membersOf, permsFor } from '../../engine/access.js';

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
export const aliasOf = (e) => Object.fromEntries(list(process.env.EMAIL_ALIASES).map((p) => p.split('=').map((x) => x.trim())))[e] || e;

/** Company addresses, and Gmail (owner, 2026-12-29), can be added as members. Only people who were added get in. */
export const memberDomains = () => [...new Set([...list(process.env.ALLOWED_DOMAINS || 'totalchb.com,kpidriver.com'), 'gmail.com'])];
export const canBeMember = (e) => memberDomains().includes(e.split('@')[1]);
/** Gmail ignores dots and anything after a +, so j.smith@ and jsmith@ are the same person. */
export const sameInbox = (e) => { const [name, domain] = e.replace(/@googlemail\.com$/, '@gmail.com').split('@'); return domain === 'gmail.com' ? `${name.split('+')[0].replace(/\./g, '')}@${domain}` : e; };
export const memberAs = (config, e) => membersOf(config).find((m) => m.email === e)?.email || membersOf(config).find((m) => sameInbox(m.email) === sameInbox(e))?.email || e;

/** The signed-in person: a verified Google account. `login` is the address they signed in with. */
export async function person(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!token) refuse(401, 'Please sign in.');
  let t; try { t = await getAuth(app()).verifyIdToken(token); } catch (e) { if (e instanceof Refuse) throw e; refuse(401, 'Your sign-in has expired. Please sign in again.'); }
  const login = (t.email || '').toLowerCase();
  if (!t.email_verified || !login.includes('@')) refuse(403, 'This account does not have access.', { noAccess: true });
  return { login, email: aliasOf(login), name: t.name || login, photo: t.picture || '' };
}

export const ownerEmails = () => list(process.env.OWNER_EMAILS);
export const isOwner = (email) => ownerEmails().includes(email);
export async function accessConfig() { return (await db().doc('meta/access').get()).data() || null; }
export function resolve(config, email) { const owner = isOwner(email); return { owner, name: membersOf(config).find((m) => m.email === email)?.name || '', perms: permsFor(config, { email, owner }) }; }
/** The person with their current permissions. Checked on every request, never taken from the page. */
export async function signedIn(req) { const p = await person(req), config = await accessConfig(); p.email = memberAs(config, p.email); const r = resolve(config, p.email);
  if (!r.owner && !r.perms.any && (!canBeMember(p.login) || p.login.endsWith('@gmail.com'))) refuse(403, 'This account does not have access.', { noAccess: true });  // a stranger leaves nothing behind
  return { ...p, name: r.name || p.name, owner: r.owner, perms: r.perms, config }; }
export const ACCESS_MINUTES = 60;
/** What the database rules read: access/{the address they sign in with}. It runs out unless the page keeps checking in. */
export const accessDoc = (r) => ({ reads: r.perms.reads, manage: r.perms.manage, any: r.perms.any, until: new Date(Date.now() + ACCESS_MINUTES * 6e4) });

export const newId = (shard) => `${shard}~${Array.from(randomBytes(12), (b) => 'abcdefghijklmnopqrstuvwxyz012345'[b % 32]).join('')}`;
export const audit = (tx, who, entry) => tx.set(db().collection('audit').doc(), { at: Date.now(), by: who.email, name: who.name, ...entry });
