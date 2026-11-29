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
  });

  it('puts hidden venues in one collapsed row, listed on show', () => {
    render(
      <VenueGrid
        crawlRunsHref="/admin/crawl"
        groups={groups({ hidden: [cell('Ogden'), cell('Larimer')] })}
      />,
    );
    const row = screen.getByTestId('venue-grid-hidden');
    expect(row).toHaveTextContent(grid.hiddenSummary(2));
    expect(within(row).queryByRole('link')).toBeNull();
    fireEvent.click(within(row).getByRole('button'));
    expect(within(row).getAllByRole('link')).toHaveLength(2);
  });
});
