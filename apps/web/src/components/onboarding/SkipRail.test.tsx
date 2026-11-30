// @vitest-environment jsdom

import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

const sent = Promise.resolve();
const markOnboarded = vi.fn(() => sent);
vi.mock('./lib/use-mark-onboarded', () => ({
  useMarkOnboarded: () => markOnboarded,
}));
const leaveTour = vi.fn(async (_href: string, _sent?: Promise<void>) => {});
vi.mock('./lib/leave-tour', () => ({
  leaveTour: (href: string, after?: Promise<void>) => leaveTour(href, after),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} data-next-link="" {...rest}>
      {children}
    </a>
  ),
}));

import {
  ARTIST_PICKS_KEY,
  GENRE_PICKS_KEY,
  writePicks,
  readPicks,
} from '@/components/consumer/artist-picker';
import { SkipRail } from './SkipRail';

afterEach(() => {
  cleanup();
  markOnboarded.mockClear();
  leaveTour.mockClear();
  window.sessionStorage.clear();
});

describe('SkipRail — three weights, one position (#794)', () => {
  it.each([
    ['default', { kind: 'default', href: '/events' }],
    [
      'mid-intent',
      { kind: 'mid-intent', destinationLabel: 'Geese', href: '/events/e1' },
    ],
    ['menu', { kind: 'menu' }],
  ] as const)(
    'leaves through a plain anchor, never next/link (%s)',
    (_label, mode) => {
      // Next's client router replays a mid-tour bounce back to /onboarding
      // from memory, so a <Link> Skip sent no request and stayed on the tour
      // (Hugh's staging walk, 2026-11-28). A plain anchor is a full load.
      render(<SkipRail mode={mode} />);
      const skip = screen.getByRole('link');
      expect(skip.hasAttribute('data-next-link')).toBe(false);
    },
  );

  it('renders a quiet mono link by default', () => {
    render(<SkipRail mode={{ kind: 'default', href: '/events' }} />);
    const skip = screen.getByRole('link', { name: /^skip$/i });
    expect(skip.getAttribute('href')).toBe('/events');
    // Quiet means no button chrome — a border here would read as a CTA.
    expect(skip.style.border).toBe('');
  });

  it('names the destination and goes loud mid-intent', () => {
    render(
      <SkipRail
        mode={{
          kind: 'mid-intent',
          destinationLabel: 'Geese',
          href: '/events/e1',
        }}
      />,
    );
    const skip = screen.getByRole('link', { name: /skip: back to geese/i });
    expect(skip.getAttribute('href')).toBe('/events/e1');
    expect(skip.style.border).toContain('var(--border-strong)');
  });

  it('states the pending action mid-intent so the tour explains itself', () => {
    render(
      <SkipRail
        mode={{
          kind: 'mid-intent',
          destinationLabel: 'Geese',
          href: '/events/e1',
        }}
      />,
    );
    expect(screen.getByRole('status').textContent).toBe(
      "Watching Geese. We'll take you back",
    );
  });

  it('reads Close with no pending strip when entered from the account menu', () => {
    render(<SkipRail mode={{ kind: 'menu' }} />);
    expect(screen.getByRole('link', { name: /^close$/i })).not.toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows no pending strip by default either', () => {
    render(<SkipRail mode={{ kind: 'default', href: '/events' }} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  // The mirrors survive the upgrade round-trip on purpose. Leaving on purpose
  // is the opposite of that, and a stale genre mirror would silently pre-filter
  // the next visit against buckets the lede promised we never saved.
  describe('leaving on purpose drops both pick mirrors', () => {
    it.each([
      ['default', { kind: 'default', href: '/events' }, /^skip$/i],
      ['menu', { kind: 'menu' }, /^close$/i],
      [
        'mid-intent',
        { kind: 'mid-intent', destinationLabel: 'Geese', href: '/events/e1' },
        /geese/i,
      ],
    ] as const)('on the %s exit', (_label, mode, name) => {
      writePicks(GENRE_PICKS_KEY, ['punk']);
      writePicks(ARTIST_PICKS_KEY, ['aa']);

      render(<SkipRail mode={mode} />);
      fireEvent.click(screen.getByRole('link', { name }));

      expect(readPicks(GENRE_PICKS_KEY)).toEqual([]);
      expect(readPicks(ARTIST_PICKS_KEY)).toEqual([]);
    });
  });

  // Skipping is done, like finishing: the proxy sends an unmarked new account
  // back to the tour. A plain press leaves through `leaveTour` (a full load,
  // once the stamp is sent); a new-tab click keeps the browser's own handling.
  describe('skipping records the tour as done (onboarding required)', () => {
    it('leaves through leaveTour on a plain click, after the stamp is sent', () => {
      render(<SkipRail mode={{ kind: 'default', href: '/events?tab=x' }} />);
      const link = screen.getByRole('link', { name: /^skip$/i });
      const event = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
      });
      link.dispatchEvent(event);
      expect(markOnboarded).toHaveBeenCalledTimes(1);
      // The component holds the navigation so the unload waits for the send.
      expect(event.defaultPrevented).toBe(true);
      expect(leaveTour).toHaveBeenCalledWith(
        new URL('/events?tab=x', window.location.origin).href,
        sent,
      );
    });

    it('sends one leave for a double press during the stamp wait', () => {
      render(<SkipRail mode={{ kind: 'default', href: '/events' }} />);
      const link = screen.getByRole('link', { name: /^skip$/i });
      fireEvent.click(link);
      fireEvent.click(link);
      expect(markOnboarded).toHaveBeenCalledTimes(1);
      expect(leaveTour).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['meta', { metaKey: true }],
      ['ctrl', { ctrlKey: true }],
      ['shift', { shiftKey: true }],
    ])(
      'marks it on a %s-click and lets the browser open the new tab',
      (_label, init) => {
        render(<SkipRail mode={{ kind: 'default', href: '/events' }} />);
        const link = screen.getByRole('link', { name: /^skip$/i });
        const event = new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          ...init,
        });
        link.dispatchEvent(event);
        expect(markOnboarded).toHaveBeenCalledTimes(1);
        expect(event.defaultPrevented).toBe(false);
        expect(leaveTour).not.toHaveBeenCalled();
      },
    );

    it('marks it on a middle-click, which opens a new tab with no click event', () => {
      render(<SkipRail mode={{ kind: 'default', href: '/events' }} />);
      fireEvent(
        screen.getByRole('link', { name: /^skip$/i }),
        new MouseEvent('auxclick', { bubbles: true, button: 1 }),
      );
      expect(markOnboarded).toHaveBeenCalledTimes(1);
    });

    // Lane 9d finding 1: `auxclick` fires for the right button too, which
    // opens a context menu and leaves the tour, on both links.
    it('does not mark it on a right-click', () => {
      render(<SkipRail mode={{ kind: 'default', href: '/events' }} />);
      fireEvent(
        screen.getByRole('link', { name: /^skip$/i }),
        new MouseEvent('auxclick', { bubbles: true, button: 2 }),
      );
      expect(markOnboarded).not.toHaveBeenCalled();
    });

    it('does not mark it on a right-click of the mid-intent link', () => {
      render(
        <SkipRail
          mode={{
            kind: 'mid-intent',
            href: '/events/e1',
            destinationLabel: 'Tigers Jaw',
          }}
        />,
      );
      const link = screen.getByRole('link', { name: /tigers jaw/i });
      fireEvent(link, new MouseEvent('auxclick', { bubbles: true, button: 2 }));
      expect(markOnboarded).not.toHaveBeenCalled();
      fireEvent(link, new MouseEvent('auxclick', { bubbles: true, button: 1 }));
      expect(markOnboarded).toHaveBeenCalledTimes(1);
    });

    it('marks it from the menu entry and the mid-intent link too', () => {
      render(<SkipRail mode={{ kind: 'menu' }} />);
      fireEvent.click(screen.getByRole('link', { name: /^close$/i }));
      cleanup();
      render(
        <SkipRail
          mode={{
            kind: 'mid-intent',
            href: '/events/e1',
            destinationLabel: 'Tigers Jaw',
          }}
        />,
      );
      fireEvent.click(screen.getByRole('link', { name: /tigers jaw/i }));
      expect(markOnboarded).toHaveBeenCalledTimes(2);
    });
  });
});
