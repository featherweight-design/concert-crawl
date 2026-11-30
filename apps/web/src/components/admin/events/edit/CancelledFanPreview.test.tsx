// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { resolveEventLinks } from '@/lib/event-link';
import { CancelledFanPreview } from './CancelledFanPreview';

const FAN = CONSUMER_COPY.eventDetail;
const BOX = ADMIN_COPY.eventEdit.cancelled.fanBox;
const links = (over: Partial<Parameters<typeof resolveEventLinks>[0]>) =>
  resolveEventLinks({
    ticketUrl: null,
    eventUrl: null,
    venueWebsiteUrl: null,
    ...over,
  });

describe('CancelledFanPreview', () => {
  it('shows the vendor button and its host for a ticket link', () => {
    render(
      <CancelledFanPreview
        links={links({ ticketUrl: 'https://www.axs.com/e/1' })}
        soldOut={false}
      />,
    );
    expect(screen.getByText(FAN.visitTicketVendor)).toBeTruthy();
    expect(screen.getByText('www.axs.com')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('falls back to the venue site when there is no ticket link', () => {
    render(
      <CancelledFanPreview
        links={links({ venueWebsiteUrl: 'https://ninthkey.band/x' })}
        soldOut={false}
      />,
    );
    expect(screen.getByText(FAN.visitVenueWebsite)).toBeTruthy();
    expect(screen.getByText('ninthkey.band')).toBeTruthy();
  });

  it('draws the disabled button with no link at all', () => {
    render(<CancelledFanPreview links={links({})} soldOut={false} />);
    expect(screen.getByText(FAN.noTicketsAvailable)).toBeTruthy();
    expect(screen.getByText(BOX.none)).toBeTruthy();
  });

  it('puts sold out ahead of the venue link, behind a ticket link', () => {
    const venueOnly = links({ venueWebsiteUrl: 'https://v.example' });
    const { unmount } = render(
      <CancelledFanPreview links={venueOnly} soldOut />,
    );
    expect(screen.getByText(FAN.soldOut)).toBeTruthy();
    unmount();
    render(
      <CancelledFanPreview
        links={links({ ticketUrl: 'https://tix.example/1' })}
        soldOut
      />,
    );
    expect(screen.getByText(FAN.visitTicketVendor)).toBeTruthy();
  });
});
