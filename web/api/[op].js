// Every endpoint of the app in one Vercel function (the plan allows 12): /api/config, session, rows, projection,
// settings, access, rename, goals. The page sends its Firebase sign-in; who may do what is worked out here on every request.
import { Refuse, refuse, signedIn } from './_lib/base.js';
import { rows } from './_lib/rows.js';
import { access, goals, projection, rename, session, settings } from './_lib/saves.js';

const OPS = { session, rows, projection, settings, access, rename, goals };
/** The Firebase web settings, pasted as Firebase shows them (`const firebaseConfig = {…};`) or as JSON. */
export function webConfig(text) {
  try { return JSON.parse(text); } catch { /* not JSON: read name: "value" pairs */ }
  const out = Object.fromEntries([...text.matchAll(/(\w+)\s*:\s*["']([^"']*)["']/g)].map((m) => [m[1], m[2]]));
  return out.apiKey && out.projectId ? out : refuse(503, 'FIREBASE_WEB_CONFIG is not complete: paste the whole firebaseConfig block.');
}
async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let t = ''; for await (const c of req) { t += c; if (t.length > 4.5e6) refuse(413, 'That is too much at once.'); }
  try { return t ? JSON.parse(t) : {}; } catch { return refuse(400, 'Not JSON.'); }
}
export default async function handler(req, res) {
  const send = (status, data) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(data)); };
  const op = new URL(req.url, 'http://app').pathname.split('/').pop();
  try {
    if (op === 'config') {  // the web app's public Firebase settings
      if (!process.env.FIREBASE_WEB_CONFIG) refuse(503, 'The app is not connected to Firebase yet (FIREBASE_WEB_CONFIG).');
      return send(200, { firebase: webConfig(process.env.FIREBASE_WEB_CONFIG) });
    }
    if (!Object.hasOwn(OPS, op)) refuse(404, 'Not found.');
    if (req.method !== 'POST') refuse(405, 'POST only.');
    return send(200, await OPS[op](await signedIn(req), await body(req)));
  } catch (e) {
    if (e instanceof Refuse) return send(e.status, { error: e.message, ...e.more });
    console.error(`${op} failed`, e.code || '', e.message);
    return send(500, { error: 'Something went wrong on the server. Nothing was saved.' });
  }
}
