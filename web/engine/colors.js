// A color for every source, cost line and exit strategy. These are the starting suggestions; the ones picked in Settings
// are kept in the `colors` setting as {'source|Name': '#hex', 'exit|Name': '#hex'} and win over them.
export const PALETTE = { Indigo: '#5b52b5', Blue: '#2a78d6', Sky: '#0e9bc9', Teal: '#0f9d8a', Green: '#109648', Lime: '#7ca80f', Yellow: '#d9a400', Orange: '#e8710a', Red: '#d8334c', Crimson: '#992849', Pink: '#d6458f', Magenta: '#a63fb5', Violet: '#7c5ce0', Brown: '#9a6a3c', Slate: '#5f6b85', Gray: '#8a8798', Navy: '#2f4a7d', Olive: '#6f7a1f' };
const P = PALETTE, SUGGESTED = {
  source: { 'PPC NW RDS': P.Indigo, 'PPC NW SM3': P.Orange, 'SEO HESEL (WEBUYSOUTHFL.COM)': P.Teal, 'SEO MEGA (TOTALCHB.CO)': P.Sky, 'Facebook Ads (HESEL)': P.Blue, 'SEO CARROT (TOTALCHB.COM)': P.Yellow, 'SEO (NW WordPress)': P.Green, 'SEO (GMB TCHB)': P.Lime,
    'SELF GEN': P.Violet, Referral: P.Pink, 'PPC FL RDS': P.Red, 'CALL (ReadyMode)': P.Crimson, 'Facebook Ads (AM)': P.Navy, 'Lead Zolo': P.Magenta, OctaTech: P.Brown, 'SMS (Lead Sherpa)': P.Gray, 'SMS (Smarter Contact)': P.Olive, 'Follow Up': P.Slate, 'ACQ Payroll': P.Brown, 'OPS Payroll': P.Slate, 'TC Payroll': P.Magenta, 'DISPO Payroll': P.Crimson, CONSULTING: P.Sky, 'General Expenses': P.Gray },
  exit: { Novation: P.Violet, Wholesale: P.Green, 'Retail Listing': P.Blue, 'Fix & Flip': P.Orange, 'Fix & Flip Purchase': P.Brown, 'Fix & Flip Sale': P.Crimson, 'Buy & Hold': P.Teal, 'Rental Sale': P.Pink, 'JV Agreement': P.Yellow },
};
const wheel = Object.values(P);
/** The suggestion for a name; new names always get the same color from the palette. */
export function suggested(kind, name) {
  if (Object.hasOwn(SUGGESTED[kind], name)) return SUGGESTED[kind][name];
  let h = 7; for (const c of name) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return wheel[h % (wheel.length - 1)];
}
export const colorKey = (kind, name) => `${kind}|${name}`;
export const colorOf = (st, kind, name) => st.colors?.[colorKey(kind, name)] || suggested(kind, name);
export const cleanHex = (v) => { const m = String(v || '').trim().match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i); if (!m) return ''; const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]; return `#${h.toLowerCase()}`; };
export function checkColors(v) { return Boolean(v) && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= 600 && Object.entries(v).every(([k, h]) => /^(source|exit)\|.{1,200}$/.test(k) && /^#[0-9a-f]{6}$/.test(h)); }
