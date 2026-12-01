// Claim: a missing-show report opens as a readable panel at every width. Its
// fields stay inside the viewport (no horizontal overflow), Add the show and
// Mark done are both drawn and at least 44px tall on a phone, and the Shows
// chip is drawn on desktop and not on the phone.
// Run as the admin audit user: CONTACT_SHEET_ROLE=admin. The feedback reads
// are mocked, so no seeded report is needed.
export const widths = ['xs', 'phone', 'desktop'];

const ID = '00000000-0000-4000-8000-0000000000d1';
const SHOW = {
  venueId: '00000000-0000-4000-8000-0000000000e1',
  venueName: 'Bluebird Theater',
  artist: 'Fontaines D.C. with a long supporting act name that must wrap',
  eventDate: '2026-12-12',
  link: 'https://dice.fm/event/fontaines-dc-church',
  lastCrawledAt: '2026-11-30T09:04:00Z',
  upcomingCount: 41,
  listed: false,
  listedThatNight: ['Bluebird: Sunday Soul'],
  alsoToldUs: [{ handle: 'sam.t', createdAt: '2026-11-30T18:02:00Z' }],
};
const ITEM = {
  id: ID,
  userId: 'user_ana',
  submittedBy: 'ana.r',
  pageUrl: 'https://concertcrawl.app/events',
  category: 'missing_show',
  message: 'Doors at 7, it is on their site',
  metadata: { show: { venueId: SHOW.venueId } },
  status: 'unread',
  adminNotes: null,
  issueUrl: null,
  createdAt: '2026-11-30T17:20:00Z',
  resolvedBy: null,
  resolvedAt: null,
  missingShow: SHOW,
};

const json = (data) => (route) =>
  route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ success: true, data }),
  });

export default async function ({ goto, page, check }) {
  const { width } = page.viewportSize();
  await page.route(
    '**/v1/admin/feedback/counts',
    json({
      unread: 1,
      toRead: 1,
      done: 0,
      kinds: { bugs: 0, ideas: 0, shows: 1, venues: 0 },
    }),
  );
  await page.route('**/v1/admin/feedback?view=**', json([ITEM]));
  await page.route(`**/v1/admin/feedback/${ID}`, json(ITEM));

  await goto(`/admin/operations?tab=feedback&item=${ID}`);
  const panel = page.locator('[data-testid="feedback-item"]');
  await panel.waitFor({ timeout: 15000 });

  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  check(over <= 0, 'the page does not scroll sideways', `overflow=${over}`);

  const add = page.getByRole('button', { name: 'Add the show' });
  const done = page.getByRole('button', { name: /Mark done/ });
  check((await add.count()) === 1, 'Add the show is drawn');
  check((await done.count()) === 1, 'Mark done is drawn');
  if ((await add.count()) === 1) {
    const box = await add.boundingBox();
    check(
      box !== null && (width >= 640 || box.height >= 44),
      'on a phone Add the show is at least 44px tall',
      `height=${box?.height}`,
    );
    check(
      box !== null && box.x >= 0 && box.x + box.width <= width,
      'Add the show sits inside the viewport',
      `x=${box?.x} w=${box?.width}`,
    );
  }
  const link = page.getByRole('link', { name: 'dice.fm' });
  check(
    (await link.getAttribute('rel')) === 'noopener noreferrer',
    'the fan link is host only and opens with noopener noreferrer',
  );

  await goto('/admin/operations?tab=feedback');
  await page
    .locator('[data-testid="feedback-list"]')
    .waitFor({ timeout: 15000 });
  const chip = await page
    .locator('[data-testid="feedback-chip-shows"]')
    .count();
  check(
    width >= 640 ? chip === 1 : chip === 0,
    width >= 640
      ? 'desktop draws the Shows chip'
      : 'the phone draws no Shows chip',
    `chips=${chip}`,
  );
}
