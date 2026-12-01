import { describe, expect, it } from 'vitest';
import { linkHost, resolveEventLinks } from './event-link';

const base = { ticketUrl: null, eventUrl: null, venueWebsiteUrl: null };

describe('resolveEventLinks', () => {
  it('prefers the ticket link, then the show page, then the venue site', () => {
    const all = {
      ticketUrl: 'https://tix.example/1',
      eventUrl: 'https://venue.example/shows/1',
      venueWebsiteUrl: 'https://venue.example',
    };
    expect(resolveEventLinks(all).ctaHref).toBe('https://tix.example/1');
    expect(resolveEventLinks({ ...all, ticketUrl: null }).ctaHref).toBe(
      'https://venue.example/shows/1',
    );
    expect(
      resolveEventLinks({ ...all, ticketUrl: null, eventUrl: null }).ctaHref,
    ).toBe('https://venue.example');
    expect(resolveEventLinks(base).ctaHref).toBeNull();
  });

  it('drops unsafe links at every step', () => {
    expect(
      resolveEventLinks({
        ticketUrl: 'javascript:alert(1)',
        eventUrl: 'data:text/html,x',
        venueWebsiteUrl: 'https://venue.example',
      }),
    ).toEqual({
      ticketHref: null,
      eventHref: null,
      ctaHref: 'https://venue.example',
      hasDirectLink: false,
    });
  });

  it('counts a ticket or show page as a direct link, not the homepage', () => {
    expect(
      resolveEventLinks({ ...base, eventUrl: 'https://v.example/s' })
        .hasDirectLink,
    ).toBe(true);
    expect(
      resolveEventLinks({ ...base, venueWebsiteUrl: 'https://v.example' })
        .hasDirectLink,
    ).toBe(false);
  });
});

describe('linkHost', () => {
  it('returns the host only', () => {
    expect(linkHost('https://www.axs.com/events/1?x=y')).toBe('www.axs.com');
  });
});
