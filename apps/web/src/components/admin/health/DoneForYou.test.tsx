// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { DoneForYou } from './DoneForYou';
import { SiteCard } from './SiteCard';

afterEach(cleanup);

const copy = ADMIN_COPY.health;

describe('<DoneForYou />', () => {
  it('lists each row with its time', () => {
    render(
      <DoneForYou
        rows={[
          {
            key: 'a',
            kind: 'price',
            text: 'Published 5 prices a second fan confirmed',
            at: '2026-11-12T10:41:00.000Z',
          },
        ]}
      />,
    );
    expect(screen.getByText(copy.doneForYou.title)).toBeTruthy();
    expect(
      screen.getByText('Published 5 prices a second fan confirmed'),
    ).toBeTruthy();
    expect(screen.getByText('3:41 AM')).toBeTruthy();
  });

  it('says so when the night was quiet', () => {
    render(<DoneForYou rows={[]} />);
    expect(screen.getByText(copy.doneForYou.empty)).toBeTruthy();
  });

  it('says it could not load, never a quiet night, when the read failed', () => {
    render(<DoneForYou rows={null} />);
    expect(screen.getByText(copy.doneForYou.failed)).toBeTruthy();
    expect(screen.queryByText(copy.doneForYou.empty)).toBeNull();
  });
});

describe('<SiteCard />', () => {
  const delivery = {
    lastSentAt: '2026-11-12T15:02:00.000Z',
    sent: 12,
    failed: 0,
    suppressed: 0,
    other: 0,
    hours: 24,
    state: 'sending',
    recentBounced: 0,
    recentTotal: 12,
    lastFailedAt: '2026-11-19T21:10:00.000Z',
    lastFailureReason: null,
    recentSends: [],
    sentToday: 38,
    bouncedToday: 0,
  } as const;

  it('draws the four Email rows from the board', () => {
    render(<SiteCard delivery={delivery} />);
    expect(screen.getByText(copy.email.title)).toBeTruthy();
    expect(screen.getByTestId('email-card-last-sent')).toHaveTextContent(
      `${copy.email.lastSent}8:02 AM`,
    );
    expect(screen.getByTestId('email-card-sent-today')).toHaveTextContent(
      `${copy.email.sentToday}38`,
    );
    expect(screen.getByTestId('email-card-bounced-today')).toHaveTextContent(
      `${copy.email.bouncedToday}0`,
    );
    expect(screen.getByTestId('email-card-last-failure')).toHaveTextContent(
      `${copy.email.lastFailure}Nov 19, 2:10 PM`,
    );
  });

  it('says Never and None when nothing was sent or failed', () => {
    render(
      <SiteCard
        delivery={{ ...delivery, lastSentAt: null, lastFailedAt: null }}
      />,
    );
    expect(screen.getByText(copy.email.never)).toBeTruthy();
    expect(screen.getByText(copy.email.none)).toBeTruthy();
  });
});
