// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import type { TicketPageCheck } from '@concert-crawl/types';

const getToken = vi.fn(async () => 'token');
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ getToken }) }));

const read = vi.fn<() => Promise<TicketPageCheck | null>>();
const start = vi.fn<() => Promise<TicketPageCheck | null>>();
vi.mock(import('./ticket-check-api'), async (original) => ({
  ...(await original()),
  ticketCheckApi: () => ({ read, start }),
}));

import {
  POLL_MS,
  TicketCheckLine,
  TicketCheckRow,
  linesOf,
} from './TicketPageCheck';
import { ticketCheckFrom } from './ticket-check-api';

const NOT_CHECKED: TicketPageCheck = {
  state: 'not_checked',
  checkedAt: null,
  priceMin: null,
  priceMax: null,
  priceLabel: null,
  fees: null,
  httpStatus: null,
};
// 9:22 AM Mountain Time.
const AT = '2026-12-23T16:22:00.000Z';
const TODAY = '2026-12-23';
const check = (over: Partial<TicketPageCheck>): TicketPageCheck => ({
  ...NOT_CHECKED,
  checkedAt: AT,
  ...over,
});
const FOUND = check({
  state: 'price',
  priceMin: '45.50',
  priceLabel: 'GA',
  fees: 'extra',
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-23T18:00:00.000Z'));
  read.mockResolvedValue(NOT_CHECKED);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

const row = () => screen.getByTestId('ticket-page-check');
const flush = () => act(async () => vi.advanceTimersByTimeAsync(0));

describe('linesOf (addendum 12, section 01)', () => {
  it.each([
    [NOT_CHECKED, 'Not checked', null],
    [FOUND, 'GA from $45.50, fees extra', 'Read today, 9:22 AM'],
    [
      check({ state: 'no_price' }),
      'No price on the page',
      'Read today, 9:22 AM',
    ],
    [
      check({ state: 'not_allowed' }),
      'The seller doesn’t allow checks',
      'Its robots.txt says no. Open the page yourself.',
    ],
    [
      check({ state: 'refused', httpStatus: 429 }),
      'The seller turned us away',
      'It answered 429. Try again tomorrow, or open the page yourself.',
    ],
    [
      check({ state: 'failed' }),
      'Couldn’t open the page',
      'Tried today, 9:22 AM',
    ],
  ])('draws $state', (state, value, sub) => {
    expect(linesOf(state, TODAY)).toEqual({ value, sub });
  });

  it('names the day of an older read', () => {
    expect(linesOf(check({ state: 'no_price' }), '2026-12-25').sub).toBe(
      'Read Dec 23, 9:22 AM',
    );
  });

  it('writes a range, or a lowest price, when the page names no ticket', () => {
    const price = { state: 'price', priceMin: '25.00' } as const;
    expect(linesOf(check({ ...price, priceMax: '40.00' }), TODAY).value).toBe(
      '$25–$40',
    );
    expect(linesOf(check({ ...price, fees: 'included' }), TODAY).value).toBe(
      'From $25, fees included',
    );
  });
});

describe('Check now', () => {
  it('starts a check, then shows the price once it is read', async () => {
    start.mockResolvedValue(check({ state: 'checking', checkedAt: null }));
    render(<TicketCheckLine eventId="e1" initial={NOT_CHECKED} phone />);
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    expect(row()).toHaveTextContent('Checking…You can leave this page.');
    expect(screen.queryByRole('button')).toBeNull();
    // The pressed button is gone; the focus stays on the row.
    expect(row()).toHaveFocus();
    await flush();
    read.mockResolvedValue(FOUND);
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(row()).toHaveTextContent('GA from $45.50, fees extra');
    expect(
      screen.getByRole('button', { name: 'Check again' }),
    ).toBeInTheDocument();
    read.mockClear();
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS * 3));
    expect(read).not.toHaveBeenCalled();
  });

  it('leaves nothing to press after a seller’s no', () => {
    for (const state of ['not_allowed', 'refused'] as const) {
      render(
        <TicketCheckLine
          eventId="e1"
          initial={check({ state })}
          phone={false}
        />,
      );
      expect(screen.queryByRole('button')).toBeNull();
      cleanup();
    }
  });

  it('says so when the press didn’t reach us, and can be pressed again', async () => {
    start.mockRejectedValue(new Error('offline'));
    render(<TicketCheckLine eventId="e1" initial={NOT_CHECKED} phone />);
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    await flush();
    expect(row()).toHaveTextContent('Couldn’t start the check');
    expect(screen.getByRole('button', { name: 'Check now' })).toBeVisible();
  });

  it('shows the check when only the answer to the press was lost', async () => {
    start.mockRejectedValue(new Error('timeout'));
    read.mockResolvedValue(check({ state: 'checking', checkedAt: null }));
    render(<TicketCheckLine eventId="e1" initial={NOT_CHECKED} phone />);
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    await flush();
    expect(row()).toHaveTextContent('Checking…');
    read.mockResolvedValue(FOUND);
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(row()).toHaveTextContent('GA from $45.50');
  });

  it('does not ask after a check whose press is not answered yet', async () => {
    let answer: (value: TicketPageCheck) => void = () => {};
    start.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    render(<TicketCheckLine eventId="e1" initial={NOT_CHECKED} phone />);
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS * 2));
    expect(read).not.toHaveBeenCalled();
    answer(check({ state: 'refused', httpStatus: 403 }));
    await flush();
    expect(row()).toHaveTextContent('The seller turned us away');
  });

  it('stops when the page is no longer ours to check', async () => {
    read.mockResolvedValue(null);
    render(
      <TicketCheckLine
        eventId="e1"
        initial={check({ state: 'checking', checkedAt: null })}
        phone
      />,
    );
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS));
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS * 3));
    expect(read).toHaveBeenCalledTimes(1);
    expect(row()).toHaveTextContent('Ticket page: Not checked');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('reads the latest when a Needs you item opens on an older list', async () => {
    read.mockResolvedValue(FOUND);
    render(<TicketCheckRow eventId="e1" initial={NOT_CHECKED} divided />);
    await flush();
    expect(row()).toHaveTextContent('GA from $45.50, fees extra');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps asking when an answer takes longer than the interval', async () => {
    let answer: (value: TicketPageCheck) => void = () => {};
    read.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    render(
      <TicketCheckLine
        eventId="e1"
        initial={check({ state: 'checking', checkedAt: null })}
        phone
      />,
    );
    await act(async () => vi.advanceTimersByTimeAsync(POLL_MS * 3));
    expect(read).toHaveBeenCalledTimes(1);
    answer(FOUND);
    await flush();
    expect(row()).toHaveTextContent('GA from $45.50');
  });
});

describe('ticketCheckFrom', () => {
  it('reads a check, and drops one it can’t draw', () => {
    expect(ticketCheckFrom(FOUND)).toEqual(FOUND);
    expect(ticketCheckFrom(null)).toBeNull();
    expect(ticketCheckFrom(undefined)).toBeNull();
    expect(ticketCheckFrom({ ...FOUND, state: 'new_state' })).toBeNull();
    expect(ticketCheckFrom({ ...FOUND, priceMin: null })).toBeNull();
  });
});
