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
  const cell = (p) => p.locator('tbody tr').first().locator('.cell').last(), before = await cell(owner).textContent();
  await cell(owner).click(); await owner.keyboard.type('lots'); await owner.keyboard.press('Enter'); await owner.waitForSelector('.celled .g-error'); await owner.keyboard.press('Escape');
  assert.equal(await cell(owner).textContent(), before);
  await cell(owner).click(); await owner.keyboard.type('4321.5'); await owner.keyboard.press('Enter');
  await morgan.waitForFunction(() => document.querySelector('tbody tr .l + td:not(.l) .cell')?.textContent === '$4,321.50');
});
test('delete with undo', async () => {
  const n = async () => (await owner.locator('.stat b').first().textContent()), was = await n();
  await owner.getByLabel('Delete row').first().click(); await toast(owner, '1 row deleted'); assert.notEqual(await n(), was);
  await owner.locator('.g-toast button').click(); await owner.waitForFunction((x) => document.querySelector('.stat b').textContent === x, was);
});
test('a new deal changes the projections page live', async () => {
  await go(morgan, 'projections'); const before = await tile(morgan, 'Revenue So Far').catch(() => null);
  await go(owner, 'revenues'); await owner.click('text=Add Deal'); const d = owner.locator('dialog'), f = (l) => d.locator('label', { hasText: l }).locator('input').first();
  await d.getByRole('button', { name: 'Save', exact: true }).click(); await d.locator('text=Revenue is needed.').waitFor();
  const today = await owner.evaluate(() => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format());
  await f('Date Closed').fill(today); await f('Address').fill('77 Test Way'); await f('Source').fill('Website SEO'); await f('Revenue').fill('100000'); await f('Exit Strategy').fill('Wholesale'); await owner.keyboard.press('Escape');
  await d.getByRole('button', { name: 'Save', exact: true }).click(); await toast(owner, 'Deal added');
  if (before) await morgan.waitForFunction((x) => ![...document.querySelectorAll('.tile')].some((t) => t.textContent.includes('Revenue So Far') && t.textContent.includes(x)), before);
});
test('projections: type, apply, save, and a conflict is caught', async () => {
  await go(owner, 'projections'); const row = (p) => p.locator('table.edit').first().locator('tbody tr').first(), name = await row(owner).locator('td').first().textContent();
  await typeIn(owner, `${name} deals`, 11); assert.ok(await owner.getByRole('button', { name: 'Save', exact: true }).isDisabled()); await owner.click('text=Apply Changes');
  assert.equal(await owner.getByLabel(`${name} deals`, { exact: true }).inputValue(), '11'); assert.match(await row(owner).textContent(), /Deals/);
  await typeIn(morgan, `${name} deals`, 5); await morgan.click('text=Apply Changes');
  await owner.getByRole('button', { name: 'Save', exact: true }).click(); await toast(owner, 'Saved version #1');
  await morgan.waitForSelector('text=saved version #1 while you were working'); assert.equal(await morgan.getByLabel(`${name} deals`, { exact: true }).inputValue(), '5');
  await morgan.getByRole('button', { name: 'Save', exact: true }).click(); await morgan.click('text=Save Mine On Top'); await toast(morgan, 'Saved version #2');
  await owner.waitForFunction((l) => document.querySelector(`[aria-label="${l}"]`).value === '5', `${name} deals`);  // not editing, so it follows
  await owner.click('text=Saved Versions'); await owner.locator('dialog tbody tr').nth(1).locator('button').click(); assert.equal(await owner.getByLabel(`${name} deals`, { exact: true }).inputValue(), '11'); await owner.click('button:has-text("Discard")');
});
test('reorder by dragging', async () => {
  await owner.click('text=Reorder Sources'); const items = owner.locator('.sortlist li'), first = await items.nth(0).locator('.t').textContent(), a = await items.nth(0).locator('.grip').boundingBox(), b = await items.nth(2).boundingBox();
  await owner.mouse.move(a.x + 8, a.y + 8); await owner.mouse.down(); await owner.mouse.move(a.x + 8, b.y + 20, { steps: 6 }); await owner.mouse.up(); assert.equal(await items.nth(2).locator('.t').textContent(), first); await owner.click('dialog >> text=Done'); await owner.click('button:has-text("Discard")');
});
test('upload: names and phones are ignored, repeats skipped, and it can be undone', async () => {
  await go(owner, 'kpis'); const csv = 'Date,Date Created,Full Name,Phone,KPI,Source,Property Address,GHL Link\n,12/1/2026,"Doe, Jane",555-0100,Lead,Website SEO,"1 A St, City",https://x/contacts/detail/abc\n,12/2/2026,Sam,555,Lead,Website SEO,2 A St,\n,bad,Sam,5,Lead,Website SEO,3 A St,\n';
  const paste = async () => { await owner.click('button:has-text("Upload")'); await owner.locator('dialog textarea').waitFor(); await owner.evaluate((t) => { const dt = new DataTransfer(); dt.setData('text/plain', t); document.querySelector('dialog textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, csv); };
  let sent = ''; owner.on('request', (r) => { if (r.url().endsWith('/api/rows')) sent += r.postData(); });
  await paste(); await owner.waitForSelector('text=Ignored columns: Full Name, Phone'); await owner.waitForSelector('text=Row 4: Date Created'); await owner.click('text=Add 2 Rows'); await toast(owner, '2 rows added'); assert.ok(!/Doe|555|contacts/.test(sent)); assert.match(sent, /"lk":"[0-9a-f]{16}"/);
  await paste(); await owner.waitForSelector('text=Skip 2 rows'); assert.ok(await owner.locator('dialog >> text=Add 0 Rows').isDisabled()); await owner.locator('dialog .dlg-top button').click();
  await go(owner, 'history'); await owner.locator('text=Undo Upload').first().click(); await owner.locator('dialog, .g-window').getByText('Undo Upload', { exact: true }).click(); await toast(owner, '2 rows taken out');
});
test('post a month', async () => {
  await go(owner, 'costs'); await owner.click('text=Post A Month'); await owner.locator('dialog select').selectOption({ index: 0 }); await owner.click('text=Fill Blanks With $0'); await owner.locator('dialog button', { hasText: /^Save \d+ Costs$/ }).click(); await toast(owner, 'costs added for');
});
test('the access panel: a Team Leader gets just what they are given, live', async () => {
  const alex = await open('alex', 'Alex Stone'); await alex.waitForSelector("text=doesn't have access");
  await go(owner, 'access'); await owner.getByLabel('lead revenues').selectOption('edit'); await owner.getByLabel('lead funnel').selectOption('view'); await owner.click('text=Save Access'); await toast(owner, 'Access saved');
  await alex.waitForSelector('header nav a'); assert.deepEqual(await alex.locator('header nav a').allTextContents(), ['Revenues', 'Funnel']);
  await go(alex, 'funnel'); await alex.waitForSelector('text=All Stages'); assert.ok(!/Cost Vs Profit|Cost \/ Stage|Profit \/ Stage/.test(await alex.textContent('main')));
  await owner.getByLabel('lead revenues').selectOption('none'); await owner.getByLabel('lead funnel').selectOption('none'); await owner.click('text=Save Access'); await alex.waitForSelector("text=doesn't have access"); await alex.context().close();
});
test('someone outside the Hub gets the same access as managers in one click', async () => {
  await go(owner, 'access'); await owner.getByPlaceholder('Add a person').fill('new.boss@totalchb.com'); await owner.click('text=Add Person'); await owner.click('text=Same As Managers'); await owner.click('text=Save Access'); await toast(owner, 'Access saved');
  const boss = await open('new.boss', 'New Boss'); await boss.waitForSelector('header nav a'); assert.equal(await boss.locator('header nav a').count(), 8); await boss.click('[aria-label="Your menu"]'); await boss.waitForSelector('text=Access Panel');
  if (process.env.SHOT) { await owner.waitForTimeout(300); await owner.screenshot({ path: process.env.SHOT }); } await boss.context().close();
});
test('no errors in any browser', () => assert.deepEqual(errors, []));
