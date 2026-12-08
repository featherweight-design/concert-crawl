// Claim: on /admin/more the Health row names what is failing in its detail line
// (venues first, then Email failing, joined by " · "), the whole row stays one
// tap target that opens Health, and the line wraps inside the viewport instead
// of clipping "Email failing". Needs a read that returns failing venues and a
// failing email state, so run it against the mock API in the "large" state
// (27 venues, email failing), the longest line.
// Run as the admin audit user: CONTACT_SHEET_ROLE=admin.
export const widths = ['xs', 'phone'];

export default async function ({ goto, page, press, check }) {
  await goto('/admin/more');
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  const row = page.locator('[data-testid="admin-more"] a[href="/admin"]');
  await row.waitFor();

  const text = ((await row.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  check(
    /\d+ venues? failing · Email failing/.test(text),
    'the row names the failing venues, then Email failing',
    `text=${text}`,
  );

  const sawNo = await row.evaluate((el) => ({
    inner: el.querySelectorAll('a,button,[role="button"]').length,
    box: el.getBoundingClientRect().toJSON(),
    docOverflow:
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
    clipped: [...el.querySelectorAll('*')].filter(
      (node) => node.scrollWidth > node.clientWidth + 1,
    ).length,
    farRight: Math.max(
      ...[...el.querySelectorAll('*')].map((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getBoundingClientRect().right;
      }),
    ),
    viewport: window.innerWidth,
  }));
  check(
    sawNo.inner === 0,
    'the row holds no inner tap target',
    `inner=${sawNo.inner}`,
  );
  check(
    sawNo.box.height >= 44,
    'the row is a tap-sized target',
    `height=${Math.round(sawNo.box.height)}`,
  );
  check(
    sawNo.clipped === 0 && sawNo.farRight <= sawNo.viewport,
    'the detail line does not clip at this width',
    `clipped=${sawNo.clipped} right=${Math.round(sawNo.farRight)} viewport=${sawNo.viewport}`,
  );
  check(
    sawNo.docOverflow <= 0,
    'the page does not scroll sideways',
    `overflow=${sawNo.docOverflow}`,
  );

  // One press anywhere on the row, here the detail line's end, opens Health.
  await press(row);
  await page.waitForURL((url) => url.pathname === '/admin', { timeout: 15000 });
  check(
    new URL(page.url()).pathname === '/admin',
    'one press opens Health',
    `url=${page.url()}`,
  );
}
