// Where a show's button sends a fan: the ONE chain the fan event page (signed
// in and the public mirror) and the admin Mark cancelled box both read, so
// the box can never show a link the fan page would not (admin addendum 9).
//
// ticketUrl (the vendor) → eventUrl (the venue's page for this show) → the
// venue's homepage. Every link is crawler-derived and untrusted, so each goes
// through isSafeHttpUrl: a javascript:/data: target never reaches a href
// (#1152).
import { isSafeHttpUrl } from '@/lib/is-safe-http-url';

export interface EventLinkInput {
  ticketUrl: string | null | undefined;
  eventUrl: string | null | undefined;
  venueWebsiteUrl: string | null | undefined;
}

export interface EventLinks {
  /** The vendor's page, or null. */
  ticketHref: string | null;
  /** The show's own page on the venue's site, or null. */
  eventHref: string | null;
  /** What the primary button opens: first safe link in the chain, or null. */
  ctaHref: string | null;
  /** The button opens a ticket or show page, not just the venue's homepage. */
  hasDirectLink: boolean;
}

export const resolveEventLinks = ({
  ticketUrl,
  eventUrl,
  venueWebsiteUrl,
}: EventLinkInput): EventLinks => {
  const ticketHref = isSafeHttpUrl(ticketUrl) ? ticketUrl : null;
  const eventHref = isSafeHttpUrl(eventUrl) ? eventUrl : null;
  const venueHref = isSafeHttpUrl(venueWebsiteUrl) ? venueWebsiteUrl : null;
  return {
    ticketHref,
    eventHref,
    ctaHref: ticketHref ?? eventHref ?? venueHref,
    hasDirectLink: ticketHref !== null || eventHref !== null,
  };
};

/** "tickets.example.com" from a safe link; the box shows the host only. */
export const linkHost = (href: string): string => new URL(href).host;
