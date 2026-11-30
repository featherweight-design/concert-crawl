// One grabber for every sheet that drags (B+ addendum 14, 3c): 36x4, centred,
// 8px from the sheet's top, --fg-muted at 45%, 70% while the sheet is dragged.
export const widths = ['xs', 'phone'];

async function measure(page, dialog, label, check) {
  const grabber = dialog.locator('[data-sheet-grabber]').first();
  await grabber.waitFor();
  await page.waitForTimeout(400);
  // Measure inside the dialog under test, so a second dialog cannot be read.
  const seen = await dialog.evaluate((dialogEl) => {
    const strip = dialogEl.querySelector('[data-sheet-grabber]');
    const bar = strip.firstElementChild;
    const b = bar.getBoundingClientRect();
    const d = dialogEl.getBoundingClientRect();
    return {
      w: b.width,
      h: b.height,
      top: b.top - d.top,
      centre: b.left + b.width / 2 - (d.left + d.width / 2),
      radius: getComputedStyle(bar).borderTopLeftRadius,
      opacity: getComputedStyle(bar).opacity,
      colour: getComputedStyle(bar).backgroundColor,
    };
  });
  const text = JSON.stringify(seen);
  check(seen.w === 36 && seen.h === 4, `${label}: bar is 36x4`, text);
  check(seen.radius === '2px', `${label}: radius 2`, text);
  check(Math.abs(seen.top - 8) <= 1, `${label}: 8px from the top`, text);
  check(Math.abs(seen.centre) <= 1, `${label}: centred`, text);
  check(seen.opacity === '0.45', `${label}: 45% at rest`, text);

  const box = await grabber.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 24, { steps: 4 });
  await page.waitForTimeout(150);
  const during = await grabber
    .locator('span')
    .evaluate((el) => getComputedStyle(el).opacity);
  check(during === '0.7', `${label}: 70% while dragging`, `opacity=${during}`);
  await page.mouse.move(x, y, { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const after = await grabber
    .locator('span')
    .evaluate((el) => getComputedStyle(el).opacity);
  check(
    after === '0.45',
    `${label}: back to 45% after release`,
    `opacity=${after}`,
  );
}

async function openSheet(page, press, trigger, sheet) {
  await trigger.waitFor();
  // A dev server hydrates late: press again until the sheet is up.
  for (
    let attempt = 0;
    attempt < 6 && !(await sheet.isVisible());
    attempt += 1
  ) {
    await press(trigger);
    await page.waitForTimeout(1200);
  }
  await sheet.waitFor();
}

export default async function ({ goto, page, press, check }) {
  await goto('/venues');
  await openSheet(
    page,
    press,
    page.getByRole('button', { name: /^Sort/ }).locator('visible=true').first(),
    page.getByRole('dialog', { name: 'Sort filter' }),
  );
  await measure(
    page,
    page.getByRole('dialog', { name: 'Sort filter' }),
    'filter sheet',
    check,
  );

  await goto('/events?view=cal');
  const jump = page.getByRole('dialog', { name: /^Jump to/ });
  await openSheet(
    page,
    press,
    page
      .getByRole('button', { name: /Jump to a date/i })
      .locator('visible=true')
      .first(),
    jump,
  );
  await measure(page, jump, 'jump picker', check);
}
