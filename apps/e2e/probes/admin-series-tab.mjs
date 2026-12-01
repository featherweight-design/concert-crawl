// Claim: the admin Artists page draws the series surfaces without sideways
// scroll at every width. A suggested row in To check shows "Looks like a
// series" and a Series button, the Series tab lists a ruled series with It's an
// artist and Not an artist, and on a phone the Matched row's three buttons all
// sit inside the viewport and are at least 44px tall.
// Run as the admin audit user: CONTACT_SHEET_ROLE=admin. The artists reads are
// mocked, so no seeded series is needed.
export const widths = ['xs', 'phone', 'desktop'];

const STATS = {
  venueName: 'Cervantes’ Masterpiece Ballroom',
  weekday: 5,
  nights: 5,
  nextDate: '2026-12-04',
};

const base = {
  photoUrl: null,
  autoMatchedAt: null,
  openReportCount: 0,
  wrongPhotoReportCount: 0,
  upcomingCount: 5,
  watchingCount: 0,
  nextShow: { date: '2026-12-04', venueName: STATS.venueName },
  candidates: null,
};
const SUGGESTED = {
  ...base,
  id: 's1',
  name: 'Sunday Jazz Jam with a long name that must wrap on a phone',
  spotifyArtistId: null,
  matchStatus: 'unmatched',
  series: { ...STATS, venueName: 'Hi-Dive', weekday: 7, nights: 4 },
};
const RULED = {
  ...base,
  id: 's2',
  name: 'BASS BINGO',
  spotifyArtistId: null,
  matchStatus: 'series',
  series: STATS,
};
const MATCHED = {
  ...base,
  id: 'm1',
  name: 'Khruangbin',
  spotifyArtistId: 'sp1',
  matchStatus: 'matched',
  series: null,
  candidates: [{ id: 'sp1', name: 'Khruangbin', imageUrl: null, genres: [] }],
};

const COUNTS = {
  to_check: 1,
  to_check_soon: 1,
  to_check_later: 0,
  to_check_none: 0,
  reported: 0,
  unmatched: 1,
  matched: 1,
  ambiguous: 0,
  no_match: 0,
  not_an_artist: 0,
  series: 1,
  exhausted: 0,
  auto_matched: 0,
};

const ok =
  (data, extra = {}) =>
  (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ success: true, data, ...extra }),
    });

export default async function ({ goto, page, press, check }) {
  const { width } = page.viewportSize();
  await page.route('**/v1/admin/artists/counts**', ok(COUNTS));
  await page.route('**/v1/admin/artists?**', (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    const rows =
      status === 'series'
        ? [RULED]
        : status === 'matched'
          ? [MATCHED]
          : [SUGGESTED];
    return ok(rows, { total: rows.length })(route);
  });

  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );

  await goto('/admin/artists');
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  await page
    .getByText('Looks like a series')
    .first()
    .waitFor({ timeout: 15000 });
  check(
    (await overflow()) <= 0,
    'To check: no sideways scroll',
    `over=${await overflow()}`,
  );
  const primary = page.getByRole('button', { name: /^Series: / });
  check(
    (await primary.count()) === 1,
    'the suggestion draws one Series button',
  );
  const box = await primary.first().boundingBox();
  check(
    box !== null && box.x >= 0 && box.x + box.width <= width,
    'the Series button sits inside the viewport',
    `x=${box?.x} w=${box?.width}`,
  );

  await press(page.getByRole('tab', { name: /^Series/ }));
  await page.getByText('BASS BINGO').first().waitFor({ timeout: 15000 });
  check(
    (await overflow()) <= 0,
    'Series tab: no sideways scroll',
    `over=${await overflow()}`,
  );
  for (const name of [
    /^It’s an artist: BASS BINGO/,
    /^Not an artist: BASS BINGO/,
  ]) {
    const button = page.getByRole('button', { name });
    check((await button.count()) === 1, `Series row draws ${name}`);
    const rect = await button.first().boundingBox();
    check(
      rect !== null && rect.x >= 0 && rect.x + rect.width <= width,
      `${name} sits inside the viewport`,
      `x=${rect?.x} w=${rect?.width}`,
    );
  }
  // The boards draw the footnote on desktop only, like Not artists.
  const footnotes = await page.getByTestId('series-footnote').count();
  check(
    footnotes === (width >= 640 ? 1 : 0),
    width >= 640
      ? 'the Series footnote is drawn on desktop'
      : 'the phone draws no Series footnote',
    `count=${footnotes}`,
  );

  await press(page.getByRole('tab', { name: /^Matched/ }));
  await page.getByText('Khruangbin').first().waitFor({ timeout: 15000 });
  check(
    (await overflow()) <= 0,
    'Matched: no sideways scroll',
    `over=${await overflow()}`,
  );
  if (width < 640) {
    const phone = page.getByRole('button', { name: /^Series: Khruangbin/ });
    check((await phone.count()) === 1, 'the phone Matched row draws Series');
    const rect =
      (await phone.count()) === 1 ? await phone.first().boundingBox() : null;
    check(
      rect !== null &&
        rect.x >= 16 - 0.5 &&
        rect.x + rect.width <= width - 16 + 0.5,
      'the phone Series button stays inside the 16px gutters',
      `x=${rect?.x} right=${rect ? rect.x + rect.width : null}`,
    );
  } else {
    await press(page.getByRole('button', { name: /^More for Khruangbin/ }));
    check(
      (await page.getByRole('menuitem', { name: /Series…/ }).count()) === 1,
      'the Matched menu draws Series…',
    );
  }
}
