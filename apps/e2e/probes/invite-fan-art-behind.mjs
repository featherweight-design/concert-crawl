// Invite landing show fan: every card draws the headliner's generated art behind
// the photo (a card with no image shows the art alone, never an empty surface
// fill or a skeleton) and a loaded photo ends fully opaque over it (B+ addendum
// 14, 3d).
export const signedOut = true;

export default async function ({ goto, page, check }) {
  await goto('/');
  const arts = page.locator('[data-testid="event-image-art"]');
  await arts
    .first()
    .waitFor({ timeout: 15000 })
    .catch(() => {});
  // Let the fade finish: a loaded photo's opacity transition runs to 1.
  await page
    .waitForFunction(() =>
      [...document.querySelectorAll('[data-testid="event-image-art"]')].every(
        (el) => {
          const img = el.parentElement.querySelector('img');
          return (
            !img ||
            img.closest('[data-testid="event-image-art"]') ||
            !img.complete ||
            getComputedStyle(img).opacity === '1'
          );
        },
      ),
    )
    .catch(() => {});
  const seen = await page.evaluate(() => {
    const art = [
      ...document.querySelectorAll('[data-testid="event-image-art"]'),
    ];
    return art.map((el) => {
      const card = el.parentElement;
      const img = card.querySelector('img:not([aria-hidden])');
      const photo = img && !img.closest('[data-testid="event-image-art"]');
      const box = el.getBoundingClientRect();
      const cardBox = card.getBoundingClientRect();
      return {
        coversCard:
          Math.abs(box.width - cardBox.width) < 1 &&
          Math.abs(box.height - cardBox.height) < 1,
        skeleton: !!card.querySelector('[data-testid="event-image-skeleton"]'),
        photoOpacity: photo ? Number(getComputedStyle(img).opacity) : null,
        photoComplete: photo ? img.complete : null,
      };
    });
  });
  check(seen.length > 0, 'the fan draws an art layer', `cards=${seen.length}`);
  check(
    seen.every((card) => card.coversCard),
    'the art fills its card',
    JSON.stringify(seen),
  );
  check(
    seen.every((card) => !card.skeleton),
    'no loading skeleton on a fan card',
    JSON.stringify(seen),
  );
  check(
    seen.every(
      (card) =>
        card.photoOpacity === null ||
        !card.photoComplete ||
        card.photoOpacity === 1,
    ),
    'a loaded photo ends fully opaque over the art',
    JSON.stringify(seen),
  );
}
