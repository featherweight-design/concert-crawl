// Staging-only: the admin side of open sign-up. Run from apps/e2e:
//   node probes/open-signup-staging.mjs <outDir> <soldOutEvent> <soldOutReport> <cancelledEvent> <cancelledReport>
// The two reports belong to a dummy fan. Credentials load in-process from
// apps/e2e/.env.local; nothing secret is printed.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const [OUT, E1, R1, E2, R2] = process.argv.slice(2);
if (!R2) throw new Error('outDir, two events and two reports are needed');
fs.mkdirSync(OUT, { recursive: true });
const WEB = 'https://staging.concertcrawl.app';
const API = 'https://api-staging.concertcrawl.app';
const req = createRequire(path.join(process.cwd(), 'package.json'));
const { chromium } = req('@playwright/test');
const imp = (file) => import(pathToFileURL(path.join(process.cwd(), file)).href);
const { signInWithClerk } = await imp('src/fixtures/auth.ts');
const { loadE2eEnvLocal } = await imp('src/fixtures/env-local.ts');
loadE2eEnvLocal();

let failed = 0;
const ok = (name, got, want) => {
  const same = JSON.stringify(got) === JSON.stringify(want);
  if (!same) failed += 1;
  console.log(same ? 'PASS' : 'FAIL', name, same ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const browser = await chromium.launch();
const acc = {};
for (const [role, prefix] of [['admin', 'E2E_AUDIT_ADMIN'], ['fan', 'E2E_AUDIT_USER']]) {
  const email = (process.env[`${prefix}_EMAIL`] ?? '').trim();
  const pw = (process.env[`${prefix}_PASSWORD`] ?? '').trim();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  try {
    await page.goto(`${WEB}/sign-in`, { waitUntil: 'domcontentloaded' });
    await signInWithClerk(page, email, pw);
    await page.goto(`${WEB}/events`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.Clerk?.session?.id, null, { timeout: 30000 });
    acc[role] = page;
    console.log(role, 'signed in');
  } catch (err) {
    console.log(role, 'SIGN-IN FAILED', String(err.message).split('\n')[0].replaceAll(email, '<email>').replaceAll(pw, '<pw>'));
    await browser.close();
    process.exit(2);
  }
}
const call = (role, method, url, body) =>
  acc[role].evaluate(
    async ([api, method, url, body]) => {
      const token = await window.Clerk.session.getToken();
      const res = await fetch(api + url, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: res.status, json };
    },
    [API, method, url, body],
  );
const admin = acc.admin;
const shot = (name) => admin.screenshot({ path: path.join(OUT, `${name}.png`) });
const setting = async () => (await call('admin', 'GET', '/v1/admin/settings')).json?.data?.approveReportsMyself;
const items = async () => (await call('admin', 'GET', '/v1/admin/needs-you?kind=show-report')).json?.data ?? [];
const live = async (id) => {
  const res = await call('fan', 'GET', `/v1/events/${id}`);
  const show = res.json?.data ?? res.json;
  return { status: show?.status, soldOut: Boolean(show?.soldOut ?? show?.isSoldOut ?? show?.soldOutReport) };
};
const before = await setting();
console.log('switch before', before);

try {
  // Names
  const avail = async (handle) => (await call('fan', 'GET', `/v1/users/handle-availability?handle=${handle}`)).json?.data;
  ok('a rude handle is refused', await avail('shithead'), { available: false, reason: 'not_allowed' });
  ok('an ordinary handle is free', (await avail('larimer_test_zz'))?.available, true);

  // New poster
  await admin.goto(`${WEB}/admin/people/invite-codes/posters`, { waitUntil: 'domcontentloaded' });
  await admin.waitForTimeout(3000);
  await shot('posters-before');
  await admin.getByRole('button', { name: /new poster/i }).first().click();
  const form = admin.getByTestId('new-poster-code');
  ok('the form asks only where it is going', [await form.locator('input').count(), /seat|expire/i.test(await form.innerText())], [1, false]);
  await form.locator('input').fill('Staging test, please ignore');
  await shot('poster-form');
  await form.getByRole('button', { name: 'Add and preview' }).click();
  await form.waitFor({ state: 'detached', timeout: 20000 });
  await admin.waitForTimeout(2000);
  await shot('poster-made');
  const body = await admin.locator('main').innerText();
  console.log('POSTER PAGE:', body.replace(/\s+/g, ' ').slice(0, 1500));
  const codes = (await call('admin', 'GET', '/v1/admin/people/invite-codes')).json?.data ?? [];
  const list = Array.isArray(codes) ? codes : (codes.codes ?? codes.items ?? []);
  const mine = list.find((row) => row.label === 'Staging test, please ignore');
  console.log('new code', mine?.code ?? 'NOT IN API LIST', 'scans', mine?.scanCount);

  // Show report switch, through the page
  await admin.goto(`${WEB}/admin/events`, { waitUntil: 'domcontentloaded' });
  const toggle = admin.getByRole('switch', { name: 'Approve every show report myself' });
  await toggle.waitFor({ timeout: 20000 });
  ok('switch starts off', await toggle.getAttribute('aria-checked'), String(before));
  if (!before) await toggle.click();
  await admin.waitForTimeout(1500);
  await shot('events-switch-on');
  ok('switch saved on', await setting(), true);

  // Two fans confirm each report
  for (const [event, report] of [[E1, R1], [E2, R2]]) {
    const one = await call('fan', 'POST', `/v1/events/${event}/reports/${report}/confirm`, {});
    ok('first confirm', [one.status, one.json?.data?.resolved], [200, false]);
    ok('not in Needs you yet', (await items()).some((row) => row.key === `show-report:${report}`), false);
    const two = await call('admin', 'POST', `/v1/events/${event}/reports/${report}/confirm`, {});
    ok('second confirm holds it', [two.status, two.json?.data?.confirmsCount, two.json?.data?.resolved], [200, 2, false]);
    ok('now in Needs you', (await items()).some((row) => row.key === `show-report:${report}`), true);
  }
  ok('cancelled show untouched while held', (await live(E2)).status, 'upcoming');
  ok('sold-out show untouched while held', await live(E1), { status: 'upcoming', soldOut: false });
  await admin.goto(`${WEB}/admin/needs-you?kind=show-report`, { waitUntil: 'domcontentloaded' });
  await admin.waitForTimeout(4000);
  await shot('needs-you');
  console.log('NEEDS YOU:', (await admin.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 1500));

  const answer = (report, slug) => call('admin', 'POST', `/v1/admin/needs-you/items/${encodeURIComponent(`show-report:${report}`)}/answer`, { answer: slug });
  ok('approve sold out', (await answer(R1, 'approve_report')).status, 200);
  console.log('sold-out show after approve', JSON.stringify(await live(E1)));
  const down = await answer(R2, 'turn_down_report');
  ok('turn down cancelled', down.status, 200);
  ok('turned down show stays on', (await live(E2)).status, 'upcoming');
  ok('undo puts it back', [(await call('admin', 'POST', `/v1/admin/needs-you/answers/${down.json?.data?.auditId}/undo`)).status, (await items()).some((row) => row.key === `show-report:${R2}`)], [200, true]);
  ok('turn down again', (await answer(R2, 'turn_down_report')).status, 200);
  ok('Needs you is clear of both', (await items()).filter((row) => row.key.endsWith(R1) || row.key.endsWith(R2)).length, 0);
} catch (err) {
  failed += 1;
  console.log('STOPPED', String(err.message).slice(0, 600));
  await shot('stopped').catch(() => undefined);
} finally {
  await call('admin', 'PATCH', '/v1/admin/settings', { approveReportsMyself: before === true });
  ok('switch put back', await setting(), before === true);
  await browser.close();
  console.log('FAILED', failed);
}
