// The pages in real browsers, two people at once, on made-up data.
//   firebase emulators:exec --project demo-projection "node --test tests/pages.test.cjs"
const test = require('node:test'), assert = require('node:assert/strict');
const { chromium } = require('playwright');
const URL0 = 'http://localhost:4173', errors = [];
let browser, server, owner, morgan;
async function open(email, name, width = 1440) {
  const p = await (await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true })).newPage();
  p.on('requestfailed', (r) => { if (process.env.SHOW) console.log(email, 'failed', r.url().slice(0, 90)); }); p.on('pageerror', (e) => errors.push(`${email}: ${e.message}`)); p.setDefaultTimeout(8000);
  await p.goto(URL0); await p.waitForSelector('text=Sign In With Google').catch(async (e) => { throw new Error(`${email} stuck: ${(await p.textContent('body')).slice(0, 200)} ${e.message}`); }); await p.evaluate(([e, n]) => window.testSignIn(e, n), [`${email}@totalchb.com`, name]); return p;
}
const go = async (p, h) => { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForSelector('main h1'); };
const typeIn = async (p, label, v) => { const i = p.getByLabel(label, { exact: true }); await i.click(); await i.fill(String(v)); await i.press('Enter'); };
const toast = (p, t) => p.waitForFunction((x) => document.querySelector('.g-toast')?.textContent.includes(x), t);
const tile = (p, l) => p.locator('.tile', { hasText: l }).locator('> b').textContent();

test.before(async () => {
  const demo = await import('../tools/demo.js'), dev = await import('../tools/dev.js'); await demo.demo(); server = await dev.start(4173);
  browser = await chromium.launch(); [owner, morgan] = await Promise.all([open('owner', 'Demo Owner'), open('morgan', 'Morgan Lee')]); await Promise.all([owner, morgan].map((p) => p.waitForSelector('header nav')));
});
test.after(async () => { await browser.close(); server.close(); setTimeout(() => process.exit(), 200).unref(); });

test('a cell edit saves and shows up for the other person at once; a bad amount is explained', async () => {
  await Promise.all([go(owner, 'costs'), go(morgan, 'costs')]);
  const cell = (p) => p.locator('tbody tr:not(.month)').first().locator('.cell').last(), before = await cell(owner).textContent();
  await cell(owner).click(); await owner.keyboard.type('lots'); await owner.keyboard.press('Enter'); await owner.waitForSelector('.celled .g-error'); await owner.keyboard.press('Escape');
  assert.equal(await cell(owner).textContent(), before);
  await cell(owner).click(); await owner.keyboard.type('4321.5'); await owner.keyboard.press('Enter');
  await morgan.waitForFunction(() => [...document.querySelectorAll('tbody tr:not(.month)')][0]?.querySelector('[data-l=Cost] .cell')?.textContent === '$4,321.50');
});
test('delete with undo', async () => {
  const n = async () => (await owner.locator('.tile', { hasText: 'Total' }).locator('b').textContent()), was = await n();
  await owner.getByLabel('Delete row').first().click(); await toast(owner, '1 row deleted'); assert.notEqual(await n(), was);
  await owner.locator('.g-toast button').click(); await owner.waitForFunction((x) => [...document.querySelectorAll('.tile')].find((t) => t.textContent.startsWith('Total')).querySelector('b').textContent === x, was);
});
const num = async (p, l) => Number((await p.getByLabel(l, { exact: true }).inputValue()).replace(/[$,]/g, '')), profit = async (p) => Number((await p.locator('.dock .now b').first().textContent()).replace(/[$,]/g, ''));
test('a new deal changes the projections page live', async () => {
  await go(morgan, 'projections'); const actual = () => morgan.locator('table.plan').first().locator('tr.tot td').last().textContent(), before = await actual();
  await go(owner, 'revenues'); await owner.click('text=Add Deal'); const d = owner.locator('dialog'), f = (l) => d.locator('label', { hasText: l }).locator('input').first();
  await d.getByRole('button', { name: 'Save', exact: true }).click(); await d.locator('text=Revenue is needed.').waitFor();
  const today = await owner.evaluate(() => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format());
  await f('Date Closed').fill(today); await f('Address').fill('77 Test Way'); await f('Source').fill('Website SEO'); await f('Revenue').fill('100000'); await f('Exit Strategy').fill('Wholesale'); await owner.keyboard.press('Escape');
  await d.getByRole('button', { name: 'Save', exact: true }).click(); await toast(owner, 'Deal added');
  await morgan.waitForFunction((x) => [...document.querySelectorAll('table.plan')][0].querySelector('tr.tot td:last-child').textContent !== x, before);
});
const S1 = 'Search Ads North';
const next = async (p) => { await p.waitForSelector('.g-tabs[aria-label=Quarter]'); const y = p.locator('.g-tabs[aria-label=Year] button'); if (await y.count()) await y.last().click(); await p.locator('.g-tabs[aria-label=Quarter] button', { hasText: 'Next' }).click(); };
const total = async (p, l) => (await Promise.all(['Jan', 'Feb', 'Mar'].map((m) => num(p, `${l.replace('%', m)}`)))).reduce((a, b) => a + b);
test('the planner: every number follows at once, undo and redo, month by month agrees', async () => {
  await go(owner, 'projections'); await next(owner); await owner.waitForSelector('text=Not saved yet'); const p0 = await profit(owner), n = await num(owner, `${S1} deals`), spend = await num(owner, `${S1} spend`), avg = await num(owner, `${S1} average deal`);
  const src = owner.locator('tr.src', { hasText: S1 }), cpd = spend / n; await owner.getByLabel(`One more: ${S1} deals`).click(); assert.equal(await num(owner, `${S1} deals`), n + 1); assert.equal(await num(owner, `${S1} spend`), spend); assert.ok(Math.abs(await profit(owner) - (p0 + avg)) < avg);  // the typed number changes, the spend doesn't
  await src.locator('.hint', { hasText: 'Usually $' }).click(); assert.ok(Math.abs(await num(owner, `${S1} spend`) - spend - cpd) < 2); assert.equal(await src.locator('.hint').count(), 0);
  await typeIn(owner, `${S1} spend`, 99999); assert.equal(await num(owner, `${S1} spend`), 99999); assert.equal(await num(owner, `${S1} deals`), n + 1); await src.locator('.hint', { hasText: 'for this spend' }).waitFor(); await owner.getByTitle('Undo').click();
  await typeIn(owner, `${S1} average deal`, 20000); assert.equal(await num(owner, `${S1} revenue`), (n + 1) * 20000); for (let i = 0; i < 3; i += 1) await owner.getByTitle('Undo').click(); assert.equal(await profit(owner), p0); await owner.getByTitle('Redo').click(); assert.equal(await num(owner, `${S1} deals`), n + 1); await owner.locator('h2').first().click(); await owner.keyboard.press('Control+z'); assert.equal(await profit(owner), p0);
});
test('month by month: an even split, and no saving until the months match the quarter', async () => {
  const n = await num(owner, `${S1} deals`), save = owner.locator('.dock').getByRole('button', { name: 'Save' }); await owner.click('text=Month By Month'); await owner.waitForSelector('text=Every month adds up to the quarter'); assert.equal(await total(owner, `${S1} % deals`), n);
  const jan = await num(owner, `${S1} Jan deals`); await typeIn(owner, `${S1} Jan deals`, jan + 2); await owner.waitForSelector('tr.mis'); assert.ok(await save.isDisabled()); if (process.env.SHOT) await owner.screenshot({ path: `${process.env.SHOT}-match.png` }); await owner.locator('.g-tabs button', { hasText: /^Quarter$/ }).click(); assert.equal(await num(owner, `${S1} deals`), n); await owner.waitForSelector('tr.mis');
  await owner.locator('tr.mis button', { hasText: 'Make The Quarter' }).click(); assert.equal(await num(owner, `${S1} deals`), n + 2); assert.equal(await owner.locator('tr.mis').count(), 0); assert.ok(await save.isEnabled()); await owner.getByTitle('Undo').click(); await owner.locator('tr.mis button', { hasText: 'Evenly' }).click(); assert.equal(await num(owner, `${S1} deals`), n); assert.equal(await owner.locator('tr.mis').count(), 0);
});
test('target: close the gap, a locked source stays put', async () => {
  const p0 = await profit(owner), n = await num(owner, `${S1} deals`); await typeIn(owner, 'Target', Math.round(p0 + 25000)); await owner.getByLabel(`Lock ${S1}`).click(); await owner.click('text=Close The Gap'); await owner.waitForSelector('dialog >> text=Total Deals'); await owner.click('text=Use This Plan');
  assert.ok(await profit(owner) > p0); assert.equal(await num(owner, `${S1} deals`), n);
});
test('exits, checks and leaving a source out', async () => {
  await owner.getByLabel(`Exits of ${S1}`).click(); await owner.getByLabel(`Add an exit to ${S1}`).selectOption('Buy & Hold'); await owner.getByLabel(`One more: ${S1} Buy & Hold deals`).click(); assert.equal(await num(owner, `${S1} Buy & Hold deals`), 1);
  const left = await owner.locator('.check1:not(.done)').count(); if (left) { await owner.locator('.check1:not(.done) button').first().click(); assert.equal(await owner.locator('.check1:not(.done)').count(), left - 1); }
  await owner.getByLabel('Exits of Direct Mail').click(); await owner.click('text=Leave Direct Mail Out'); assert.equal(await owner.getByLabel('Direct Mail deals', { exact: true }).count(), 0); await owner.getByTitle('Undo').click(); assert.equal(await owner.getByLabel('Direct Mail deals', { exact: true }).count(), 1);
});
test('unsaved work survives a refresh; saving is shared; a conflict is caught; versions open', async () => {
  const p1 = await profit(owner); owner.on('dialog', (x) => x.accept()); await owner.reload(); await owner.waitForSelector('header nav'); await next(owner); await owner.waitForSelector('text=Your unsaved changes from last time'); assert.equal(await profit(owner), p1);
  await next(morgan); await morgan.waitForSelector('text=Not saved yet'); await morgan.getByLabel(`One more: ${S1} deals`).click(); const mine = await profit(morgan);
  const save = async (p) => { await p.locator('.dock').getByRole('button', { name: 'Save' }).click(); await p.locator('dialog >> text=Save Version').click(); };
  await save(owner); await toast(owner, 'Saved version #1'); await morgan.waitForSelector('text=saved version #1 while you were working'); await save(morgan); await morgan.click('text=Save Mine On Top'); await toast(morgan, 'Saved version #2');
  await owner.waitForFunction((x) => Number(document.querySelector('.dock .now b').textContent.replace(/[$,]/g, '')) === x, mine);
  await owner.click('text=Saved Versions'); await owner.locator('dialog tbody tr').nth(1).locator('button').click(); assert.equal(await profit(owner), p1); await owner.locator('.dock >> text=Discard').click(); await owner.locator('.g-window').getByText('Discard', { exact: true }).last().click(); await owner.waitForFunction((x) => Number(document.querySelector('.dock .now b').textContent.replace(/[$,]/g, '')) === x, mine);
});
test('presenting hides the controls, and Escape brings them back', async () => {
  await owner.click('button:has-text("Present")'); await owner.locator('header').waitFor({ state: 'hidden' }); assert.equal(await owner.locator('.numcell').count(), 0); await owner.keyboard.press('Escape'); await owner.waitForSelector('header nav a');
});
test('reorder by dragging', async () => {
  await owner.locator('button', { hasText: /^Reorder$/ }).click(); const items = owner.locator('.sortlist').first().locator('li'); await items.nth(2).locator('.grip').waitFor(); await owner.waitForTimeout(300); const first = await items.nth(0).locator('.t').textContent(), a = await items.nth(0).locator('.grip').boundingBox(), b = await items.nth(2).boundingBox();
  await owner.mouse.move(a.x + 8, a.y + 8); await owner.mouse.down(); await owner.mouse.move(a.x + 8, b.y + 20, { steps: 6 }); await owner.mouse.up(); assert.equal(await items.nth(2).locator('.t').textContent(), first); await owner.click('dialog >> text=Done'); await owner.getByTitle('Undo').click();
});
test('upload: names and phones are ignored, repeats skipped, and it can be undone', async () => {
  await go(owner, 'revenues'); const csv = 'Date Closed,Full Name,Phone,Source,Address,Revenue,Exit Strategy\n2/1/2026,"Doe, Jane",555-0100,Website SEO,"1 A St, City","$1,200",Wholesale\n2/2/2026,Sam,555,Website SEO,2 A St,900,Novation\nbad,Sam,5,Website SEO,3 A St,1,Wholesale\n';
  const paste = async () => { await owner.locator('.toolbar .morebtn').click(); await owner.locator('.g-item', { hasText: 'Upload' }).click(); await owner.locator('dialog textarea').waitFor(); await owner.evaluate((t) => { const dt = new DataTransfer(); dt.setData('text/plain', t); document.querySelector('dialog textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, csv); };
  let sent = ''; owner.on('request', (r) => { if (r.url().endsWith('/api/rows')) sent += r.postData(); });
  await paste(); await owner.waitForSelector('text=Ignored columns: Full Name, Phone'); await owner.waitForSelector('text=Row 4: Date Closed'); await owner.click('text=Add 2 Rows'); await toast(owner, '2 rows added'); assert.ok(!/Doe|555/.test(sent));
  await paste(); await owner.waitForSelector('text=Skip 2 rows'); assert.ok(await owner.locator('dialog >> text=Add 0 Rows').isDisabled()); await owner.locator('dialog .dlg-top button').click();
  await go(owner, 'history'); await owner.locator('text=Undo Upload').first().click(); await owner.locator('dialog, .g-window').getByText('Undo Upload', { exact: true }).click(); await toast(owner, '2 rows taken out');
});
test('one toolbar line, and the tiles follow the filters', async () => {
  for (const h of ['costs', 'revenues']) { await go(owner, h); const tops = await owner.locator('.toolbar').evaluate((e) => new Set([...e.children].filter((x) => x.offsetHeight > 5).map((x) => Math.round((x.getBoundingClientRect().top + x.getBoundingClientRect().height / 2) / 8))).size); assert.equal(tops, 1, `${h} on one line`); }
  const n = async (l) => Number((await owner.locator('.tile', { has: owner.locator('.lbl', { hasText: new RegExp(`^${l}$`) }) }).locator('b').textContent()).replace(/[$,]/g, '')), deals = await n('Deals'), all = await n('Total'); assert.ok(Math.abs(await n('Average Deal') - all / deals) < 1); await owner.getByLabel('Source', { exact: true }).selectOption('Website SEO'); assert.ok(await n('Deals') < deals && await n('Total') < all); await owner.getByLabel('Source', { exact: true }).selectOption('');
});
test('post a month', async () => {
  await go(owner, 'costs'); await owner.click('text=Post A Month'); await owner.locator('dialog select').selectOption({ index: 0 }); await owner.click('text=Fill Blanks With $0'); await owner.locator('dialog button', { hasText: /^Save \d+ Costs$/ }).click(); await toast(owner, 'costs added for');
});
test('months open and close, and stay that way', async () => {
  await go(owner, 'revenues'); const bars = owner.locator('tr.month'), shown = () => owner.locator('tbody tr:not(.month)').count(), n = await bars.count(); assert.ok(n >= 3); await owner.click('text=Close All'); assert.equal(await shown(), 0); assert.equal(await bars.count(), n);
  const second = bars.nth(1).locator('.monthbtn'), deals = Number((await second.locator('span').first().textContent()).match(/\d+/)[0]); await second.click(); assert.equal(await shown(), deals); await go(owner, 'costs'); await go(owner, 'revenues'); assert.equal(await shown(), deals); await owner.click('text=Open All'); assert.ok(await shown() > deals);
});
test('the glass calendar: pick a day, use the keyboard, or type', async () => {
  await owner.click('text=Close All'); await owner.locator('tr.month').nth(1).locator('.monthbtn').click(); const row = owner.locator('tbody tr:not(.month)').first(), date = row.locator('[data-l="Date Closed"]'), was = (await date.textContent()).trim(), [m, , y] = was.split('/');
  await date.locator('.cell').click(); await owner.waitForSelector('.cal'); await owner.locator('.calgrid button', { hasText: /^9$/ }).click(); await owner.waitForFunction((t) => [...document.querySelectorAll('[data-l="Date Closed"] .cell')].some((c) => c.textContent === t), `${m}/09/${y}`); assert.equal(await owner.locator('.cal').count(), 0);
  await owner.click('text=Add Deal'); const d = owner.locator('dialog'), f = d.locator('label', { hasText: 'Date Closed' }).locator('input'); await f.fill('3/10/2026'); await f.press('ArrowDown'); await f.press('ArrowRight'); await f.press('Enter'); assert.equal(await f.inputValue(), '03/11/2026'); await d.locator('.dlg-top button').click();
});
test('data quality: a fix clears the check, undo brings it back, and “right” settles it', async () => {
  await go(owner, 'revenues'); await owner.click('text=Add Deal'); const d = owner.locator('dialog'), f = (l) => d.locator('label', { hasText: l }).locator('input').first(); await f('Date Closed').fill('2/3/2026'); await f('Address').fill('5 Odd Exit Rd'); await f('Source').fill('Website SEO'); await f('Revenue').fill('0'); await f('Exit Strategy').fill('Rental Sale'); await d.getByRole('button', { name: 'Save', exact: true }).click(); await owner.locator('.g-window', { hasText: "isn't on your Exit Strategy list" }).getByText('Use It', { exact: true }).click(); await toast(owner, 'Deal added');
  await go(owner, 'quality'); const item = (t) => owner.locator('.qual', { hasText: t }).locator('.qitem', { hasText: '5 Odd Exit Rd' }), exit = item('usual list'), zero = item('has $0 revenue'); await exit.waitFor(); await zero.waitFor();
  await exit.locator('input').fill('Wholesale'); await exit.locator('input').press('Escape'); await exit.getByRole('button', { name: 'Save' }).click(); await toast(owner, 'Fixed'); await exit.waitFor({ state: 'detached' }); await owner.locator('.g-toast button').click(); await exit.waitFor();
  await zero.locator('text=It\'s Right').click(); await zero.waitFor({ state: 'detached' }); await morgan.evaluate(() => { location.hash = 'quality'; }); await morgan.waitForSelector('text=Things To Check'); assert.equal(await morgan.locator('.qual', { hasText: 'has $0 revenue' }).locator('.qitem', { hasText: '5 Odd Exit Rd' }).count(), 0);
  await owner.click('text=What You Marked Right'); await owner.locator('.qitem', { hasText: '5 Odd Exit Rd' }).getByText('Check It Again').click(); await zero.waitFor();
});
test('help explains, and its contents list works', async () => {
  await go(owner, 'help'); for (const t of ['Project A Quarter', 'Project Month By Month', 'Work With A Target']) await owner.locator('.help h2', { hasText: t }).waitFor(); await owner.locator('.helpnav button', { hasText: 'Project Month By Month' }).click(); await owner.waitForFunction(() => { const y = document.getElementById('help-month').getBoundingClientRect().top; return y > 100 && y < 320; });
});
test('nothing scrolls sideways, on any page or screen', async () => {
  const wrong = []; for (const w of [1920, 1440, 1280, 1190, 1010, 768, 390]) { await owner.setViewportSize({ width: w, height: 900 }); for (const h of ['projections', 'costs', 'revenues', 'pta', 'quality', 'settings', 'team', 'history', 'help']) { await go(owner, h); if (h === 'costs' || h === 'revenues') await owner.click('text=Open All');
    for (const mode of h === 'projections' ? ['Quarter', 'Month By Month'] : h === 'pta' ? ['Overview', 'Trends', 'Scorecards', 'Who Works Together', 'One Person', 'Goals'] : ['']) { if (mode) await owner.locator('.g-tabs button', { hasText: new RegExp(`^${mode}$`) }).click(); await owner.waitForTimeout(60); wrong.push(...await owner.evaluate((at) => [...(document.documentElement.scrollWidth > innerWidth ? [`${at} page ${document.documentElement.scrollWidth}`] : []), ...[...document.querySelectorAll('.tw')].filter((t) => t.firstElementChild.scrollWidth > t.clientWidth + 1 || t.firstElementChild.offsetWidth > t.clientWidth + 1).map((t) => `${at} table ${t.firstElementChild.className} ${t.firstElementChild.offsetWidth} in ${t.clientWidth}`)], `${w} ${h} ${mode}`)); } } }
  await owner.setViewportSize({ width: 1440, height: 900 }); assert.deepEqual(wrong, []);
});
const menu = async (p, t) => { await p.click('[aria-label="Your menu"]'); await p.locator('.g-item', { hasText: t }).click(); await p.waitForSelector('main h1'); };
test('four pages up front; help, data quality, settings and the team are in the photo menu', async () => {
  assert.deepEqual(await owner.locator('header nav a').allTextContents(), ['Projections', 'Costs', 'Revenues', 'PTA']);
  await owner.click('[aria-label="Your menu"]'); const box = await owner.locator('.menu').evaluate((m) => { const r = m.getBoundingClientRect(); return [...m.querySelectorAll('.g-item')].filter((x) => x.offsetWidth).map((x) => x.getBoundingClientRect()).every((x, i, all) => x.left >= r.left && x.right <= r.right && (!i || x.top >= all[i - 1].bottom - 1)); }); assert.ok(box, 'the menu is one tidy column'); await owner.click('[aria-label="Your menu"]');
  for (const [t, h] of [['Data Quality', 'quality'], ['Settings', 'settings'], ['Team Members', 'team'], ['Change History', 'history'], ['Help', 'help']]) { await menu(owner, t); assert.equal(await owner.evaluate(() => location.hash), `#${h}`); }
});
test('PTA: the last KPI, five views, dollars or shares, and an import that never counts twice', async () => {
  await go(owner, 'pta'); const view = (n) => owner.locator('.ptabar button', { hasText: n }).click(), has$ = async () => /\$\d/.test(await owner.textContent('main')); await owner.waitForSelector('.lastkpi b'); assert.match(await owner.textContent('.lastkpi'), /[A-Z][a-z]{2} \d+, \d{4}/); assert.ok(await has$());
  await view('Share In %'); for (const v of ['Overview', 'Trends', 'Scorecards', 'Who Works Together', 'One Person']) { await view(v); await owner.waitForTimeout(60); assert.ok(!await has$(), `${v} hides dollars`); } await view('Revenue In $');
  await view('Overview'); const n = async () => Number((await tile(owner, 'Offers Made')).replace(/,/g, '')), before = await n(), who = (await owner.locator('.sheet.board').first().locator('.namebtn').first().textContent()); await owner.locator('.sheet.board .namebtn').first().click(); await owner.locator('main h2', { hasText: who }).first().waitFor();
  const today = new Date(); today.setDate(today.getDate() - 1); const day = `${today.getMonth() + 1}/${today.getDate()}/${today.getFullYear()}`, csv = `KPI,Date,Date Created,Source,ACQ,FUS,Quality,Address,GHL Link,Full Name\nOffer Made,${day} 9:15:00,${day},Website SEO,${who},,,1 Test Way,https://app.gohighlevel.com/v2/location/L/contacts/detail/New1,Secret Person\n`;
  const load = async () => { await owner.locator('.lastkpi button').click(); await owner.locator('dialog input[type=file]').setInputFiles({ name: 'k.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) }); await owner.locator('dialog tbody tr').first().waitFor(); return owner.locator('dialog tbody tr td:nth-child(2)').allTextContents(); };
  assert.deepEqual(await load(), ['1', '0', '0', '0']); assert.ok(!(await owner.locator('dialog').textContent()).includes('Secret')); await owner.locator('dialog').getByRole('button', { name: /^Save/ }).click(); await toast(owner, '1 KPI added'); await view('Overview'); await owner.waitForFunction((x) => [...document.querySelectorAll('.tile')].find((t) => t.textContent.includes('Offers Made')).querySelector('b').textContent.replace(/,/g, '') === String(x), before + 1);
  assert.deepEqual(await load(), ['0', '0', '1', '0']); await owner.keyboard.press('Escape'); await owner.locator('dialog').waitFor({ state: 'detached' });
});
test('goals: the rest follows the deals, a typed number stays, months must match, and a save reaches everyone', async () => {
  await go(owner, 'pta'); await go(morgan, 'pta'); const view = (p, n) => p.locator('.ptabar button', { hasText: n }).click(); await view(owner, 'Goals'); await owner.waitForSelector('.sheet.goals .numcell'); if (process.env.SHOT) await owner.screenshot({ path: `${process.env.SHOT}-goals.png`, fullPage: true });
  const first = await owner.locator('.sheet.goals').first().locator('tbody .namebtn').first().textContent(), at = (k, more = '') => owner.getByLabel(`${first}: ${k}${more}`, { exact: true }), val = async (k, more) => Number((await at(k, more).inputValue()).replace(/,/g, '')), type = (k, v, more) => typeIn(owner, `${first}: ${k}${more || ''}`, v);
  await type('Offers Made', 77); const held = await val('Appts Held'); await type('Deals Closed', 30); assert.equal(await val('Offers Made'), 77); assert.ok(await val('Appts Held') > held); assert.match(await owner.locator('.sheet.goals').first().textContent(), /Usually \d+/);
  await owner.locator('.ctl', { hasText: 'Show' }).locator('button').nth(1).click(); const month = (await owner.locator('main h2').first().textContent()).split(' In ')[1]; await type('Deals Closed', 25, ` In ${month}`); const save = owner.locator('.savegoals .g-btn').first(); assert.ok(await save.isDisabled()); await owner.locator('.box.misrow').getByRole('button', { name: /^Make The Quarter/ }).click(); assert.ok(await save.isEnabled());
  await owner.locator('.ctl', { hasText: 'Show' }).locator('button').first().click(); assert.equal(await val('Deals Closed'), 45); await save.click(); await toast(owner, 'goals saved');
  await view(morgan, 'Goals'); await morgan.locator('main', { hasText: 'Saved by' }).waitFor(); if (await morgan.getByRole('button', { name: 'Follow The Goals' }).count()) { await morgan.getByRole('button', { name: 'Follow The Goals' }).click(); await morgan.waitForSelector('.gbar'); }
});
test('Online Now: everyone here, what they are, and the devices they are on', async () => {
  await owner.click('.active'); const row = (n) => owner.locator('.on1', { hasText: n }); await row('Morgan Lee').waitFor(); assert.match(await owner.textContent('.onhead'), /Online Now · \d/); assert.match(await row('Morgan Lee').textContent(), /Manager/); assert.match(await row('You').textContent(), /Owner · You/);
  assert.equal(await row('Morgan Lee').locator('.dev.on').getAttribute('aria-label'), 'On a computer'); if (process.env.SHOT) await owner.locator('.panel').screenshot({ path: `${process.env.SHOT}-online.png` }); await owner.keyboard.press('Escape');
});
test('members are added by hand: view only, then page by page, then removed, all live', async () => {
  const alex = await open('alex', 'Alex Stone'); await alex.waitForSelector("text=doesn't have access"); await menu(owner, 'Team Members');
  await owner.click('text=Add Member'); const d = owner.locator('dialog'), f = (l) => d.locator('label', { hasText: l }).locator('input'), add = d.locator('.g-btn', { hasText: 'Add Member' });
  await f('Name').fill('Alex Stone'); await f('Email').fill('alex@example.com'); await add.click(); await d.locator('.g-error').waitFor(); await f('Email').fill('alex@totalchb.com'); if (process.env.SHOT) await owner.screenshot({ path: `${process.env.SHOT}-add.png` }); await add.click(); await toast(owner, 'Alex Stone is added');
  await alex.waitForSelector('header nav a'); assert.equal(await alex.locator('header nav a').count(), 4); await go(alex, 'costs'); assert.equal(await alex.locator('tbody .cell').count(), 0); assert.equal(await alex.locator('text=Add Cost').count(), 0);
  await alex.click('[aria-label="Your menu"]'); assert.equal(await alex.locator('.g-item', { hasText: 'Team Members' }).count(), 0); await alex.keyboard.press('Escape');
  const edit = () => owner.locator('tbody tr', { hasText: 'alex@totalchb.com' }).getByRole('button', { name: 'Edit', exact: true }).click(), put = (p, l) => d.locator('.perpage > div', { hasText: p }).locator('button', { hasText: l }).first().click(), save = async () => { await d.getByRole('button', { name: 'Save', exact: true }).click(); await toast(owner, 'Saved'); await d.waitFor({ state: 'detached' }); }, tabs = () => alex.locator('header nav a').allTextContents();
  await edit(); await d.getByText('PTA Only').click(); for (const [p, l] of [['Projections', 'View'], [/^Costs/, 'Edit'], [/^Revenues/, 'Edit'], ['PTA', 'Hidden']]) await put(p, l); await d.getByText('Can edit Costs and Revenues. Can view Projections.').waitFor(); if (process.env.SHOT) await owner.screenshot({ path: `${process.env.SHOT}-access.png` }); await save();  // an accountant
  await alex.waitForSelector('text=Add Cost'); assert.deepEqual(await tabs(), ['Projections', 'Costs', 'Revenues']); await go(alex, 'projections'); await alex.waitForSelector('table.plan'); assert.equal(await alex.locator('.numcell').count(), 0); assert.equal(await alex.locator('.dock').getByRole('button', { name: 'Save' }).count(), 0);
  await edit(); await d.getByText('PTA Only').click(); await save(); await alex.waitForSelector('.lastkpi'); assert.deepEqual(await tabs(), ['PTA']); assert.equal(await alex.locator('text=Import KPIs').count(), 0); await alex.locator('.ptabar button', { hasText: 'Goals' }).click(); await alex.waitForSelector('main .ctls'); assert.equal(await alex.locator('.numcell').count(), 0);
  await edit(); await d.getByText('PTA Only').click(); await put('PTA', 'Hidden'); await put(/^Revenues/, 'Edit'); await put('Data Quality', 'View'); await save();
  await alex.waitForFunction(() => document.querySelectorAll('header nav a').length === 1); assert.deepEqual(await alex.locator('header nav a').allTextContents(), ['Revenues']); await alex.waitForSelector('text=Add Deal');
  await go(alex, 'quality'); await alex.waitForSelector('text=Things To Check'); assert.ok(!/cost|spend|payroll/i.test((await alex.locator('.qual').allTextContents()).join())); assert.ok(!/Cost Lines/.test(await alex.textContent('main')));
  await owner.getByTitle('Remove Alex Stone').click(); await owner.locator('.g-window').getByText('Remove', { exact: true }).last().click(); await toast(owner, 'Alex Stone is removed'); await alex.waitForSelector("text=doesn't have access"); await alex.context().close();
});
test('settings: a color changes everywhere for everyone, and sources move between active and inactive', async () => {
  await menu(owner, 'Settings'); await go(morgan, 'revenues'); await morgan.click('text=Open All'); const seen = () => morgan.evaluate(() => [...document.querySelectorAll('main .chip')].find((c) => c.textContent === 'Website SEO').style.getPropertyValue('--c')), was = await seen();
  const pick = () => owner.getByLabel('Color of Website SEO').first().click(); await pick(); if (process.env.SHOT) { await owner.waitForTimeout(300); await owner.screenshot({ path: `${process.env.SHOT}-color.png` }); } await owner.getByLabel('Color code').fill('#0A64c8'); await owner.getByRole('button', { name: 'Use', exact: true }).click(); await toast(owner, 'Saved');
  await morgan.waitForFunction(() => [...document.querySelectorAll('main .chip')].find((c) => c.textContent === 'Website SEO')?.style.getPropertyValue('--c') === '#0a64c8'); await go(morgan, 'projections'); assert.equal(await seen(), '#0a64c8');
  await owner.waitForTimeout(100); await pick(); await owner.click('text=Use The Suggested Color'); await morgan.waitForFunction((x) => [...document.querySelectorAll('main .chip')].find((c) => c.textContent === 'Website SEO').style.getPropertyValue('--c') === x, was);
  const sw = owner.getByRole('switch', { name: 'Direct Mail is active' }), is = (v) => owner.waitForFunction((x) => document.querySelector('[aria-label="Direct Mail is active"]').getAttribute('aria-checked') === x, v); await sw.click(); await is('false'); await owner.locator('.idle li', { hasText: 'Direct Mail' }).waitFor(); await sw.click(); await is('true'); assert.equal(await owner.locator('.idle li', { hasText: 'Direct Mail' }).count(), 0);
  const edges = await owner.evaluate(() => { const c = [...document.querySelectorAll('.setgrid > .card')].map((e) => e.getBoundingClientRect().bottom); return [c[0], c[2]]; }); assert.ok(Math.abs(edges[0] - edges[1]) < 2, 'both sides end level');
  assert.equal(await owner.locator('text=/Load Starting Data|Import Projections|Clear Costs/').count(), 0); const [file] = await Promise.all([owner.waitForEvent('download'), owner.click('text=Download Backup')]); assert.match(file.suggestedFilename(), /^projection-backup-/);
});
test('settings: dropdown names, fixed costs and the cost order', async () => {
  await menu(owner, 'Settings'); const card = owner.locator('.card', { has: owner.locator('h3', { hasText: 'Revenues Dropdowns' }) }), add = async (n) => { await card.locator('input').fill(n); await card.getByText('Add', { exact: true }).click(); };
  await add('Pat New'); await toast(owner, 'Saved'); await card.locator('li', { hasText: 'Pat New' }).waitFor(); await add('pat new'); await owner.locator('.g-window', { hasText: 'It looks like' }).getByText('Cancel').click(); await card.locator('li', { hasText: 'Alex Stone' }).getByText('Remove').click(); await owner.locator('.g-window', { hasText: 'still count' }).getByText('Remove', { exact: true }).last().click(); await card.locator('li', { hasText: 'Alex Stone' }).waitFor({ state: 'detached' });
  await go(morgan, 'revenues'); await morgan.click('text=Add Deal'); const f = morgan.locator('dialog label', { hasText: /^ACQ/ }).locator('input'); await f.click(); const offered = await morgan.locator('.g-pop.pick .g-item').allTextContents(); assert.ok(offered.includes('Pat New') && !offered.includes('Alex Stone')); await morgan.keyboard.press('Escape'); await morgan.locator('dialog .dlg-top button').click();
  const tag = owner.locator('.sortlist li', { hasText: S1 }).locator('.kindtag'); assert.equal(await tag.textContent(), 'Variable Cost'); await tag.click(); await owner.waitForFunction((x) => [...document.querySelectorAll('.sortlist li')].find((l) => l.textContent.includes(x)).querySelector('.kindtag').textContent === 'Fixed Cost', S1); await go(morgan, 'projections'); await morgan.locator('tr.src', { hasText: S1 }).locator('.fixedtag').waitFor(); await tag.click();
  await go(owner, 'costs'); await owner.click('text=Open All'); const names = () => owner.evaluate(() => [...document.querySelectorAll('.sheet.costs tbody')].map((b) => [...b.querySelectorAll('[data-l=Category] .chip')].map((c) => c.textContent))), was = await names(); await owner.locator('.toolbar .morebtn').click(); await owner.locator('.g-item', { hasText: 'Cost Order' }).click(); const items = owner.locator('dialog .sortlist li'), last = items.last(), moved = await last.locator('.chip').textContent(), n = await items.count(); for (let i = 0; i < n - 1; i += 1) await items.nth(n - 1 - i).getByTitle('Move up').click(); if (process.env.SHOT) await owner.screenshot({ path: `${process.env.SHOT}-order.png` }); await owner.click('text=Save Order'); await toast(owner, 'Every month now uses this order');
  await owner.waitForFunction((x) => document.querySelector('.sheet.costs [data-l=Category] .chip').textContent === x, moved); const now = await names(); assert.notEqual(was[0][0], moved); assert.ok(now.every((m) => !m.includes(moved) || m[0] === moved));
});
test('every list in Settings can be reordered, and the dropdown follows', async () => {
  await menu(owner, 'Settings'); await owner.waitForSelector('.setgrid'); const card = (t) => owner.locator('.card', { has: owner.locator('h3', { hasText: new RegExp(`^${t}$`) }) }), names = (l) => l.locator('> li').evaluateAll((xs) => xs.map((x) => x.querySelector('.chip, b').textContent));
  for (const t of ['Sources', 'Exit Strategies', 'Non-Marketing Costs', 'Revenues Dropdowns']) { const list = card(t).locator('.sortlist').first(), was = await names(list); for (let k = 0; k < 2; k += 1) await list.locator('> li').nth(2 - k).getByTitle('Move up').click(); assert.deepEqual((await names(list)).slice(0, 3), [was[2], was[0], was[1]], t); }  // two quick clicks both count
  const first = (await names(card('Exit Strategies').locator('.sortlist')))[0]; await owner.waitForTimeout(600); await go(morgan, 'revenues'); await morgan.click('text=Add Deal'); await morgan.locator('dialog label', { hasText: /^Exit Strategy/ }).locator('input').click(); assert.equal(await morgan.locator('.g-pop.pick .g-item').first().textContent(), first); await morgan.keyboard.press('Escape'); await morgan.locator('dialog .dlg-top button').click();
});
test('a single 2026 Fix & Flip is asked about, and the answer shows everywhere', async () => {
  await go(owner, 'revenues'); const d = owner.locator('dialog'), f = (l) => d.locator('label', { hasText: l }).locator('input').first(), add = async (date, address, revenue) => { await owner.click('text=Add Deal'); await f('Date Closed').fill(date); await f('Address').fill(address); await f('Source').fill('Website SEO'); await f('Revenue').fill(revenue); await f('Exit Strategy').fill('Fix & Flip'); await d.getByRole('button', { name: 'Save', exact: true }).click(); await toast(owner, 'Deal added'); await d.waitFor({ state: 'detached' }); };
  await add('3/3/2026', '8 Lonely Flip Rd', '0'); await add('4/3/2026', '9 Pair Flip Rd', '0'); await add('5/3/2026', '9 Pair Flip Rd', '30000'); await owner.click('text=Open All'); const chip = (a, i = 0) => owner.locator('tbody tr', { hasText: a }).nth(i).locator('[data-l="Exit Strategy"] .chip').textContent(); assert.deepEqual([await chip('9 Pair Flip Rd'), await chip('9 Pair Flip Rd', 1), await chip('8 Lonely Flip Rd')], ['Fix & Flip Sale', 'Fix & Flip Purchase', 'Fix & Flip']);
  await go(owner, 'quality'); const box = owner.locator('.qual', { hasText: 'a purchase or a sale' }), more = box.getByText(/^Show /); await box.waitFor(); if (await more.count()) await more.click(); const item = box.locator('.qitem', { hasText: '8 Lonely Flip Rd' }); await item.getByText("It's A Purchase").click(); await toast(owner, 'Fixed'); await item.waitFor({ state: 'detached' }); await go(owner, 'revenues'); assert.equal(await chip('8 Lonely Flip Rd'), 'Fix & Flip Purchase');
});
test('an exit strategy and a person are renamed from Settings', async () => {
  await menu(owner, 'Settings'); const card = (t) => owner.locator('.card', { has: owner.locator('h3', { hasText: new RegExp(`^${t}$`) }) }), to = async (t, a, b) => { await card(t).locator('li', { hasText: a }).getByText('Rename', { exact: true }).click(); const i = owner.locator('dialog input'); await i.fill(b); if (process.env.SHOT) await owner.screenshot({ path: `${process.env.SHOT}-person.png` }); await i.press('Enter'); await toast(owner, `Renamed to ${b}`); await card(t).locator('li', { hasText: b }).waitFor(); };
  await go(morgan, 'projections'); const was = await profit(morgan); await to('Exit Strategies', 'Wholesale', 'Assignment'); await morgan.locator('main .chip', { hasText: 'Assignment' }).first().waitFor(); assert.equal(await profit(morgan), was); await to('Revenues Dropdowns', 'Casey Hart', 'Casey Stone');
  await go(morgan, 'revenues'); await morgan.click('text=Open All'); const seen = async (l) => new Set((await morgan.locator(`main tbody [data-l="${l}"]`).allTextContents()).map((x) => x.trim())), acq = await seen('ACQ'), exits = await seen('Exit Strategy'); assert.ok(acq.has('Casey Stone') && !acq.has('Casey Hart')); assert.ok(exits.has('Assignment') && !exits.has('Wholesale'));
  await to('Exit Strategies', 'Assignment', 'Wholesale');
});
test('renaming a source changes it on every page, for everyone, even in an unsaved plan', async () => {
  const OLD = 'Direct Mail', NEW = 'Direct Mail (Sample.com)'; await go(morgan, 'projections'); await next(morgan); await morgan.getByLabel(`One more: ${OLD} deals`).click(); const n = await num(morgan, `${OLD} deals`), money = await profit(morgan);
  await go(owner, 'settings'); await owner.locator('.sortlist li', { hasText: OLD }).getByText('Rename', { exact: true }).click(); const d = owner.locator('dialog'), i = d.locator('input'); await i.fill('Website SEO'); await i.press('Enter'); await d.locator('.g-error', { hasText: 'already in use' }).waitFor(); await i.fill(NEW); if (process.env.SHOT) await owner.screenshot({ path: `${process.env.SHOT}-rename.png` }); await i.press('Enter'); await toast(owner, `Renamed to ${NEW}`);
  await morgan.getByLabel(`${NEW} deals`, { exact: true }).waitFor(); assert.equal(await num(morgan, `${NEW} deals`), n); assert.equal(await profit(morgan), money); assert.equal(await morgan.getByLabel(`${OLD} deals`, { exact: true }).count(), 0);
  await morgan.getByTitle('Undo').click(); assert.equal(await num(morgan, `${NEW} deals`), n - 1); await go(morgan, 'costs'); await morgan.click('text=Open All'); const names = await morgan.locator('main tbody .chip').allTextContents(); assert.ok(names.includes(NEW) && !names.includes(OLD));
  await owner.locator('.g-toast button').click(); await owner.locator('.sortlist li', { hasText: OLD }).filter({ hasNotText: 'Sample.com' }).waitFor();
});
test('the same person in two windows: they stay quiet instead of setting each other off', async () => {
  const two = await open('owner', 'Demo Owner'); await two.waitForSelector('header nav a'); await two.waitForTimeout(700); let n = 0; for (const p of [owner, two]) p.on('request', (r) => { if (r.url().endsWith('/api/session')) n += 1; }); await two.waitForTimeout(1500); await two.context().close(); assert.ok(n <= 1, `${n} check-ins`);
});
test('no errors in any browser', () => assert.deepEqual(errors, []));
