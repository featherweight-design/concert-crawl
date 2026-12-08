// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('@clerk/nextjs', () => ({ useClerk: () => ({ signOut: vi.fn() }) }));

import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { AdminMoreList, type AdminMoreDetails } from './AdminMoreList';

const details = ADMIN_COPY.shell.more.details;

const BASE: AdminMoreDetails = {
  health: null,
  artistsToCheck: null,
  missingPrices: null,
  featureFlags: null,
  feedbackToRead: null,
  lastCrawl: null,
};

/** The Health row: one link, whose second line is the detail. */
const healthRow = (health: AdminMoreDetails['health']) => {
  render(<AdminMoreList data={{ ...BASE, health }} />);
  return screen.getByRole('link', { name: new RegExp(`^Health`) });
};

afterEach(cleanup);

describe('AdminMoreList Health row', () => {
  it('reads its description at zero and when a read failed', () => {
    expect(healthRow({ venues: 0, emailFailing: false })).toHaveTextContent(
      details.health,
    );
    cleanup();
    expect(healthRow(null)).toHaveTextContent(details.health);
  });

  it('says one venue in the singular', () => {
    expect(healthRow({ venues: 1, emailFailing: false })).toHaveTextContent(
      details.healthVenues(1),
    );
    expect(details.healthVenues(1)).toContain('1 venue ');
  });

  it('says a few venues in the plural, with no pill', () => {
    const row = healthRow({ venues: 3, emailFailing: false });
    expect(row).toHaveTextContent(details.healthVenues(3));
    expect(row).not.toHaveTextContent(details.health);
  });

  it('names Email failing alone when no venue is failing', () => {
    const row = healthRow({ venues: 0, emailFailing: true });
    expect(row).toHaveTextContent(details.healthEmail);
    expect(row).not.toHaveTextContent(details.health);
  });

  it('puts the venues first and Email failing beside them, never added', () => {
    const row = healthRow({ venues: 3, emailFailing: true });
    expect(row).toHaveTextContent(
      `${details.healthVenues(3)} · ${details.healthEmail}`,
    );
  });

  it('is one link to Health, so the whole row is one tap target', () => {
    const row = healthRow({ venues: 27, emailFailing: true });
    expect(row).toHaveAttribute('href', '/admin');
    expect(row.querySelectorAll('a,button')).toHaveLength(0);
  });
});
