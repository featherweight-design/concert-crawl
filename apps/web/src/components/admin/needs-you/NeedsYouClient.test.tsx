// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { SubmittedRow } from '@/components/admin/prices/submitted-api';
import { NeedsYouClient } from './NeedsYouClient';
import { mountainDayAhead } from './needs-you-rules';
import { NEEDS_YOU_FAILED_ATTR } from '@/components/admin/shell/nav';

const { getTokenMock, replaceMock, mockList } = vi.hoisted(() => ({
  getTokenMock: async () => 'token',
  replaceMock: vi.fn(),
  mockList:
    vi.fn<
      (
        filter: string,
        search: string,
        offset: number,
        limit: number,
      ) => Promise<{ rows: SubmittedRow[]; total: number }>
    >(),
}));

vi.mock('@/components/admin/prices/submitted-api', () => ({
  submittedApi: () => ({ list: mockList }),
}));

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: getTokenMock }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: replaceMock }),
}));

const answer = (over: Record<string, unknown>) => ({
  slug: 'still_on',
  label: 'Still on',
  notifiesFans: false,
  undoable: true,
  suggested: false,
  ...over,
});

const item = (over: Record<string, unknown>) => ({
  key: 'show-dropped:e1',
  kind: 'show-dropped',
  title: 'Olive Jones w/ Zoe Stroupe',
  venueId: 'v1',
  venueName: 'Globe Hall',
  fanDate: '2099-01-01',
  watchers: 12,
  answers: [
    answer({
      slug: 'postponed',
      label: 'Postponed',
      notifiesFans: true,
      undoable: false,
    }),
    answer({
      slug: 'cancelled',
      label: 'Cancelled',
      notifiesFans: true,
      undoable: false,
    }),
    answer({}),
  ],
  evidence: [{ label: 'Last seen', value: 'Nov 7' }],
  ...over,
});

const ITEMS = [
  item({}),
  item({
    key: 'bug:f1',
    kind: 'bug',
    title: 'The map will not load',
    venueId: null,
    venueName: null,
    fanDate: null,
    watchers: 0,
    answers: [answer({ slug: 'dismiss', label: 'Dismiss' })],
    evidence: [],
  }),
];

const COUNT = {
  decisions: 2,
  handledToday: 6,
  byKind: {
    'show-dropped': 1,
    'show-moved': 0,
    'venue-failing': 0,
    'venue-blocked': 0,
    'venue-no-reply': 0,
    artist: 0,
    'event-low-confidence': 0,
    'price-check': 0,
    'price-batch': 0,
    bug: 1,
  },
};

const json = (data: unknown) =>
  new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

let calls: { url: string; method: string; body: unknown }[] = [];

beforeEach(() => {
  calls = [];
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      calls.push({
        url,
        method: init?.method ?? 'GET',
        body: init?.body ? JSON.parse(init.body) : undefined,
      });
      if (url.endsWith('/needs-you/count')) return json(COUNT);
      if (url.endsWith('/answer')) {
        // As the API answers: a quiet answer can be undone, a notifying one can't.
        const quiet = init?.body?.includes('still_on') === true;
        return json({
          key: 'show-dropped:e1',
          slug: 'still_on',
          auditId: 'audit-1',
          undoable: quiet,
        });
      }
      if (url.endsWith('/undo')) return json({ ok: true });
      if (url.endsWith('/snooze')) return json({ ok: true });
      return json(ITEMS);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('NeedsYouClient', () => {
  it('counts each pill from the server counts and the summary line', async () => {
    render(<NeedsYouClient item={null} />);
    await screen.findAllByTestId('needs-you-item');
    expect(
      screen.getByText(
        /2 decisions\. Soonest for fans first\. 6 handled today\./,
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('tab', { name: /^Shows/ })).getByText('1'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('tab', { name: /^Bugs/ })).getByText('1'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('tab', { name: /^Venues/ })).getByText('0'),
    ).toBeInTheDocument();
  });

  it('filters the list by kind', async () => {
    render(<NeedsYouClient item={null} />);
    await screen.findAllByTestId('needs-you-item');
    fireEvent.click(screen.getByRole('tab', { name: /^Bugs/ }));
    expect(screen.getAllByTestId('needs-you-item')).toHaveLength(1);
    expect(screen.getByText('The map will not load')).toBeInTheDocument();
  });

  it('names the answer that failed and shows the block inside the open panel on desktop', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/needs-you/count')) return json(COUNT);
        if (url.endsWith('/answer')) return new Response('{}', { status: 500 });
        return json(ITEMS);
      }),
    );
    render(<NeedsYouClient item={null} />);
    const panel = await screen.findByTestId('side-panel');
    fireEvent.click(within(panel).getByRole('button', { name: 'Still on' }));
    const block = await within(panel).findByRole('alert');
    expect(block).toHaveTextContent("Couldn't mark it still on");
    expect(block).toHaveTextContent('The item stays here. Nothing changed.');
    // The card is still in the queue, and nothing sits above the list.
    expect(screen.getAllByTestId('needs-you-item')).toHaveLength(2);
    expect(
      within(screen.getByTestId('needs-you-queue')).queryByRole('alert'),
    ).toBeNull();
  });

  it('answers a quiet answer, leaves an Undo line, and Undo takes it back', async () => {
    render(<NeedsYouClient item={null} />);
    await screen.findAllByTestId('needs-you-item');
    const card = screen.getAllByTestId('needs-you-item')[0] as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'Still on' }));
    const line = await screen.findByTestId('needs-you-answered');
    expect(line).toHaveTextContent('Olive Jones marked Still on.');
    expect(screen.getAllByTestId('needs-you-item')).toHaveLength(1);
    expect(calls.find((call) => call.url.endsWith('/answer'))?.body).toEqual({
      answer: 'still_on',
    });

    fireEvent.click(within(line).getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(
        calls.some((call) => call.url.endsWith('/answers/audit-1/undo')),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(screen.queryByTestId('needs-you-answered')).toBeNull(),
    );
  });

  it('answering the last card keeps its Undo line instead of All clear', async () => {
    const [first] = ITEMS as unknown[];
    const base = globalThis.fetch as unknown as (
      url: string,
      init?: { method?: string; body?: string },
    ) => Promise<Response>;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        if (url.endsWith('/needs-you/count'))
          return json({ ...COUNT, decisions: 1 });
        if (!url.endsWith('/answer')) return json([first]);
        return base(url, init);
      }),
    );
    render(<NeedsYouClient item={null} />);
    const card = (await screen.findAllByTestId('needs-you-item'))[0];
    fireEvent.click(
      within(card as HTMLElement).getByRole('button', { name: 'Still on' }),
    );
    const line = await screen.findByTestId('needs-you-answered');
    expect(screen.queryByTestId('needs-you-all-clear')).toBeNull();
    expect(within(line).getByRole('button', { name: 'Undo' })).toBeEnabled();
  });

  it('Look at each swaps the notice for its show cards and counts nothing as handled', async () => {
    const notice = item({
      key: 'venue-notice:v1:1',
      kind: 'venue-notice',
      title: '5 Globe Hall shows dropped off in one run',
      runAt: '2026-11-11T10:00:00.000Z',
      shows: [1, 2, 3, 4, 5].map((index) => ({
        eventId: `e${index}`,
        title: `Act ${index}`,
        date: '2099-01-01',
        watchers: 0,
      })),
      answers: [
        answer({
          slug: 'look_at_each',
          label: 'Look at each',
          suggested: true,
        }),
        answer({ slug: 're_crawl_now', label: 'Re-crawl now' }),
      ],
      evidence: [],
    });
    let split = false;
    // The re-read waits, so the page's own count shows first.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/needs-you/count')) {
          if (split) await held;
          return json(COUNT);
        }
        if (url.endsWith('/answer')) {
          split = true;
          return json({ auditId: 'audit-n', undoable: true });
        }
        return json(split ? ITEMS : [notice]);
      }),
    );
    render(<NeedsYouClient item={null} />);
    const card = await screen.findByTestId('needs-you-item');
    expect(within(card).getByTestId('card-check-source')).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Look at each' }));
    const line = await screen.findByTestId('needs-you-answered');
    expect(line).toHaveTextContent('Split into 5 show cards.');
    expect(within(line).getByRole('button', { name: 'Undo' })).toBeEnabled();
    expect(screen.getByText(/6 handled today\./)).toBeInTheDocument();
    release();
    await waitFor(() =>
      expect(screen.getAllByTestId('needs-you-item')).toHaveLength(2),
    );
  });

  it('asks before an answer that tells fans, and leaves no Undo', async () => {
    render(<NeedsYouClient item={null} />);
    await screen.findAllByTestId('needs-you-item');
    const card = screen.getAllByTestId('needs-you-item')[0] as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'Cancelled' }));
    expect(calls.some((call) => call.url.endsWith('/answer'))).toBe(false);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Cancelled?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelled' }));
    await waitFor(() =>
      expect(calls.some((call) => call.url.endsWith('/answer'))).toBe(true),
    );
    const line = await screen.findByTestId('needs-you-answered');
    expect(within(line).queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('opens the Pause panel from Keep paused... and sends its body with the answer', async () => {
    const venue = item({
      key: 'venue-failing:v1',
      kind: 'venue-failing',
      title: 'Globe Hall stopped crawling after 3 failures',
      fanDate: null,
      watchers: 0,
      showCount: 14,
      answers: [
        answer({
          slug: 're_crawl_now',
          label: 'Re-crawl now',
          suggested: true,
        }),
        answer({ slug: 'keep_paused', label: 'Keep paused...' }),
      ],
      evidence: [],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        calls.push({
          url,
          method: init?.method ?? 'GET',
          body: init?.body ? JSON.parse(init.body) : undefined,
        });
        if (url.endsWith('/needs-you/count'))
          return json({
            ...COUNT,
            // A second item keeps the queue from reading All clear, which
            // would hide the answered line this test looks for.
            decisions: 2,
            byKind: { ...COUNT.byKind, 'show-dropped': 0, bug: 0 },
          });
        if (url.endsWith('/answer'))
          return json({
            key: 'venue-failing:v1',
            slug: 'keep_paused',
            auditId: 'audit-p',
            undoable: false,
          });
        return json([venue, ITEMS[1]]);
      }),
    );
    render(<NeedsYouClient item={null} />);
    const card = (await screen.findAllByTestId('needs-you-item'))[0];
    fireEvent.click(
      within(card as HTMLElement).getByRole('button', {
        name: 'Keep paused...',
      }),
    );
    // The panel asks first: nothing has gone to the API yet.
    const dialog = await screen.findByRole('dialog');
    expect(calls.some((call) => call.url.endsWith('/answer'))).toBe(false);
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Pause crawling' }),
    );
    await waitFor(() =>
      expect(calls.some((call) => call.url.endsWith('/answer'))).toBe(true),
    );
    const sent = calls.find((call) => call.url.endsWith('/answer'))?.body;
    expect(sent).toMatchObject({
      answer: 'keep_paused',
      reason: expect.any(String),
      resume: expect.objectContaining({ mode: expect.any(String) }),
    });
    expect(await screen.findByTestId('needs-you-answered')).toHaveTextContent(
      'marked Keep paused.',
    );
  });

  it('says how many Watchers were told when the answer reports it', async () => {
    const fetchMock = vi.mocked(fetch);
    const base = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (url, init) => {
      if (String(url).endsWith('/answer'))
        return json({
          key: 'show-dropped:e1',
          slug: 'postponed',
          auditId: 'audit-2',
          undoable: false,
          result: { watchersNotified: 12 },
        });
      return base ? base(url, init) : json({});
    });
    render(<NeedsYouClient item={null} />);
    await screen.findAllByTestId('needs-you-item');
    const card = screen.getAllByTestId('needs-you-item')[0] as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'Postponed' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Mark postponed' }),
    );
    expect(await screen.findByTestId('needs-you-answered')).toHaveTextContent(
      'Olive Jones marked Postponed. 12 Watchers were told.',
    );
  });

  it.each([
    ['Turn it down', 'Report on Mdou Moctar turned down.'],
    ['Mark sold out', 'Mdou Moctar marked sold out.'],
  ])('says what %s did to a show report', async (button, line) => {
    const base = vi.mocked(fetch).getMockImplementation();
    const report = item({
      key: 'show-report:r1',
      kind: 'show-report',
      title: 'Mdou Moctar',
      venueId: null,
      answers: [
        answer({ slug: 'approve_report', label: 'Mark sold out' }),
        answer({ slug: 'turn_down_report', label: 'Turn it down' }),
      ],
      evidence: [],
      reportFacts: {
        status: 'sold-out',
        confirms: 2,
        evidenceMethod: 'venue_site',
        evidenceUrl: null,
        note: null,
        handle: null,
        reportedAt: '2026-11-11T10:00:00.000Z',
      },
    });
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      !/\/(count|answer)$/.test(String(url))
        ? json([report])
        : base
          ? base(url, init)
          : json({}),
    );
    render(<NeedsYouClient item={null} />);
    const [card] = await screen.findAllByTestId('needs-you-item');
    fireEvent.click(within(card!).getByRole('button', { name: button }));
    expect(await screen.findByTestId('needs-you-answered')).toHaveTextContent(
      line,
    );
  });

  it('asks Postponed for a new date or none, and sends only what was chosen', async () => {
    render(<NeedsYouClient item={null} />);
    await screen.findAllByTestId('needs-you-item');
    const card = screen.getAllByTestId('needs-you-item')[0] as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'Postponed' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Olive Jones is postponed?');
    expect(dialog).toHaveTextContent('12 people Watching it get one notice.');
    // No new date yet is the start: confirming sends the answer alone.
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Mark postponed' }),
    );
    await waitFor(() =>
      expect(calls.some((call) => call.url.endsWith('/answer'))).toBe(true),
    );
    expect(calls.find((call) => call.url.endsWith('/answer'))?.body).toEqual({
      answer: 'postponed',
    });
  });

  it('offers a New date field and sends the date with Postponed', async () => {
    render(<NeedsYouClient item={null} />);
    await screen.findAllByTestId('needs-you-item');
    const card = screen.getAllByTestId('needs-you-item')[0] as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'Postponed' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'New date' }));
    expect(
      within(dialog).getByLabelText('Date', { exact: false }),
    ).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Mark postponed' }),
    );
    await waitFor(() =>
      expect(calls.some((call) => call.url.endsWith('/answer'))).toBe(true),
    );
    expect(calls.find((call) => call.url.endsWith('/answer'))?.body).toEqual({
      answer: 'postponed',
      // New date starts tomorrow (Mountain Time), never today or the show's own
      // day. A blank Show time sends no showTime, so the API keeps the old one.
      date: mountainDayAhead(new Date(), 1),
    });
  });

  it('snoozing a card leaves the return time and an Undo that clears the snooze', async () => {
    render(<NeedsYouClient item={null} />);
    await screen.findAllByTestId('needs-you-item');
    const card = screen.getAllByTestId('needs-you-item')[0] as HTMLElement;
    fireEvent.click(within(card).getByTestId('snooze-trigger'));
    fireEvent.click(
      await screen.findByRole('menuitem', { name: /Snooze 1 day/ }),
    );
    const line = await screen.findByTestId('needs-you-answered');
    expect(line).toHaveTextContent(/Olive Jones snoozed until .+ at 8 AM\./);
    expect(screen.getAllByTestId('needs-you-item')).toHaveLength(1);
    const snooze = calls.find((call) => call.url.endsWith('/snooze'));
    expect(snooze?.body).toMatchObject({
      until: expect.stringMatching(/T08:00:00-0[67]:00$/),
    });
    fireEvent.click(within(line).getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(
        calls.some(
          (call) => call.url.endsWith('/snooze') && call.method === 'DELETE',
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(screen.queryByTestId('needs-you-answered')).toBeNull(),
    );
  });

  it('Off-season snoozes the warning until the season opens', async () => {
    const base = globalThis.fetch as unknown as (
      url: string,
      init?: { method?: string; body?: string },
    ) => Promise<Response>;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { method?: string; body?: string }) =>
        /count$|snooze$/.test(url)
          ? base(url, init)
          : json([
              item({
                key: 'venue-quiet:v1',
                kind: 'venue-quiet',
                title: 'Fiddler’s Green found 3 shows, usually 28',
                fanDate: null,
                lastRuns: [],
                quiet: {
                  cause: 'off_season',
                  eventsFound: 3,
                  usual: 28,
                  venueType: 'Amphitheater',
                  outdoor: true,
                  monthsLastYear: null,
                  offSeasonUntil: '2099-04-01',
                  reader: null,
                  usualReader: null,
                },
                answers: [
                  answer({
                    slug: 'off_season',
                    label: 'Off-season until Apr 1',
                    suggested: true,
                  }),
                  answer({ slug: 're_crawl_now', label: 'Re-crawl now' }),
                ],
              }),
            ]),
      ),
    );
    render(<NeedsYouClient item={null} />);
    const card = (await screen.findAllByTestId('needs-you-item'))[0];
    if (!card) throw new Error('expected a card');
    expect(card).toHaveTextContent('Off-season?');
    fireEvent.click(
      within(card).getByRole('button', { name: /Off-season until Apr 1/ }),
    );
    await screen.findByTestId('needs-you-answered');
    expect(
      calls.find((call) => call.url.endsWith('/snooze'))?.body,
    ).toMatchObject({
      until: expect.stringMatching(/^2099-04-01T08:00:00-0[67]:00$/),
    });
    expect(calls.some((call) => call.url.endsWith('/answer'))).toBe(false);
  });

  it('opens the price batch sheet on the phone and approves exactly the ticked ids', async () => {
    window.matchMedia = vi.fn().mockImplementation(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const batch = item({
      key: 'price-batch:b1',
      kind: 'price-batch',
      title: '2 new prices',
      venueId: null,
      venueName: null,
      fanDate: null,
      watchers: 0,
      submissionIds: ['s1', 's2'],
      answers: [
        answer({ slug: 'approve_all', label: 'Approve all', suggested: true }),
        answer({ slug: 'review', label: 'Review', undoable: false }),
      ],
      evidence: [],
    });
    const submission = (id: string, title: string): SubmittedRow => ({
      id,
      eventId: `e-${id}`,
      title,
      venueName: 'Globe Hall',
      date: '2099-01-01',
      priceMin: '30',
      priceMax: null,
      handle: 'fan',
      avatarColor: null,
      avatarSecondColor: null,
      backedBy: 2,
      state: 'waiting',
      forYou: true,
      showOthers: 0,
      ticketUrl: null,
    });
    mockList.mockResolvedValue({
      rows: [submission('s1', 'One'), submission('s2', 'Two')],
      total: 2,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        calls.push({
          url,
          method: init?.method ?? 'GET',
          body: init?.body ? JSON.parse(init.body) : undefined,
        });
        if (url.endsWith('/needs-you/count')) return json(COUNT);
        if (url.endsWith('/answer'))
          return json({
            key: 'price-batch:b1',
            slug: 'approve_all',
            auditId: 'audit-9',
            undoable: true,
          });
        return json([batch]);
      }),
    );
    render(<NeedsYouClient item={null} />);
    const card = (await screen.findAllByTestId('needs-you-item'))[0];
    fireEvent.click(
      within(card as HTMLElement).getByRole('button', { name: 'Review' }),
    );
    const sheet = await screen.findByTestId('price-batch-sheet');
    await within(sheet).findByText('One');
    fireEvent.click(
      within(sheet).getByRole('checkbox', { name: 'Approve Two' }),
    );
    // The footer sits beside the list box, not inside it.
    fireEvent.click(screen.getByRole('button', { name: 'Approve 1' }));
    await waitFor(() =>
      expect(calls.find((call) => call.url.endsWith('/answer'))?.body).toEqual({
        submissionIds: ['s1'],
        answer: 'approve_all',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId('price-batch-sheet')).toBeNull(),
    );
  });

  it('says All clear when the queue is empty', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/needs-you/count')
          ? json({
              ...COUNT,
              decisions: 0,
              byKind: { ...COUNT.byKind, 'show-dropped': 0, bug: 0 },
            })
          : json([]),
      ),
    );
    render(<NeedsYouClient item={null} />);
    expect(
      await screen.findByTestId('needs-you-all-clear'),
    ).toBeInTheDocument();
  });

  it('draws the facts card under All clear, leaving out rows it has no number for', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/needs-you/count'))
          return json({
            ...COUNT,
            decisions: 0,
            byKind: { ...COUNT.byKind, 'show-dropped': 0, bug: 0 },
          });
        if (url.endsWith('/needs-you/facts'))
          return json({
            lastCrawl: { ok: 20, total: 21, at: '2026-11-13T09:08:00.000Z' },
            nextCrawlAt: '2099-01-01T09:07:00.000Z',
            snoozed: 0,
            nextBackAt: null,
          });
        return json([]);
      }),
    );
    render(<NeedsYouClient item={null} />);
    const facts = await screen.findByTestId('needs-you-facts');
    expect(facts).toHaveTextContent("Last night's crawl20 of 21 OK");
    expect(facts).toHaveTextContent(/Next crawlTonight, 2:07 AM/);
    // Nothing snoozed: no "Snoozed" row.
    expect(facts).not.toHaveTextContent('Snoozed');
  });

  it('leaves out Next crawl where no daily crawl runs (null outside production)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/needs-you/count'))
          return json({
            ...COUNT,
            decisions: 0,
            byKind: { ...COUNT.byKind, 'show-dropped': 0, bug: 0 },
          });
        if (url.endsWith('/needs-you/facts'))
          return json({
            lastCrawl: { ok: 20, total: 21, at: '2026-11-13T09:08:00.000Z' },
            nextCrawlAt: null,
            snoozed: 0,
            nextBackAt: null,
          });
        return json([]);
      }),
    );
    render(<NeedsYouClient item={null} />);
    const facts = await screen.findByTestId('needs-you-facts');
    expect(facts).toHaveTextContent("Last night's crawl20 of 21 OK");
    expect(facts).not.toHaveTextContent('Next crawl');
  });

  it('keeps the skeleton up while the queue loads', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    render(<NeedsYouClient item={null} />);
    expect(screen.getByTestId('needs-you-skeleton')).toBeInTheDocument();
  });

  it('opens the first item on desktop, once, and leaves it shut after a close', async () => {
    render(<NeedsYouClient item={null} />);
    const panel = await screen.findByTestId('side-panel');
    expect(panel).toHaveTextContent(
      'Olive Jones dropped off Globe Hall’s calendar',
    );
    expect(replaceMock).toHaveBeenCalledWith(
      '/admin/needs-you?item=show-dropped%3Ae1',
      { scroll: false },
    );
    fireEvent.click(within(panel).getByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByTestId('side-panel')).toBeNull());
  });

  it('keeps the list on the phone until an item is picked', async () => {
    window.matchMedia = vi.fn().mockImplementation(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    render(<NeedsYouClient item={null} />);
    await screen.findAllByTestId('needs-you-item');
    expect(screen.queryByTestId('side-panel')).toBeNull();
  });

  it('shows Couldn’t load with Try again when the list fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 500 })),
    );
    render(<NeedsYouClient item={null} />);
    expect(await screen.findByTestId('couldnt-load')).toBeInTheDocument();
  });

  it('keeps the page title above Couldn’t load (02/couldnt-load)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 500 })),
    );
    render(<NeedsYouClient item={null} />);
    await screen.findByTestId('couldnt-load');
    const title = screen.getByRole('heading', { level: 1, name: 'Needs you' });
    // `02/couldnt-load` draws the title 28/800 with no letter-spacing.
    expect(title.style.fontSize).toBe('28px');
    expect(title.style.letterSpacing).toBe('');
    expect(
      screen.getByRole('heading', { name: 'Couldn’t load Needs you' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('couldnt-load-page')).toContainElement(title);
    expect(screen.getByTestId('couldnt-load')).toHaveClass(
      'admin-couldnt-load-fill',
    );
  });

  // `02/needs-you-desktop`: a borderless card, radius 12, padding 12/14, the
  // title 14.5/700 on one line with an ellipsis; the summary 13.5.
  it('draws the desktop card light and the title on one line', async () => {
    render(<NeedsYouClient item={null} />);
    const card = (await screen.findAllByTestId('needs-you-item'))[0]!;
    expect(card.style.borderRadius).toBe('12px');
    expect(card.style.padding).toBe('12px 14px');
    expect(card.style.border).toContain('transparent');
    const title = card.querySelector('h2')!;
    expect(title.style.fontSize).toBe('14.5px');
    expect(title.style.fontWeight).toBe('700');
    expect(title.style.whiteSpace).toBe('nowrap');
    expect(title.style.textOverflow).toBe('ellipsis');
    expect(
      document.querySelector<HTMLElement>('header p')!.style.fontSize,
    ).toBe('13.5px');
  });

  // `02/needs-you-mobile`: radius 14, padding 14, a hairline border, the title
  // 15/700 wrapping at 1.3, the summary 12.5.
  it('draws the phone card as the mobile board does', async () => {
    window.matchMedia = vi.fn().mockImplementation(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    render(<NeedsYouClient item={null} />);
    await screen.findAllByTestId('needs-you-item');
    // The phone flag settles in an effect, so wait for the card to take it.
    await waitFor(() =>
      expect(
        screen.getAllByTestId('needs-you-item')[0]!.style.borderRadius,
      ).toBe('14px'),
    );
    const card = screen.getAllByTestId('needs-you-item')[0]!;
    expect(card.style.borderRadius).toBe('14px');
    expect(card.style.padding).toBe('14px');
    expect(card.style.border).not.toContain('transparent');
    const title = card.querySelector('h2')!;
    expect(title.style.fontSize).toBe('15px');
    expect(title.style.lineHeight).toBe('1.3');
    expect(title.style.whiteSpace).toBe('');
    expect(
      document.querySelector<HTMLElement>('header p')!.style.fontSize,
    ).toBe('12.5px');
  });

  it('draws the loaded title 28/800 at -0.02em', async () => {
    render(<NeedsYouClient item={null} />);
    await screen.findAllByTestId('needs-you-item');
    const title = screen.getByRole('heading', { level: 1, name: 'Needs you' });
    expect(title.style.fontSize).toBe('28px');
    expect(title.style.letterSpacing).toBe('-0.02em');
  });

  it('flags the root while the queue couldn’t load, so the phone badge hides (addendum-3 #21)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 500 })),
    );
    const { unmount } = render(<NeedsYouClient item={null} />);
    await screen.findByTestId('couldnt-load');
    // The flag is set in an effect, which can run after the state renders.
    await waitFor(() =>
      expect(document.documentElement).toHaveAttribute(NEEDS_YOU_FAILED_ATTR),
    );
    unmount();
    expect(document.documentElement).not.toHaveAttribute(NEEDS_YOU_FAILED_ATTR);
  });

  it('leaves a flag it didn’t set in place on unmount', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 500 })),
    );
    const root = document.documentElement;
    root.setAttribute(NEEDS_YOU_FAILED_ATTR, '');
    try {
      const { unmount } = render(<NeedsYouClient item={null} />);
      await screen.findByTestId('couldnt-load');
      unmount();
      expect(root).toHaveAttribute(NEEDS_YOU_FAILED_ATTR);
    } finally {
      root.removeAttribute(NEEDS_YOU_FAILED_ATTR);
    }
  });

  it('leaves the badge alone when the queue loads', async () => {
    render(<NeedsYouClient item={null} />);
    await screen.findAllByTestId('needs-you-item');
    expect(document.documentElement).not.toHaveAttribute(NEEDS_YOU_FAILED_ATTR);
  });
});
