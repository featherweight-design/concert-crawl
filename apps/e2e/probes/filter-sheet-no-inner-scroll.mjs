// Claim: on a phone, the filters sheet's full Vibe list lays every chip out at
// full height. The list is shorter than the sheet's cap, so its body has nothing
// to scroll: no scroll box, no fade over the last row. No view hides a second
// scroller inside the body either (the sheet body is the only one).
export const widths = ['xs', 'phone'];

export default async function ({ goto, page, press, check }) {
  await goto('/events');
  // The dev error overlay's badge can sit over the page and eat the tap.
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.waitForTimeout(3000); // hydration
  // At 320 the button starts under the tab bar; bring it to mid-screen first.
  await page.getByTestId('filters-button').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await press(page.getByTestId('filters-button'));
  const body = page.getByTestId('filter-sheet-body');
  await body.waitFor();

  const nested = () =>
    page.evaluate(() => {
      const root = document.querySelector('[data-testid="filter-sheet-body"]');
      return [...root.querySelectorAll('*')]
        .filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY))
        .map((el) => `${el.tagName}.${String(el.className).slice(0, 40)}`);
    });
  const metrics = () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-testid="filter-sheet-body"]');
      const sheet = document.querySelector('[data-testid="phone-filter-sheet"]');
      return {
        client: el.clientHeight,
        scroll: el.scrollHeight,
        sheet: Math.round(sheet.getBoundingClientRect().height),
        cap: innerHeight - 24,
      };
    });

  check((await nested()).length === 0, 'main view has no nested scroller', `${await nested()}`);

  await press(page.getByTestId('filter-sheet-all-vibe'));
  await page.getByTestId('vibe-full-list').waitFor();
  await page.waitForTimeout(500);
  const vibe = await metrics();
  check(vibe.sheet < vibe.cap, 'the Vibe list sheet is under its cap (nothing to scroll for)', JSON.stringify(vibe));
  check(vibe.scroll <= vibe.client, 'the full Vibe list does not scroll', JSON.stringify(vibe));
  check((await nested()).length === 0, 'Vibe list has no nested scroller', `${await nested()}`);

  await page
    .getByTestId('phone-filter-sheet')
    .getByRole('button', { name: 'Back' })
    .click();
  await page.getByTestId('filter-sheet-all-where').waitFor();
  await press(page.getByTestId('filter-sheet-all-where'));
  await page.getByTestId('venue-option').first().waitFor();
  await page.waitForTimeout(500);
  check((await nested()).length === 0, 'Where list has no nested scroller', `${await nested()}`);
}
