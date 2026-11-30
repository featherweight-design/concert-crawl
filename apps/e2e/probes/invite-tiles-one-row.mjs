// Invite landing venue tiles: the phone row (eight tiles) sits on one line at
// every phone width, 320 included, as the board draws it. Below 360 the page
// sides are 16px like the header, so 8 x 30px tiles and 7 x 6px gaps (282px)
// fit the 288px column instead of wrapping seven plus one.
export const signedOut = true;
export const widths = ['xs', 'phone'];

export default async function ({ goto, page, check }) {
  await goto('/');
  const row = page.locator('[data-testid="invite-venue-tiles"]');
  await row.waitFor({ timeout: 15000 });
  const seen = await row.evaluate((el) => {
    const tiles = [...el.children].filter(
      (child) => child.getBoundingClientRect().width > 0,
    );
    const tops = new Set(
      tiles.map((tile) => Math.round(tile.getBoundingClientRect().top)),
    );
    return { tiles: tiles.length, rows: tops.size };
  });
  check(seen.tiles === 8, 'eight tiles show on a phone', `tiles=${seen.tiles}`);
  check(seen.rows === 1, 'the tiles share one row', `rows=${seen.rows}`);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  check(overflow <= 0, 'the page does not scroll sideways', `over=${overflow}`);
}
