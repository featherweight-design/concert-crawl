// Browse has no drag-down loader: a finger dragged down from the top of the
// page starts no "Loading shows" zone and the page's own touchmove is not
// cancelled (so it cannot fight the other scroll movements). Reaching more
// shows is the Load more button's job (EventsList.load-more.test.tsx; the
// seeded list is under one page, so the probe does not draw it).
export const widths = ['xs', 'phone'];

export default async function ({ goto, page, check }) {
  await goto('/events');
  // Let the page hydrate: a gesture listener only exists after that.
  await page.waitForTimeout(3000);
  await page.evaluate(() => window.scrollTo(0, 0));

  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    window.__moves = [];
    window.__starts = 0;
    window.addEventListener('touchstart', () => window.__starts++, {
      passive: true,
    });
    window.addEventListener(
      'touchmove',
      (event) =>
        window.__moves.push(event.cancelable && event.defaultPrevented),
      { passive: true },
    );
  });
  const touch = (type, y) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: 160, y }],
    });

  await touch('touchStart', 70);
  let zoneSeen = false;
  for (let y = 100; y <= 280; y += 30) {
    await touch('touchMove', y);
    await page.waitForTimeout(40);
    if ((await page.locator('[role="status"][data-state]').count()) > 0)
      zoneSeen = true;
  }
  await touch('touchEnd', 280);

  const starts = await page.evaluate(() => window.__starts);
  check(starts === 1, 'the harness delivered the touch', `starts=${starts}`);
  const moves = await page.evaluate(() => window.__moves.length);
  check(moves > 0, 'the harness delivered the drag', `touchmoves=${moves}`);
  const prevented = await page.evaluate(() => window.__moves.some(Boolean));
  check(
    !zoneSeen,
    'dragging down from the top opens no loading zone',
    `zone=${zoneSeen}`,
  );
  check(
    !prevented,
    'the drag is left to the browser (no touchmove cancelled)',
    `prevented=${prevented}`,
  );
}
