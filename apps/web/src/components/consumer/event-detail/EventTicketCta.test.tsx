// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { EventTicketCta, showsPrimaryCta } from './EventTicketCta';

const copy = CONSUMER_COPY.eventDetail;
const ticket = 'https://tickets.example.com/show';
const venuePage = 'https://venue.example.com/events/show';

afterEach(cleanup);

describe('EventTicketCta', () => {
  it('sends a cancelled show to the vendor, same link', () => {
    render(
      <EventTicketCta
        status="cancelled"
        ticketHref={ticket}
        soldOut={false}
        href={ticket}
        hasDirectLink
      />,
    );
    const link = screen.getByRole('link', { name: copy.visitTicketVendor });
    expect(link.getAttribute('href')).toBe(ticket);
    expect(screen.queryByText(copy.getTickets)).toBeNull();
  });

  it('prefers the vendor link over sold out once the show is cancelled', () => {
    render(
      <EventTicketCta
        status="cancelled"
        ticketHref={ticket}
        soldOut
        href={ticket}
        hasDirectLink
      />,
    );
    expect(
      screen.getByRole('link', { name: copy.visitTicketVendor }),
    ).toBeTruthy();
  });

  it("never offers tickets on a cancelled show with only the venue's event page", () => {
    render(
      <EventTicketCta
        status="cancelled"
        ticketHref={null}
        soldOut={false}
        href={venuePage}
        hasDirectLink
      />,
    );
    expect(screen.queryByText(copy.visitTicketVendor)).toBeNull();
    expect(screen.queryByText(copy.getTickets)).toBeNull();
    const link = screen.getByRole('link', { name: copy.visitVenueWebsite });
    // Outlined in the neutral border, never the filled primary: nothing to buy.
    expect(link.style.background).toBe('');
    // jsdom's cssstyle can drop a shorthand holding var(), so read the attribute.
    expect(link.getAttribute('style')).toContain('var(--border-strong)');
  });

  it('falls back to no tickets when a cancelled show has no link', () => {
    render(
      <EventTicketCta
        status="cancelled"
        soldOut={false}
        href={null}
        hasDirectLink={false}
      />,
    );
    expect(screen.getByText(copy.noTicketsAvailable)).toBeTruthy();
  });

  it('keeps the ordinary label on a live show', () => {
    render(
      <EventTicketCta
        status="upcoming"
        ticketHref={ticket}
        soldOut={false}
        href={ticket}
        hasDirectLink
      />,
    );
    expect(screen.getByRole('link', { name: copy.getTickets })).toBeTruthy();
    expect(screen.queryByText(copy.visitTicketVendor)).toBeNull();
  });

  // B+ A5: the stale sweep's cancellation is not a confirmed one, so the
  // ticket link keeps its ordinary label rather than turning into the vendor link.
  it('keeps the ordinary ticket label on a No longer listed show', () => {
    render(
      <EventTicketCta
        status="cancelled"
        delistedAt="2026-11-01T00:00:00.000Z"
        ticketHref={ticket}
        soldOut={false}
        href={ticket}
        hasDirectLink
      />,
    );
    expect(screen.getByRole('link', { name: copy.getTickets })).toBeTruthy();
    expect(screen.queryByText(copy.visitTicketVendor)).toBeNull();
  });
});

// Hugh, 2026-11-22: no purchase link on a past show. A refund link and the
// Watch toggle are not purchase links (orchestrator, 2026-11-22).
describe('showsPrimaryCta', () => {
  it('shows the CTA on every show still to come', () => {
    expect(
      showsPrimaryCta({ past: false, status: 'upcoming', delistedAt: null }),
    ).toBe(true);
  });

  it('drops it on an ordinary past show', () => {
    expect(
      showsPrimaryCta({ past: true, status: 'upcoming', delistedAt: null }),
    ).toBe(false);
  });

  it('keeps the vendor link on a past cancelled show', () => {
    expect(
      showsPrimaryCta({ past: true, status: 'cancelled', delistedAt: null }),
    ).toBe(true);
  });

  it('keeps the Watch toggle on a past postponed show', () => {
    expect(
      showsPrimaryCta({ past: true, status: 'postponed', delistedAt: null }),
    ).toBe(true);
  });

  it('drops it on a past No longer listed show, which would offer tickets', () => {
    expect(
      showsPrimaryCta({
        past: true,
        status: 'cancelled',
        delistedAt: '2026-10-01T00:00:00Z',
      }),
    ).toBe(false);
  });
});
