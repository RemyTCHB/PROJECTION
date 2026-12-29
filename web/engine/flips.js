// Fix & Flip has two parts, a Purchase and a Sale (owner, 2026-12-29). A deal kept as plain "Fix & Flip" is sorted here:
//   the address is on Revenues more than once -> the oldest is the Purchase, the newest the Sale
//   the only deal at its address, closed in 2027 or later -> a Purchase
//   the only deal at its address, closed in 2026 -> not known: Data Quality asks, and the answer is kept as the deal's exit
// A deal saved as "Fix & Flip Purchase" or "Fix & Flip Sale" stays what it says.
import { uniq } from './core.js';
import { addrKey } from './keys.js';
import { PARTS, dropdown, flipName, flipParts } from './lists.js';

export { PARTS, flipName, flipParts };
export const ASK_BEFORE = '2027-01-01';
/** The name itself, plus its parts when it is Fix & Flip: what a filter or a total on it covers. */
export const covers = (st, exit) => (exit === flipName(st) ? [exit, ...flipParts(st)] : [exit]);
/** The exit dropdown's names, with the two parts right after Fix & Flip. */
export const exitChoices = (st, revenues) => uniq(dropdown(st, revenues, 'exit').flatMap((e) => covers(st, e)));

/** Revenue row -> the exit it counts as. Only plain Fix & Flip rows can differ from what they say. */
export function sortFlips(revenues, st) {
  const flip = flipName(st), [purchase, sale] = flipParts(st), at = new Map(), out = new Map();
  for (const r of revenues) { const k = addrKey(r.address); if (k) at.set(k, [...(at.get(k) || []), r]); }
  for (const r of revenues) {
    if (r.exit !== flip) continue;
    const others = (at.get(addrKey(r.address)) || []).filter((o) => o !== r);
    if (!others.length) out.set(r, r.date.slice(0, 10) >= ASK_BEFORE ? purchase : flip);
    else if (others.every((o) => o.date > r.date)) out.set(r, purchase); else if (others.every((o) => o.date < r.date)) out.set(r, sale); else out.set(r, flip);
  }
  return out;
}
