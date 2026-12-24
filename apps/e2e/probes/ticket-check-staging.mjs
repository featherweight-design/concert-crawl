// Staging-only: the artist name lock and Check now, signed in as the test
// admin. Run from the repo's apps/e2e folder:
//   node probes/ticket-check-staging.mjs <event id>...
// Credentials load in-process from apps/e2e/.env.local; none is printed.
// It locks one artist's unchanged name and unlocks it again, and reads each
// given show's ticket page once.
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
const call = (method, path) =>
  page.evaluate(
    async ([api, verb, to]) => {
      const token = await window.Clerk.session.getToken();
      const res = await fetch(api + to, { method: verb, headers: { Authorization: `Bearer ${token}` } });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    [API, method, path],
  );

let artist = '';
await step('open Change name on an unlocked artist', async () => {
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

await step('Prices, Price checks: Check now', async () => {
  await page.goto(`${WEB}/admin/prices?tab=checks`, { waitUntil: 'domcontentloaded' });
  const row = page.getByTestId('ticket-page-check').first();
  await row.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  const before = (await row.innerText()).replace(/\s+/g, ' ');
  const button = row.getByRole('button');
  if ((await button.count()) === 0) return `no button: ${before}`;
  await button.click();
  await row.getByText('Checking…').waitFor({ timeout: 5000 });
  return `${before} => ${await settle(row)}`;
});
for (const [name, options] of [
  ['desktop', { viewport: { width: 1440, height: 900 } }],
  ['phone', { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } }],
]) {
  await step(`Needs you on ${name} shows the same result`, async () => {
    const other = await browser.newContext({ ...options, storageState: await context.storageState() });
    const tab = await other.newPage();
    await tab.goto(`${WEB}/admin/needs-you`, { waitUntil: 'domcontentloaded' });
    await tab.getByText('Great Lake Swimmers').first().click({ timeout: 30_000 });
    const row = tab.getByTestId('ticket-page-check').first();
    await row.waitFor({ timeout: 15_000 });
    await tab.waitForTimeout(2500);
    const wide = await tab.evaluate(() => document.documentElement.scrollWidth);
    need(wide <= options.viewport.width, `scrolls sideways: ${wide}`);
    const text = (await row.innerText()).replace(/\s+/g, ' ');
    await other.close();
    return text;
  });
}
for (const id of process.argv.slice(2)) {
  await step(`read ${id}`, async () => {
    const started = await call('POST', `/v1/admin/ticket-checks/${id}`);
    const from = Date.now();
    let check = started.body?.data?.check;
    while (check?.state === 'checking' && Date.now() - from < 90_000) {
      await page.waitForTimeout(3000);
      check = (await call('GET', `/v1/admin/ticket-checks/${id}`)).body?.data?.check;
    }
    return `${started.status} ${Math.round((Date.now() - from) / 1000)}s ${JSON.stringify(check)}`;
  });
}
await browser.close();
