// A profile with no handle keeps the card's shape (addendum 14, 3g): a neutral
// ring with the 4px cutout round the dashed placeholder, muted banner stripes,
// the first name in the handle's place, and one press on Pick a handle takes
// the person to the edit form (the dialog on desktop, /me/edit on the phone).
//
// Needs a signed-in account with no handle: a database the lane owns, never a
// shared one (see the probe catalogue entry).
export default async function ({ goto, page, press, check, width }) {
  await goto('/me');
  await page.waitForTimeout(2500);
  const layer = page
    .locator('[data-testid="profile-avatar-layer"]:visible')
    .first();
  const ring = layer.locator('[data-avatar-ring="neutral"]');
  check((await ring.count()) === 1, 'the avatar wears the neutral ring');
  if ((await ring.count()) !== 1) return;

  const look = await ring.evaluate((el) => ({
    bg: el.style.background,
    shadow: getComputedStyle(el).boxShadow,
    glyph: !!el.querySelector('[data-avatar-glyph="person"]'),
    dashed: getComputedStyle(el.firstElementChild).borderStyle,
  }));
  check(
    look.bg.includes('--fg-muted'),
    'the ring ramps to --fg-muted',
    look.bg,
  );
  check(/\b4px\b/.test(look.shadow), 'the cutout is 4px', look.shadow);
  check(look.glyph, 'the person glyph sits inside the ring');
  check(look.dashed === 'dashed', 'the placeholder is dashed', look.dashed);

  const banner = page.locator('[data-testid="profile-banner"]:visible').first();
  const image = await banner.evaluate((el) => el.style.backgroundImage);
  check(
    image.includes('--fg-muted') && !image.includes('--signal'),
    'the banner stripes are muted',
    image,
  );

  const link = page
    .locator('main a:visible, main button:visible, body a:visible')
    .filter({ hasText: /^Pick a handle$/ })
    .first();
  check((await link.count()) === 1, 'the second line is a Pick a handle link');
  if ((await link.count()) !== 1) return;
  await press(link);
  const opened = await page
    .waitForFunction(
      () =>
        location.pathname === '/me/edit' ||
        !!document.querySelector('[role="dialog"]'),
      null,
      { timeout: 6000 },
    )
    .then(() => true)
    .catch(() => false);
  check(
    opened,
    'one press opens the edit form',
    `path=${new URL(page.url()).pathname} width=${width}`,
  );
}
