// Invite landing venue tiles: the phone row (up to eight tiles) sits on one
// line at every phone width, 320 included, as the board draws it. Below 360 the
// page sides are 16px like the header, so 8 x 30px tiles and 7 x 6px gaps
// (282px) fit the 288px column instead of wrapping seven plus one, and the show
// fan stays flush with both screen edges.
export const signedOut = true;
export const widths = ['xs', 'phone'];

export default async function ({ goto, page, check }) {
  await goto('/');
  const row = page.locator('[data-testid="invite-venue-tiles"]');
  await row.waitFor({ timeout: 15000 });
  const seen = await row.evaluate((el) => {
    const all = [...el.children];
    const tiles = all.filter(
      (child) => child.getBoundingClientRect().width > 0,
    );
    const tops = new Set(
      tiles.map((tile) => Math.round(tile.getBoundingClientRect().top)),
    );
    const box = el.getBoundingClientRect();
    const fan = el
      .closest('main')
      .querySelector(':scope > div[class*="-mx-"]')
      .getBoundingClientRect();
    return {
      all: all.length,
      tiles: tiles.length,
      rows: tops.size,
      rowLeft: Math.round(box.left),
      rowRight: Math.round(box.right),
      fanLeft: Math.round(fan.left),
      fanRight: Math.round(fan.right),
      view: window.innerWidth,
    };
  });
  check(
    seen.tiles === Math.min(8, seen.all) && seen.tiles >= 2,
    'a phone shows up to eight tiles',
    `tiles=${seen.tiles} of ${seen.all}`,
  );
  check(seen.rows === 1, 'the tiles share one row', `rows=${seen.rows}`);
  check(
    seen.rowLeft >= 0 && seen.rowRight <= seen.view,
    'the tile row stays inside the screen',
    `left=${seen.rowLeft} right=${seen.rowRight} view=${seen.view}`,
  );
  check(
    seen.fanLeft === 0 && seen.fanRight === seen.view,
    'the show fan stays flush with both edges',
    `left=${seen.fanLeft} right=${seen.fanRight} view=${seen.view}`,
  );
}
