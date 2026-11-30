// Admin addendum 9, "ON THE FAN PAGE": what a Cancelled show's button will
// be, drawn small and read-only in the Mark cancelled dialog. Not a link and
// not focusable here. Its labels come from the fan page's own copy and its
// link from the fan page's own resolver (`resolveEventLinks`), so the box
// cannot promise a button the fan page would not draw. Self-contained: if
// Hugh picks the body-sentence-only alternative, delete this file and its one
// use in StatusCard.
import { ChevronRight } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { linkHost, type EventLinks } from '@/lib/event-link';

const BOX = ADMIN_COPY.eventEdit.cancelled.fanBox;
const FAN = CONSUMER_COPY.eventDetail;

const BUTTON = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  height: 36,
  borderRadius: 10,
  fontSize: 13,
  fontWeight: 700,
  letterSpacing: '-0.005em',
  whiteSpace: 'nowrap',
} satisfies React.CSSProperties;

type Case = {
  label: string;
  line: React.ReactNode;
  /** The disabled button has no chevron and the muted stroke. */
  disabled: boolean;
  danger: boolean;
};

const caseOf = (links: EventLinks, soldOut: boolean): Case => {
  const host = (href: string) => (
    <b style={{ color: 'var(--fg)', fontWeight: 600 }}>{linkHost(href)}</b>
  );
  if (links.ticketHref) {
    return {
      label: FAN.visitTicketVendor,
      line: (
        <>
          {BOX.ticket.lead}
          {host(links.ticketHref)}
          {BOX.ticket.tail}
        </>
      ),
      disabled: false,
      danger: true,
    };
  }
  if (soldOut) {
    return {
      label: FAN.soldOut,
      line: BOX.soldOut,
      disabled: true,
      danger: false,
    };
  }
  if (links.ctaHref) {
    return {
      label: FAN.visitVenueWebsite,
      line: (
        <>
          {BOX.venue.lead}
          {host(links.ctaHref)}
          {BOX.venue.tail}
        </>
      ),
      disabled: false,
      danger: false,
    };
  }
  return {
    label: FAN.noTicketsAvailable,
    line: BOX.none,
    disabled: true,
    danger: false,
  };
};

export const CancelledFanPreview = ({
  links,
  soldOut,
}: {
  links: EventLinks;
  soldOut: boolean;
}) => {
  const view = caseOf(links, soldOut);
  return (
    <div
      data-testid="cancelled-fan-preview"
      style={{
        border: '1px solid var(--border)',
        borderRadius: 12,
        background: 'color-mix(in srgb, var(--bg-elevated) 60%, transparent)',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 9,
      }}
    >
      <div
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: 10,
          fontWeight: 600,
          letterSpacing: '0.14em',
          color: 'var(--fg-subtle)',
        }}
      >
        {BOX.label}
      </div>
      <div
        data-testid="cancelled-fan-preview-button"
        data-disabled={view.disabled}
        style={{
          ...BUTTON,
          color: view.disabled ? 'var(--fg-subtle)' : 'var(--fg)',
          border: view.danger
            ? '1px solid color-mix(in oklab, var(--danger) 45%, transparent)'
            : '1px solid var(--border-strong)',
        }}
      >
        {view.label}
        {!view.disabled && <ChevronRight size={13} aria-hidden />}
      </div>
      <div
        style={{ fontSize: 12.5, color: 'var(--fg-muted)', lineHeight: 1.45 }}
      >
        {view.line}
      </div>
    </div>
  );
};
