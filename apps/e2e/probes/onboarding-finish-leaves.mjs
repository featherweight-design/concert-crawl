// One press on the tour's last-step CTA ("Start browsing") leaves the tour for
// its destination, even when that destination was visited mid-tour and the
// proxy bounced it back to the tour (Hugh's walk, 2026-11-28).
//
// Needs an account the proxy sends to the tour. On staging that is a new
// account; locally, run the dev server with the rule forced (see the probe
// catalogue entry). PROBE_SKIP_BOUNCE=1 skips the mid-tour visit (control).
const RETURN = '/events';
const TOUR = `/onboarding?return=${encodeURIComponent(RETURN)}`;
const LAST_STEP = 7; // FLOW in OnboardingShell.tsx: 'done' is the eighth step.
const STEP_INDEX_KEY = 'cc.onboarding.stepIndex';

export default async function ({ page, base, press, check }) {
  const origin = new URL(base).origin;
  const log = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.origin !== origin || url.pathname !== RETURN) return;
    const h = req.headers();
    log.push(
      `${req.method()} ${url.pathname}${url.search ? '?…' : ''} rsc=${h['rsc'] ?? '-'} prefetch=${h['next-router-prefetch'] ?? '-'} dest=${h['sec-fetch-dest'] ?? '-'}`,
    );
  });
  page.on('response', (res) => {
    const url = new URL(res.url());
    if (url.origin !== origin || url.pathname !== RETURN) return;
    log.push(`  -> ${res.status()} ${res.headers()['location'] ?? ''}`);
  });

  await page.goto(new URL(TOUR, base).href);
  if (process.env.PROBE_SKIP_BOUNCE !== '1') {
    // The walk's mid-tour step: type the destination into the address bar.
    await page.goto(new URL(RETURN, base).href);
    const bounced = new URL(page.url());
    check(
      bounced.pathname === '/onboarding',
      'a mid-tour visit to the destination is sent back to the tour',
      bounced.pathname + bounced.search,
    );
  }
  // Jump to the last step through the tour's own step mirror.
  await page.evaluate(
    ([key, idx]) => window.sessionStorage.setItem(key, String(idx)),
    [STEP_INDEX_KEY, LAST_STEP],
  );
  await page.reload();
  const cta = page.getByRole('button', { name: /start browsing/i }).first();
  await cta.waitFor({ state: 'visible', timeout: 30000 });
  // Let the Skip link's prefetches land, as they would for a person reading.
  await page.waitForLoadState('networkidle').catch(() => {});
  log.push('--- press');
  await press(cta);
  await page
    .waitForURL((url) => url.pathname === RETURN, { timeout: 15000 })
    .catch(() => {});
  const landed = new URL(page.url());
  const cookie = (await page.context().cookies()).find(
    (ck) => ck.name === 'cc_onboarded',
  );
  check(
    Boolean(cookie),
    'the press sets the cc_onboarded cookie',
    cookie ? 'set' : 'missing',
  );
  check(
    landed.pathname === RETURN,
    'one press on Start browsing leaves the tour for its destination',
    `${landed.pathname}${landed.search} | ${log.join(' | ')}`,
  );
}
