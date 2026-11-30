// A venue stamp is inked for its theme (addendum 14, 3a): on Light the ring and
// the inscriptions take Design's darker ink (3:1 and 4.5:1 on the pale ground),
// the glyph keeps its colours, and dark themes keep the board hex. Reads the
// resolved stroke and fill of the "A stamp for every night out" card on /about
// (BookletStamp), so a stamp still painted in the dark-theme hex on Light fails.
//
// The /about stamps are three venues' (a pink, a cyan and a teal ring). Each
// pair is [the dark-theme hex, Light's darker ring, Light's darker text].
const INK = [
  ['rgb(255, 123, 212)', 'rgb(210, 103, 179)', 'rgb(166, 82, 145)'],
  ['rgb(122, 230, 255)', 'rgb(81, 151, 173)', 'rgb(62, 116, 136)'],
  ['rgb(93, 212, 214)', 'rgb(67, 151, 158)', 'rgb(53, 119, 128)'],
];

export default async function ({ goto, page, check }) {
  await goto('/about');
  for (const theme of ['light', 'electric']) {
    await page.evaluate(
      (name) => localStorage.setItem('cc-theme', name),
      theme,
    );
    await page.reload();
    await page.waitForFunction(
      (name) => document.documentElement.dataset.theme === name,
      theme,
    );
    const seen = await page.evaluate(() => {
      const stamps = [...document.querySelectorAll('[data-booklet-stamp]')];
      return stamps.map((stamp) => {
        const ring = stamp.querySelector('[data-booklet-ring]');
        const date = stamp.querySelector('[data-booklet-date]');
        return {
          ring: ring ? getComputedStyle(ring).stroke : null,
          date: date ? getComputedStyle(date).fill : null,
          glow: getComputedStyle(stamp).filter,
        };
      });
    });
    check(seen.length > 0, `${theme}: the page draws a stamp`);
    if (seen.length === 0) continue;
    const glows = seen.map((one) => one.glow);
    check(
      theme === 'light'
        ? glows.every((glow) => glow === 'none')
        : glows.some((glow) => glow !== 'none'),
      theme === 'light'
        ? 'light: the ring glow is off'
        : 'electric: the stamps keep their glow',
      glows.join(' | '),
    );
    const rings = seen.map((one) => one.ring);
    const dates = seen.map((one) => one.date);
    for (const [dark, ring, text] of INK) {
      const want = theme === 'light' ? [ring, text] : [dark, dark];
      check(
        rings.includes(want[0]),
        `${theme}: a ring is ${want[0]}`,
        rings.join(' | '),
      );
      check(
        dates.includes(want[1]),
        `${theme}: an inscription is ${want[1]}`,
        dates.join(' | '),
      );
    }
  }
}
