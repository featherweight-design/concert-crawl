// The desktop search palette draws a 22px clear left of ESC once something is
// typed; one press empties the field and focus stays in the field (addendum 14,
// 3e). The phone sheet keeps its own clear and the same one-press behaviour.
export default async function ({ goto, page, press, check, width }) {
  await goto('/events');
  await page.locator('[data-testid="event-row"]').first().waitFor();
  // Clicking before hydration drops the press: let React attach.
  await page.waitForTimeout(2500);
  await page
    .locator('header button[aria-label="Search"]:visible')
    .first()
    .click();
  const input = page.locator('input[placeholder="Search artists or venues…"]');
  await input.waitFor();
  // Typing before hydration leaves the field uncontrolled: let React attach.
  await page.waitForTimeout(2500);
  await input.fill('clip');
  const dialogClear = page
    .locator('[role="dialog"]')
    .getByRole('button', { name: 'Clear', exact: true });
  const clear = dialogClear.first();
  const shown = await clear
    .waitFor({ timeout: 4000 })
    .then(() => true)
    .catch(() => false);
  check(shown, 'a clear button shows once something is typed');
  if (!shown) return;

  const box = await clear.boundingBox();
  const esc = page
    .locator('[role="dialog"] kbd')
    .filter({ hasText: /esc/i })
    .first();
  // Only the desktop palette draws the ESC key hint; the phone sheet has none.
  const desktop = (await esc.count()) > 0;
  const escBox = desktop ? await esc.boundingBox() : null;
  if (desktop) {
    check(
      box !== null && Math.round(box.width) === 22,
      'desktop clear is 22px',
      `w=${box?.width}`,
    );
    check(
      box !== null && escBox !== null && box.x + box.width <= escBox.x,
      'the clear sits left of ESC',
      `clear.right=${box && box.x + box.width} esc.left=${escBox?.x}`,
    );
  }
  await press(clear);
  await page
    .waitForFunction(
      () =>
        document.querySelector('input[placeholder="Search artists or venues…"]')
          ?.value === '',
      null,
      { timeout: 4000 },
    )
    .catch(() => {});
  const value = await input.inputValue();
  check(value === '', 'one press empties the field', `value=${value}`);
  check(
    await input.evaluate((el) => el === document.activeElement),
    'focus stays in the field',
  );
}
