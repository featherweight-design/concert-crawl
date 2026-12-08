// The in-app error page (inside the app shell) keeps its phone layout until
// 1024px, the shell's own breakpoint, and splits from there (addendum 11,
// boards 01/in-app-d and 01/in-app-1024-d). Measured at 900, 960, 1023 and
// 1024: the card and the actions never overlap, the copy is one column, the
// error ID does not break per character, the actions clear the bottom nav
// below 1024, and from 1024 the layout is split with a 440px card.
//
// Loads /probe-throw/in-app, a signed-in page that always throws under (main)
// outside production. PROBE_THROW_ROUTE overrides.
const ROUTE = process.env.PROBE_THROW_ROUTE || '/probe-throw/in-app';

const WIDTHS = [900, 960, 1023, 1024];

// The runner's own widths do not include the band edges, so the probe sets
// its own on every call and restores the viewport it was given.
export default async function (ctx) {
  const original = ctx.page.viewportSize();
  for (const vw of WIDTHS) {
    await ctx.page.setViewportSize({ width: vw, height: 900 });
    await measure(ctx, vw);
  }
  if (original) await ctx.page.setViewportSize(original);
}

async function measure({ page, base, check }, vw) {
  // The route's own status is 500 by design, so the runner's goto (which
  // rejects non-2xx) is not used; a 404 means production, or no route.
  const res = await page.goto(new URL(ROUTE, base).href);
  check(
    res?.status() !== 404,
    `${ROUTE} exists on this deploy at ${vw}`,
    `status=${res?.status()}`,
  );
  const root = page.locator('[data-testid="standalone-error"]');
  await root.waitFor({ timeout: 15000 });
  const heading = root.getByRole('heading').first();
  await heading.waitFor();
  const card = page.locator('[data-testid="error-tell-us-card"]');
  await card.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const metrics = await page.evaluate(() => {
    const box = (el) => {
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return {
        l: rect.left,
        r: rect.right,
        t: rect.top,
        b: rect.bottom,
        w: rect.width,
        h: rect.height,
      };
    };
    const page = document.querySelector('[data-testid="standalone-error"]');
    const copy = page.querySelector('.cc-se-copy');
    const actions = page.querySelector('.cc-se-actions');
    const cardEl = document.querySelector('[data-testid="error-tell-us-card"]');
    const chip = page.querySelector('.cc-se-chip');
    const id = chip?.querySelector('.cc-se-copy-btn');
    const nav = [...document.querySelectorAll('nav')].find(
      (navEl) =>
        getComputedStyle(navEl).position === 'fixed' &&
        navEl.getBoundingClientRect().bottom >= innerHeight - 1,
    );
    const navVisible = Boolean(nav && getComputedStyle(nav).display !== 'none');
    return {
      copy: box(copy),
      actions: box(actions),
      card: box(cardEl),
      chip: box(chip),
      idHeight: id ? id.getBoundingClientRect().height : null,
      idFont: id
        ? parseFloat(getComputedStyle(id).lineHeight) ||
          parseFloat(getComputedStyle(id).fontSize) * 1.3
        : null,
      navTop: navVisible ? nav.getBoundingClientRect().top : null,
      docBottom: document.documentElement.scrollHeight,
      overflow:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
      padBottom: parseFloat(getComputedStyle(page).paddingBottom),
    };
  });
  const tag = `@${vw}`;
  const saw = JSON.stringify(metrics);
  const overlap = (boxA, boxB) =>
    boxA &&
    boxB &&
    boxA.l < boxB.r &&
    boxB.l < boxA.r &&
    boxA.t < boxB.b &&
    boxB.t < boxA.b;
  check(metrics.overflow <= 0, `${tag}: no sideways scroll`, saw);
  check(
    !overlap(metrics.card, metrics.actions),
    `${tag}: card and actions do not overlap`,
    saw,
  );
  check(!overlap(metrics.card, metrics.copy), `${tag}: card and copy do not overlap`, saw);
  if (metrics.idHeight !== null) {
    check(
      metrics.idHeight < 2.5 * metrics.idFont,
      `${tag}: error ID does not break per character`,
      saw,
    );
  }
  if (vw < 1024) {
    // Phone layout: one column, the card under the copy, and room under the actions for the shell's bottom nav.
    check(
      metrics.card.t >= metrics.copy.b - 1,
      `${tag}: phone layout stacks the card under the copy`,
      saw,
    );
    check(
      Math.abs(metrics.card.l - metrics.copy.l) < 2 && Math.abs(metrics.card.w - metrics.copy.w) < 2,
      `${tag}: card fills the copy's column, not a 440px split`,
      saw,
    );
    // The 80px foot clears the fixed 52px bottom nav (the nav is drawn here).
    check(metrics.padBottom >= 80, `${tag}: page foot clears the bottom nav`, saw);
    if (metrics.navTop !== null) {
      check(
        metrics.actions.b <= metrics.navTop,
        `${tag}: actions sit above the bottom nav`,
        saw,
      );
    }
  } else {
    check(
      Math.abs(metrics.card.w - 440) <= 2,
      `${tag}: split layout with a 440px card`,
      saw,
    );
    check(metrics.card.l >= metrics.copy.r - 1, `${tag}: card sits beside the copy`, saw);
  }
}
