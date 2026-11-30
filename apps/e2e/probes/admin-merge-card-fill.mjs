// Claim: in the admin merge panel, the cards and pick rows are drawn on the
// surface fill, not transparent. Opens a show's "Merge with another listing…",
// checks the current row and the first candidate have a visible background,
// then picks it and checks the unkept compare card does too.
// Run as the admin audit user: CONTACT_SHEET_ROLE=admin.
export const widths = ['xs', 'phone'];

const bg = (locator) =>
  locator.evaluate((el) => getComputedStyle(el).backgroundColor);
const visible = (color) =>
  color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent';

export default async function ({ goto, page, press, check }) {
  // The edit page's ⋯ menu carries the merge entry at every width. The
  // probe opens the first show the list links to. The default KEEP is the
  // first listing, so the second card is the unkept one.
  await goto('/admin/events');
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  await page.waitForTimeout(3000);
  const href = await page
    .locator('a[href^="/admin/events/"]')
    .first()
    .getAttribute('href');
  check(href !== null, 'the list links to a show', `href=${href}`);
  await goto(href);
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  await page.waitForTimeout(3000);
  const menu = page.locator('[data-testid="event-edit-menu"]');
  await press(menu);
  await press(
    page.getByRole('menuitem', { name: /Merge with another listing/ }),
  );
  await page.locator('[data-testid="merge-pick-current"]').waitFor();
  const current = await bg(page.locator('[data-testid="merge-pick-current"]'));
  check(visible(current), 'the current row has a fill', `bg=${current}`);
  // No same-night twin in the fixtures: search for a candidate instead.
  await page.locator('input[type="search"]').fill('PR4');
  const candidate = page.locator('[data-testid="merge-pick-row"]').first();
  await candidate.waitFor({ timeout: 15000 });
  const row = await bg(candidate);
  check(visible(row), 'a candidate row has a fill', `bg=${row}`);
  await press(candidate);
  const second = page.locator('[data-testid="merge-card-second"]');
  await second.waitFor({ timeout: 15000 });
  const card = await bg(second);
  check(visible(card), 'the unkept compare card has a fill', `bg=${card}`);
}
