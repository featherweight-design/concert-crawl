// The event-detail "More at <venue>" heading stays inside the viewport: a long
// venue name wraps onto a second line instead of running past the right edge, and
// the page does not scroll sideways. Never truncated.
//
// PROBE_EVENTS: comma list of event ids whose venue name is long enough to
// overflow at 320. Default is the staging audit fixture (Cervantes' Masterpiece Ballroom).
const EVENTS = (
  process.env.PROBE_EVENTS ?? '7324584c-9104-4760-8e88-94cd232ba035'
).split(',');

export default async function ({ goto, page, check, width }) {
  const vw = typeof width === 'number' ? width : width.width;
  const label = typeof width === 'number' ? String(width) : width.label;
  for (const id of EVENTS) {
    await goto(`/events/${id}`);
    const heading = page.getByText(/^More at /).first();
    await heading.waitFor({ timeout: 15000 }).catch(() => undefined);
    await page.evaluate(() => document.fonts.ready);
    const tag = `${id.slice(0, 8)} @${label}`;
    const found = (await heading.count()) > 0;
    check(found, `${tag}: the page draws a "More at" heading`, 'no match');
    if (!found) continue;
    const m = await heading.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        left: Math.round(box.left),
        right: Math.round(box.right),
        height: Math.round(box.height),
        lineHeight: parseFloat(cs.lineHeight) || 0,
        ellipsis: cs.textOverflow === 'ellipsis' && cs.whiteSpace === 'nowrap',
        pageOverflow:
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    const saw = `box ${m.left}..${m.right} vw=${vw} ellipsis=${m.ellipsis} pageOverflow=${m.pageOverflow}`;
    check(m.left >= 0 && m.right <= vw, `${tag}: inside the viewport`, saw);
    check(!m.ellipsis, `${tag}: wraps, does not truncate`, saw);
    check(m.pageOverflow <= 0, `${tag}: no sideways page scroll`, saw);
  }
}
