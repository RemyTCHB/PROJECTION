// Join keys: normalized street address, and the spelling-insensitive name key.
const SUFFIX = { street: 'st', avenue: 'ave', av: 'ave', road: 'rd', drive: 'dr', court: 'ct', lane: 'ln', boulevard: 'blvd',
  terrace: 'ter', terr: 'ter', place: 'pl', circle: 'cir', parkway: 'pkwy', highway: 'hwy', trail: 'trl', square: 'sq', cove: 'cv' };
const DIRECTION = { north: 'n', south: 's', east: 'e', west: 'w', northwest: 'nw', northeast: 'ne', southwest: 'sw', southeast: 'se' };

/** Street part of an address: '3060 SE Fairmont Street, Stuart FL' -> '3060 se fairmont st'. */
export function addrKey(address) {
  if (!address) return '';
  return address.split(',')[0].toLowerCase().replace(/#/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean)
    .map((t) => (Object.hasOwn(DIRECTION, t) ? DIRECTION[t] : Object.hasOwn(SUFFIX, t) ? SUFFIX[t] : t)).join(' ');
}
/** True when the revenue street is the KPI street or a whole-word start of it. */
export const streetMatches = (rev, kpi) => Boolean(rev && kpi) && (kpi === rev || kpi.startsWith(`${rev} `));

/** Used only to spot near-duplicate names, never to join. */
export const nameKey = (name) => (name || '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/\s*([()&/-])\s*/g, '$1');

/** One-way hash of the GoHighLevel contact in a link. The link itself is never kept. Works in browsers and Node. */
export async function leadKey(link) {
  const text = String(link || '').trim();
  if (!text) return '';
  const m = text.match(/\/contacts\/(?:detail\/)?([A-Za-z0-9_-]+)/);
  const ident = m ? m[1] : text.split('?')[0].split('#')[0].replace(/\/+$/, '').toLowerCase();
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(ident));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}
