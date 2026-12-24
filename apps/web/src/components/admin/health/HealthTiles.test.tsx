// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import {
  HealthHeader,
  HealthTiles,
  type HealthTilesProps,
} from './HealthTiles';

/** admin.css with its whitespace collapsed, for rule-level assertions. */
const ADMIN_CSS = readFileSync(
  path.resolve(__dirname, '../../../app/(protected)/admin/admin.css'),
  'utf8',
).replace(/\s+/g, ' ');

/** The body of `selector` inside the phone (max-width: 720px) block. */
const phoneRule = (selector: string): string =>
  new RegExp(
    `@media \\(max-width: 720px\\) \\{[^@]*?${selector.replace(/\./g, '\\.')} \\{([^}]*)\\}`,
  ).exec(ADMIN_CSS)?.[1] ?? '';

const PHONE_HEAD_RULE = phoneRule('.health-head');
const PHONE_SUMMARY_RULE = phoneRule('.health-head .health-phone');

// The cost tile opens the budget panel, which reads the router and a session.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: async () => 'token' }),
}));

// The panel picks a side panel or a sheet by media query; jsdom has none.
beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const props: HealthTilesProps = {
  crawl: {
    ok: 20,
    total: 21,
    failed: 0,
    finishedAt: '2026-11-12T10:41:00Z',
    shows: 1204,
    added: 38,
  },
  artists: { matched: 1842, noMatch: 177, soon: 9 },
  artistCounts: {
    matched: 1000,
    auto_matched: 842,
    to_check: 23,
    to_check_soon: 9,
    to_check_later: 10,
    to_check_none: 4,
    no_match: 177,
  },
  cost: {
    month: 11,
    mtdUsd: 4.12,
    budgetUsd: 15,
    paceUsd: 10.3,
    state: 'under',
  },
  settings: {
    llmMonthlyBudgetUsd: 15,
    llmBudgetWarnAtPercent: 75,
    llmBudgetFallbackToStructured: false,
    approvePricesMyself: false,
    approveReportsMyself: false,
    updatedAt: null,
    updatedBy: null,
  },
  lastMonthUsd: 17.85,
  delivery: {
    lastSentAt: '2026-11-12T15:02:00Z',
    sent: 12,
    failed: 1,
    suppressed: 0,
    other: 0,
    hours: 24,
    state: 'sending',
    recentBounced: 0,
    recentTotal: 12,
    lastFailedAt: null,
    lastFailureReason: null,
    recentSends: [],
    sentToday: 12,
    bouncedToday: 0,
  },
};

describe('HealthTiles', () => {
  it('draws the On time crawl and the board’s copy', () => {
    render(<HealthTiles {...props} />);
    const crawl = screen.getByTestId('health-tile-crawl-onTime');
    expect(crawl).toHaveTextContent('20 of 21');
    expect(crawl).toHaveTextContent('Finished 3:41 AM · 1,204 shows, 38 new');
    expect(within(crawl).getByText('On time')).toBeInTheDocument();
    const artists = screen.getByTestId('health-tile-artists');
    expect(artists).toHaveTextContent(
      ADMIN_COPY.health.tiles.artists.matched('177'),
    );
    expect(artists).toHaveTextContent(
      ADMIN_COPY.health.tiles.artists.soon('9'),
    );
  });

  it('draws N failed', () => {
    render(
      <HealthTiles {...props} crawl={{ ...props.crawl, ok: 17, failed: 4 }} />,
    );
    const crawl = screen.getByTestId('health-tile-crawl-failed');
    expect(within(crawl).getByText('4 failed')).toBeInTheDocument();
    // No failure in Needs you: the line is the count alone.
    expect(within(crawl).getByText('4 failed.')).toBeInTheDocument();
    expect(crawl).not.toHaveTextContent('Needs you');
  });

  it.each([
    [3, '4 failed. The 3 new failures are in Needs you.'],
    [1, '4 failed. The new failure is in Needs you.'],
  ])('says %i new failures are in Needs you', (count, line) => {
    render(
      <HealthTiles
        {...props}
        crawl={{ ...props.crawl, ok: 17, failed: 4 }}
        newInNeedsYou={count}
      />,
    );
    expect(screen.getByTestId('health-tile-crawl-failed')).toHaveTextContent(
      line,
    );
  });

  it('draws Missed when last night’s nightly never started, at its real time', () => {
    render(
      <HealthTiles
        {...props}
        crawl={{ ...props.crawl, ok: 0, total: 0 }}
        // Nov 12 2026 is winter time: 09:07Z is 2:07 AM MST.
        missedAt="2026-11-12T09:07:00.000Z"
      />,
    );
    const crawl = screen.getByTestId('health-tile-crawl-missed');
    expect(crawl).toHaveTextContent('Didn’t run');
    expect(crawl).toHaveTextContent('The 2:07 AM job never started.');
    expect(crawl).not.toHaveTextContent('GitHub');
    const pill = within(crawl).getByText('Missed');
    expect(pill.style.color).toBe('var(--danger)');
    // The tile size: 22px high, as the board draws it (the 11.5px/11px text
    // is pinned in StatusBadge.test, since jsdom may drop var() values).
    expect(pill.style.height).toBe('22px');
  });

  it.each([
    ['under', 'Under budget', 'of $15 budget · on pace for $10.30'],
    ['willGoOver', 'Will go over', 'of $15 budget · on pace for $10.30'],
  ] satisfies Array<[HealthTilesProps['cost']['state'], string, string]>)(
    'draws the %s cost state',
    (state, pill, detail) => {
      render(<HealthTiles {...props} cost={{ ...props.cost, state }} />);
      const tile = screen.getByTestId(`health-tile-cost-${state}`);
      expect(within(tile).getAllByText(pill).length).toBeGreaterThan(0);
      expect(tile).toHaveTextContent(detail);
      expect(tile).toHaveTextContent('$4.12');
    },
  );

  it('draws Over budget as a warning with the amount over (01/budget-tiles)', () => {
    render(
      <HealthTiles
        {...props}
        cost={{ ...props.cost, mtdUsd: 16.2, state: 'over' }}
      />,
    );
    const tile = screen.getByTestId('health-tile-cost-over');
    expect(tile).toHaveTextContent(
      ADMIN_COPY.health.tiles.cost.over('$1.20', '$15'),
    );
    // The pill text renders twice (desk and phone spans); the badge is their parent.
    const [label] = within(tile).getAllByText(
      ADMIN_COPY.health.tiles.cost.overPill,
    );
    expect(label?.parentElement?.style.color).toBe('var(--warning)');
  });

  it('has no budget line when no budget is set (G5), and the tile links to the panel', () => {
    render(
      <HealthTiles
        {...props}
        cost={{ ...props.cost, budgetUsd: null, state: 'noBudget' }}
      />,
    );
    const tile = screen.getByTestId('health-tile-cost-noBudget');
    expect(tile).toHaveTextContent(
      ADMIN_COPY.health.tiles.cost.noBudget('$10.30'),
    );
    expect(tile).not.toHaveTextContent('of $');
    expect(
      within(tile).getByText(ADMIN_COPY.health.tiles.cost.setBudget),
    ).toBeInTheDocument();
  });

  it('makes the cost tile the way into the budget panel', () => {
    render(<HealthTiles {...props} />);
    const trigger = screen.getByTestId('llm-budget-trigger');
    expect(trigger).toHaveAttribute('role', 'button');
    expect(trigger).toContainElement(
      screen.getByTestId('health-tile-cost-under'),
    );
  });

  it.each([
    [
      { state: 'sending', bouncedToday: 0 },
      'Sending',
      'Up',
      'Last sent 8:02 AM · none bounced today',
    ],
    [
      { state: 'sending', bouncedToday: 2 },
      'Sending',
      'Up',
      'Last sent 8:02 AM · 2 bounced today',
    ],
    [
      { state: 'bouncing', recentBounced: 4, recentTotal: 20 },
      'Bouncing',
      'Check',
      '4 of the last 20 bounced',
    ],
    [
      { state: 'failing', lastFailedAt: '2026-11-12T16:14:00Z' },
      'Failing',
      'Down',
      'The last 3 sends failed · 9:14 AM',
    ],
    [
      { state: 'quiet', lastSentAt: '2026-11-21T15:02:00Z' },
      'Quiet',
      'Idle',
      'Nothing to send since Nov 21',
    ],
  ] satisfies Array<
    [Partial<HealthTilesProps['delivery']>, string, string, string]
  >)('draws the email tile for %o', (delivery, value, pill, detail) => {
    render(
      <HealthTiles {...props} delivery={{ ...props.delivery, ...delivery }} />,
    );
    const tile = screen.getByTestId(`health-tile-email-${delivery.state}`);
    expect(tile).toHaveTextContent(value);
    expect(within(tile).getByText(pill)).toBeInTheDocument();
    expect(tile).toHaveTextContent(detail);
  });
});

describe('HealthHeader', () => {
  it('summary and button read the same count (G11)', () => {
    render(<HealthHeader needsYou={14} href="/admin/review" />);
    expect(
      screen.getByText(
        "Everything is running. 14 things need you, and they're already in Needs you.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Open Needs you · 14/ }),
    ).toHaveAttribute('href', '/admin/review');
  });

  it('hides the button and the page title on the phone (class-driven, never an inline display)', () => {
    render(<HealthHeader needsYou={14} href="/admin/review" />);
    const link = screen.getByTestId('health-open-needs-you');
    expect(link.parentElement).toHaveClass('health-desk');
    expect(link.style.display).toBe('inline-flex');
    expect(screen.getByRole('heading', { level: 1 })).toHaveClass(
      'health-desk',
    );
  });

  it('pulls the phone summary up under the shell title, only when there is one', () => {
    const { container, unmount } = render(
      <HealthHeader needsYou={14} href="/admin/review" />,
    );
    expect(container.firstElementChild).toHaveClass('health-head');
    unmount();
    const empty = render(<HealthHeader needsYou={null} href="/admin/review" />);
    expect(empty.container.firstElementChild).not.toHaveClass('health-head');
    // 03/health-mobile: summary 2px under the title, tiles 12px under it.
    expect(PHONE_HEAD_RULE).toContain('margin-top: -14px');
    expect(PHONE_HEAD_RULE).toContain('margin-bottom: -4px');
    // The phone summary is 12.5px on the board; desktop keeps SectionHead's.
    expect(PHONE_SUMMARY_RULE).toContain('font-size: 12.5px');
  });

  it('drops the count, not the button, when it fails to load', () => {
    render(<HealthHeader needsYou={null} href="/admin/review" />);
    expect(screen.queryByText(/Everything is running/)).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Open Needs you' }),
    ).toBeInTheDocument();
  });
});
