// The event-detail hero's run-on subtitle (a legacy row's title, shown under the
// headliner) wraps inside the stage column instead of running past both edges:
// at 320 and 390 its box sits wholly inside the viewport and inside its column,
// it does not truncate, and the page does not scroll sideways.
//
// PROBE_EVENTS: comma list of event ids with a legacy (null supporting_artists)
// row and a title longer than the column. Default is a local dev-DB row.
const EVENTS = (
  process.env.PROBE_EVENTS ?? 'c108672a-9713-40c2-9b0b-327f53b593ba'
).split(',');

export default async function ({ goto, page, check, width }) {
  const vw = typeof width === 'number' ? width : width.width;
  const label = typeof width === 'number' ? String(width) : width.label;
  for (const id of EVENTS) {
    await goto(`/events/${id}`);
    const column = page.locator('[data-testid="stage-column"]').first();
    await column.waitFor();
    // The subtitle mounts with the event data, a beat after the column. A row
    // with no subtitle still fails the "draws the subtitle" check below.
    await column
      .locator('p')
      .first()
      .waitFor({ timeout: 10000 })
      .catch(() => undefined);
    // Never networkidle: a held-open RSC prefetch means it never arrives.
    await page.evaluate(() => document.fonts.ready);
    const m = await column.evaluate((col) => {
      const sub = col.querySelector('p');
      if (!sub) return null;
      const box = sub.getBoundingClientRect();
      const colBox = col.getBoundingClientRect();
      const cs = getComputedStyle(sub);
      return {
        left: Math.round(box.left),
        right: Math.round(box.right),
        colLeft: Math.round(colBox.left),
        colRight: Math.round(colBox.right),
        ellipsis: cs.textOverflow === 'ellipsis' && cs.whiteSpace === 'nowrap',
        pageOverflow:
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    const tag = `${id.slice(0, 8)} @${label}`;
    check(m !== null, `${tag}: the hero draws the subtitle`, 'no <p> in the stage column');
    if (m === null) continue;
    const saw = `box ${m.left}..${m.right} column ${m.colLeft}..${m.colRight} ellipsis=${m.ellipsis} pageOverflow=${m.pageOverflow}`;
    check(m.left >= 0 && m.right <= vw, `${tag}: inside the viewport`, saw);
    check(m.left >= m.colLeft - 1 && m.right <= m.colRight + 1, `${tag}: inside its column`, saw);
    check(!m.ellipsis, `${tag}: wraps, does not truncate`, saw);
    check(m.pageOverflow <= 0, `${tag}: no sideways page scroll`, saw);
  }
}
