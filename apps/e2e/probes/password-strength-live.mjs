// The strength panel under the reset step's new password reads the password
// as it is typed: the estimator's chunk is not fetched before the field is
// used, no segment and no word under 8 characters, Weak for a common word,
// Good or Strong for a passphrase, and the polite line speaks once typing
// pauses. Sign-up's /sign-up/new hosts the same NewPasswordField, but stays
// invite gated until the cutover, so the reset step is the reachable host.
//
// Signed out, on /sign-in/forgot, against a dev server on Clerk's DEVELOPMENT
// instance only. The one press is "Send code" for a `+clerk_test` address
// (PROBE_RESET_EMAIL), which Clerk never mails; the flow shows the reset step
// whether or not the address has an account. Save is never pressed, so no
// password changes.
//
// Mutation that fails it: in NewPasswordField, pass `reading={unscored(value)}`
// to StrengthPanel (the estimator never reaches the panel).
export const signedOut = true;

const EMAIL = process.env.PROBE_RESET_EMAIL || 'strength-probe+clerk_test@example.com';

const read = (page) =>
  page.evaluate(() => {
    const meter = document.querySelector('[data-strength]');
    return {
      state: meter?.getAttribute('data-strength') ?? null,
      lit: meter ? meter.querySelectorAll('[data-on]').length : -1,
      word: meter?.nextElementSibling?.textContent ?? null,
      met: [...document.querySelectorAll('#password-strength li')].map((li) =>
        li.hasAttribute('data-met'),
      ),
      live: document.querySelector('[data-strength-live]')?.textContent ?? null,
    };
  });

export default async function ({ page, base, goto, onPage, check }) {
  // A chunk counts when its body carries the zxcvbn modules. Chunk names say
  // nothing: Turbopack names them by hash, and fetches a ~1 KB async-loader
  // stub named after strength-estimator.ts with the page, which holds no code.
  // Clerk's own scripts mention zxcvbn too, so only this origin counts.
  const chunks = [];
  page.on('response', async (res) => {
    if (res.request().resourceType() !== 'script' || !res.url().startsWith(base)) return;
    const body = await res.text().catch(() => '');
    if (body.includes('@zxcvbn-ts')) chunks.push(res.url());
  });
  await goto('/sign-in/forgot');
  await onPage('input[type="email"]').fill(EMAIL);
  await onPage('button[type="submit"]').click();
  const field = onPage('input[autocomplete="new-password"]');
  await field.waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(500);
  check(chunks.length === 0, 'no estimator chunk before the field is used', `requests=${chunks.length}`);

  const start = await read(page);
  check(
    start.lit === 0 && start.word === '' && start.met.join() === 'false,false,false',
    'empty: no segment, no word, three open guides',
    JSON.stringify(start),
  );

  await field.focus();
  await field.pressSequentially('abc1', { delay: 30 });
  const short = await read(page);
  check(
    short.lit === 0 && short.word === '' && short.met.join() === 'false,true,false',
    'under 8: no word, the number guide ticks',
    JSON.stringify(short),
  );

  await field.fill('');
  await field.pressSequentially('password', { delay: 30 });
  await page
    .waitForFunction(() => document.querySelector('[data-strength]')?.getAttribute('data-strength') === 'weak', null, { timeout: 10000 })
    .catch(() => {});
  const weak = await read(page);
  check(weak.lit === 1 && weak.word === 'Weak', 'a common word reads Weak', JSON.stringify(weak));

  await field.fill('');
  await field.pressSequentially('copper fox casts ninety', { delay: 20 });
  await page
    .waitForFunction(
      () => ['good', 'strong'].includes(document.querySelector('[data-strength]')?.getAttribute('data-strength') ?? ''),
      null,
      { timeout: 10000 },
    )
    .catch(() => {});
  const strong = await read(page);
  check(strong.lit >= 2 && /^(Good|Strong)$/.test(strong.word ?? ''), 'a passphrase reads Good or Strong', JSON.stringify(strong));
  check(chunks.length > 0, 'the estimator loaded once the field was used', `requests=${chunks.length}`);

  await page
    .waitForFunction(() => (document.querySelector('[data-strength-live]')?.textContent ?? '') !== '', null, { timeout: 3000 })
    .catch(() => {});
  const spoken = await read(page);
  check(/of 3 done\.$/.test(spoken.live ?? ''), 'the polite line speaks after a pause', `live=${spoken.live}`);
}
