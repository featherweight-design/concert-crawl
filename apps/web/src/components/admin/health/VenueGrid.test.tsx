// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { VenueGrid } from './VenueGrid';
import type { GridCell, GridGroup } from './health-model';

afterEach(cleanup);

const grid = ADMIN_COPY.health.grid;

const cell = (
  name: string,
  failures = 0,
  autoPaused = false,
  patch: Partial<GridCell> = {},
): GridCell => ({
  id: name.toLowerCase(),
  name,
  failures,
  autoPaused,
  blockStatus: null,
  blockedAt: null,
  pausedAt: null,
  pauseReason: null,
  pauseNote: null,
  resumeOn: null,
  robotsCheckedAt: null,
  hiddenReason: null,
  hiddenNote: null,
  hiddenAt: null,
  removedAt: null,
  ...patch,
});

/** Every group, empty unless given. */
const groups = (
  some: Partial<Record<GridGroup, GridCell[]>>,
): Record<GridGroup, GridCell[]> => ({
  failed: [],
  blocked: [],
  paused: [],
  robots: [],
  quiet: [],
  ok: [],
  hidden: [],
  ...some,
});

describe('VenueGrid', () => {
  it('draws the Crawl runs chevron and label on one line, desktop only', () => {
    render(
      <VenueGrid
        crawlRunsHref="/admin/crawl"
        groups={groups({ ok: [cell('Ogden')] })}
      />,
    );
    const link = screen.getByRole('link', { name: /Crawl runs/ });
    expect(link.style.display).toBe('inline-flex');
    expect(link.style.alignItems).toBe('center');
    expect(link.parentElement).toHaveClass('health-desk');
  });

  it('keeps a small Runs link on the phone, chevron after', () => {
    render(
      <VenueGrid
        crawlRunsHref="/admin/crawl"
        groups={groups({ ok: [cell('Ogden')] })}
      />,
    );
    const link = screen.getByTestId('venue-grid-runs-phone');
    expect(link).toHaveAttribute('href', '/admin/crawl');
    expect(link).toHaveTextContent('Runs');
    expect(link.parentElement).toHaveClass('health-phone');
  });

  it('draws each group with its count, line and link', () => {
    render(
      <VenueGrid
        crawlRunsHref="/admin/crawl"
        groups={groups({
          failed: [cell('Junkyard', 3, true)],
          paused: [cell('Levitt')],
          quiet: [cell('Ball Arena')],
          ok: [cell('Bluebird'), cell('Ogden')],
        })}
      />,
    );
    const failed = screen.getByTestId('venue-grid-failed');
    expect(failed).toHaveTextContent('Failed1');
    expect(failed).toHaveTextContent('3rd failure · auto-paused');
    expect(within(failed).getByRole('link')).toHaveAttribute(
      'href',
      '/admin/venues/junkyard?tab=runs',
    );
    // OK cells open the Runs tab too.
    expect(
      within(screen.getByTestId('venue-grid-ok')).getAllByRole('link')[0],
    ).toHaveAttribute('href', '/admin/venues/bluebird?tab=runs');
    expect(screen.getByTestId('venue-grid-paused')).toHaveTextContent(
      `Levitt${grid.pausedNoReason}`,
    );
    expect(screen.getByTestId('venue-grid-quiet')).toHaveTextContent(
      'Page unchanged',
    );
    expect(
      within(screen.getByTestId('venue-grid-ok')).getAllByRole('link'),
    ).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Crawl runs' })).toHaveAttribute(
      'href',
      '/admin/crawl',
    );
  });

  it.each([
    [[], 'Worst first. Every venue opens its own page on the Runs tab.'],
    [
      ['Junkyard'],
      'Worst first. Every venue opens its own page on the Runs tab. Only Junkyard is in Needs you.',
    ],
    [
      ['Junkyard', 'Levitt'],
      'Worst first. Every venue opens its own page on the Runs tab. Junkyard and Levitt are in Needs you.',
    ],
    [
      ['Junkyard', 'Levitt', 'Ogden'],
      'Worst first. Every venue opens its own page on the Runs tab. 3 venues are in Needs you.',
    ],
  ])('footer with %j in Needs you', (inNeedsYou, footer) => {
    render(
      <VenueGrid
        crawlRunsHref="/admin/crawl"
        groups={groups({ ok: [cell('Ogden')] })}
        inNeedsYou={inNeedsYou}
      />,
    );
    expect(screen.getByTestId('venue-grid-footer').textContent).toBe(footer);
  });

  it('skips empty groups', () => {
    render(
      <VenueGrid
        crawlRunsHref="/admin/crawl"
        groups={groups({ ok: [cell('Ogden')] })}
      />,
    );
    expect(screen.queryByTestId('venue-grid-failed')).toBeNull();
    expect(screen.getByTestId('venue-grid-ok')).toBeInTheDocument();
  });

  it('reads each group’s own line (G6)', () => {
    render(
      <VenueGrid
        crawlRunsHref="/admin/crawl"
        groups={groups({
          blocked: [
            cell('Globe Hall', 0, false, {
              blockStatus: 403,
              blockedAt: '2026-11-22T18:00:00Z',
            }),
          ],
          paused: [
            cell('Levitt', 0, false, {
              pauseReason: 'waiting_on_permission',
              pausedAt: '2026-11-18T18:00:00Z',
            }),
            cell('Meow Wolf'),
            cell('Fiddler', 0, false, {
              pauseReason: 'other',
              pauseNote: 'Off-season',
              resumeOn: '2027-04-01',
            }),
          ],
          robots: [
            cell('Black Box', 0, false, {
              robotsCheckedAt: '2026-11-20T18:00:00Z',
            }),
            cell('Marquis', 0, false, { robotsUnread: true }),
          ],
        })}
      />,
    );
    expect(screen.getByTestId('venue-grid-blocked')).toHaveTextContent(
      `${grid.groups.blocked}1Globe Hall${grid.blockedLine(403, 'Nov 22')}`,
    );
    const paused = screen.getByTestId('venue-grid-paused');
    expect(paused).toHaveTextContent('Asked the venue · Nov 18');
    expect(paused).toHaveTextContent(grid.pausedNoReason);
    expect(paused).toHaveTextContent('Off-season · back Apr 1');
    expect(screen.getByTestId('venue-grid-robots')).toHaveTextContent(
      grid.robotsLine('Nov 20'),
    );
    expect(screen.getByTestId('venue-grid-robots')).toHaveTextContent(
      grid.robotsUnreadLine,
    );
  });

  it('reads a blocked line from the code and date, then the date, then bare', () => {
    const line = (patch: Partial<GridCell>) => {
      const { unmount } = render(
        <VenueGrid
          crawlRunsHref="/admin/crawl"
          groups={groups({ blocked: [cell('Globe Hall', 0, false, patch)] })}
        />,
      );
      // The line keeps its tail whole with a non-breaking space.
      const text = (
        screen.getByTestId('venue-grid-blocked').textContent ?? ''
      ).replaceAll('\u00a0', ' ');
      unmount();
      return text;
    };
    const when = '2026-11-22T18:00:00Z';
    expect(line({ blockStatus: 403, blockedAt: when })).toContain(
      grid.blockedLine(403, 'Nov 22'),
    );
    expect(line({ blockedAt: when })).toContain(
      grid.blockedLine(null, 'Nov 22'),
    );
    expect(line({})).toContain(grid.blockedLine(null, null));
    expect(grid.blockedLine(null, 'Nov 22')).toBe('Blocked since Nov 22');
    expect(grid.blockedLine(null, null)).toBe('Blocked');
  });

  it('keeps the part after the last dot whole', () => {
    render(
      <VenueGrid
        crawlRunsHref="/admin/crawl"
        groups={groups({
          failed: [cell('Junkyard', 3, true)],
        })}
      />,
    );
    const tail = within(screen.getByTestId('venue-grid-failed')).getByText(
      /auto-paused/,
    );
    expect(tail).toHaveStyle({ whiteSpace: 'nowrap', flex: 'none' });
  });

  it('puts hidden venues in one dashed row, shut on load, opened in place', () => {
    render(
      <VenueGrid
        crawlRunsHref="/admin/crawl"
        groups={groups({
          hidden: [
            cell('Herman', 0, false, {
              hiddenReason: 'venue_closed',
              hiddenAt: '2026-11-02T18:00:00Z',
            }),
            cell('Moe', 0, false, { hiddenAt: '2026-10-20T18:00:00Z' }),
            cell('Walnut', 0, false, {
              hiddenReason: 'not_music_venue',
              hiddenAt: '2026-10-01T18:00:00Z',
              removedAt: '2026-10-14T18:00:00Z',
            }),
            cell('Bare'),
          ],
        })}
      />,
    );
    const row = screen.getByTestId('venue-grid-hidden');
    const toggle = within(row).getByRole('button');
    expect(row).toHaveTextContent(grid.hiddenSummary(4));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(row).queryByRole('link')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const links = within(row).getAllByRole('link');
    expect(links).toHaveLength(4);
    expect(links[0]).toHaveTextContent(
      grid.hiddenLine(grid.hiddenReasons.venue_closed, 'Nov 2'),
    );
    expect(links[1]).toHaveTextContent(
      grid.hiddenLine(grid.hiddenNoReason, 'Oct 20'),
    );
    // A removal wins over the hide: "Taken down", with its own date.
    expect(links[2]).toHaveTextContent(
      grid.hiddenLine(grid.takenDownLine, 'Oct 14'),
    );
    expect(links[3]).toHaveTextContent(
      grid.hiddenLine(grid.hiddenNoReason, null),
    );
    // The venue's page, not its Runs tab.
    expect(links[0]).toHaveAttribute(
      'href',
      '/admin/venues/herman?tab=overview',
    );
    expect(row).toHaveTextContent(grid.hiddenNote);
    fireEvent.click(toggle);
    expect(within(row).queryByRole('link')).toBeNull();
  });
});
