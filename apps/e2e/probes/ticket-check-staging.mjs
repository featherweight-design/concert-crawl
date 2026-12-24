// Staging-only: the artist name lock and Check now, signed in as the test
// admin. Run from the repo's apps/e2e folder:
//   node probes/ticket-check-staging.mjs <show id that already has a check>
// Credentials load in-process from apps/e2e/.env.local; none is printed.
// It locks one artist's unchanged name and unlocks it again. It opens a price
// check on the show with two test accounts, looks at it in Needs you and on
// Prices, and withdraws both prices. It then looks once, as our crawler, at
// two pages that gave no price, to see how they write one.
import { chromium, devices } from '@playwright/test';
import { signIn } from '../src/fwd/sign-in.mjs';

process.env.CONTACT_SHEET_ROLE = 'admin';
const WEB = 'https://staging.concertcrawl.app';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
let API = null;
page.on('request', (request) => {
  const url = new URL(request.url());
  if (url.pathname.startsWith('/v1/') && !/clerk/.test(url.host)) API ??= url.origin;
});
page.on('pageerror', (err) => console.log('PAGE ERROR', err.message.slice(0, 200)));
const step = async (name, run) => {
  try {
    console.log('OK  ', name, (await run()) ?? '');
  } catch (err) {
    console.log('FAIL', name, String(err.message).split('\n').slice(0, 3).join(' ').slice(0, 300));
  }
};
const need = (truth, words) => {
  if (!truth) throw new Error(words);
};
const settle = async (row) => {
  const until = Date.now() + 90_000;
  for (;;) {
    const text = (await row.innerText()).replace(/\s+/g, ' ');
    if (!text.includes('Checking')) return text;
    if (Date.now() > until) throw new Error(`still checking: ${text}`);
    await page.waitForTimeout(1000);
  }
};

await signIn(page, { baseUrl: WEB });
await page.goto(`${WEB}/admin/artists?tab=matched`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.Clerk?.session?.id, null, { timeout: 30_000 });
await page.waitForTimeout(6000);
console.log('API', API);
if (!API || new URL(API).host === 'api.concertcrawl.app') {
  console.log('Not the staging API; stopping.');
  await browser.close();
  process.exit(2);
}
const callOn = (tab, method, path, json) =>
  tab.evaluate(
    async ([api, verb, to, data]) => {
      const token = await window.Clerk.session.getToken();
      const res = await fetch(api + to, {
        method: verb,
        headers: { Authorization: `Bearer ${token}`, ...(data ? { 'Content-Type': 'application/json' } : {}) },
        ...(data ? { body: JSON.stringify(data) } : {}),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    [API, method, path, json ?? null],
  );
const call = (method, path, json) => callOn(page, method, path, json);

let artist = '';
await step('open Change name on an unlocked artist', async () => {
  await page.getByRole('tab', { name: /^Matched/ }).first().click();
  const buttons = page.getByRole('button', { name: /^More for / });
  await buttons.first().waitFor({ timeout: 20_000 });
  for (let i = 0; i < Math.min(8, await buttons.count()); i++) {
    const row = page.locator('li, tr, [role="row"]').filter({ has: buttons.nth(i) }).last();
    if (/Name locked/.test(await row.innerText())) continue;
    artist = ((await buttons.nth(i).getAttribute('aria-label')) ?? '').replace('More for ', '');
    await buttons.nth(i).click();
    await page.getByRole('menuitem', { name: /Change name/ }).click();
    await page.getByRole('dialog').waitFor();
    return artist;
  }
  throw new Error('no unlocked artist in the first 8');
});
await step('Lock name (unchanged)', async () => {
  await page.getByRole('dialog').getByRole('button', { name: 'Lock name' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 15_000 });
  await page.getByText('Name locked').first().waitFor({ timeout: 10_000 });
});
await step('Unlock puts it back', async () => {
  await page.getByRole('button', { name: `More for ${artist}`, exact: true }).click();
  await page.getByRole('menuitem', { name: /Change name/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText(/^Locked since/).waitFor();
  await dialog.getByRole('button', { name: 'Unlock' }).click();
  await dialog.getByText('Saving locks it, so the name repair leaves it alone.').waitFor({ timeout: 15_000 });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

// A price check on a show whose page was already read: no request to a seller.
const SHOW = process.argv[2];
const title = (await call('GET', `/v1/events/${SHOW}`)).body?.data?.title ?? '';
process.env.CONTACT_SHEET_ROLE = 'user';
const fanTab = await (await browser.newContext()).newPage();
await signIn(fanTab, { baseUrl: WEB });
await fanTab.goto(`${WEB}/events`, { waitUntil: 'domcontentloaded' });
await fanTab.waitForFunction(() => window.Clerk?.session?.id, null, { timeout: 30_000 });
const made = [];
await step(`open a price check on ${title}`, async () => {
  const price = await callOn(fanTab, 'POST', `/v1/events/${SHOW}/price-submissions/batch`, {
    vendor: 'AXS', howFound: 'saw_listing', sourceCategory: 'standard', tiers: [{ tier: 'GA', priceMin: 41 }],
  });
  need(price.status === 201, `price ${price.status} ${price.body?.error}`);
  const id = price.body.data[0].id;
  made.push([fanTab, id]);
  const approved = await call('POST', `/v1/admin/prices/submissions/${id}/approve`, {});
  need(approved.status === 200, `approve ${approved.status}`);
  const update = await call('POST', `/v1/submissions/${id}/dispute`, { floor: 37 });
  need(update.status === 201, `dispute ${update.status} ${update.body?.error}`);
  made.push([page, update.body.data.id]);
});
for (const [name, options] of [
  ['desktop', { viewport: { width: 1440, height: 900 } }],
  ['phone', { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } }],
]) {
  for (const [where, path] of [['Needs you', '/admin/needs-you'], ['Prices', '/admin/prices?tab=checks']]) {
    await step(`${where} on ${name} shows the check`, async () => {
      const other = await browser.newContext({ ...options, storageState: await context.storageState() });
      const tab = await other.newPage();
      await tab.goto(WEB + path, { waitUntil: 'domcontentloaded' });
      const item = tab.getByText(title).first();
      await item.waitFor({ timeout: 30_000 });
      if (where === 'Needs you') await item.click();
      await tab.getByText(/From \$36\.62/).first().waitFor({ timeout: 15_000 });
      const wide = await tab.evaluate(() => document.documentElement.scrollWidth);
      need(wide <= options.viewport.width, `scrolls sideways: ${wide}`);
      const texts = await tab.getByTestId('ticket-page-check').allInnerTexts();
      await other.close();
      return texts.map((text) => text.replace(/\s+/g, ' ')).join(' | ');
    });
  }
}
for (const [tab, id] of made.reverse()) {
  console.log('cleanup', id, (await callOn(tab, 'DELETE', `/v1/submissions/${id}`)).status);
}
await browser.close();

for (const url of [
  'https://www.etix.com/ticket/p/74599349/hole-milk-welijah-lopez-safekeeper-denver-larimer-lounge?partner_id=100',
  'https://holdmyticket.com/tickets/469002',
]) {
  await new Promise((resolve) => setTimeout(resolve, 4000));
  const res = await fetch(url, { headers: { 'User-Agent': 'ConcertCrawl/1.0 (+https://concertcrawl.app/bot)' } });
  const html = await res.text();
  console.log('PAGE', url, res.status, res.url, 'length', html.length);
  for (const block of html.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    console.log('  LD', block[1].replace(/\s+/g, ' ').slice(0, 900));
  }
  let shown = 0;
  for (const hit of html.matchAll(/\$\s?\d|price/gi)) {
    if (shown++ >= 14) break;
    console.log('  AT', html.slice(Math.max(0, hit.index - 90), hit.index + 90).replace(/\s+/g, ' '));
  }
}
