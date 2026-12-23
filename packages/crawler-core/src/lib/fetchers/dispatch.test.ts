import { describe, it, expect, vi } from 'vitest';
import { dispatch } from './dispatch.js';
import type { Venue } from '@concert-crawl/db';

function makeVenue(overrides: Partial<Venue> = {}): Venue {
  return {
    id: crypto.randomUUID(),
    name: 'Test Venue',
    slug: 'test-venue',
    websiteUrl: 'https://example.com/',
    city: 'Denver',
    timezone: 'America/Denver',
    active: true,
    verified: true,
    verifiedBy: null,
    verifiedAt: null,
    lastCrawledAt: null,
    crawlNotes: null,
    crawlDelayMs: 3000,
    robotsTxtAllowed: null,
    robotsTxtCheckedAt: null,
    consecutiveFailures: 0,
    blockedAt: null,
    lastEventCountAlertAt: null,
    platform: null,
    platformVenueId: null,
    extractionStrategy: null,
    crawlWaitUntil: 'networkidle',
    crawlWaitForSelector: null,
    crawlMode: 'browser',
    address: null,
    capacity: null,
    venueType: null,
    about: null,
    neighborhood: null,
    featured: false,
    lat: null,
    lng: null,
    contactEmail: null,
    priceUrl: null,
    ticketVendor: null,
    apiProvider: null,
    apiAccountId: null,
    debugCaptureHtml: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } satisfies Venue;
}

describe('dispatch', () => {
  it('returns null when venue.platform is null', () => {
    expect(dispatch(makeVenue())).toBeNull();
  });

  it('returns the AEG fetcher for an AEG-configured venue', () => {
    const fetcher = dispatch(
      makeVenue({ platform: 'aeg', platformVenueId: '2' }),
    );
    expect(fetcher).not.toBeNull();
    expect(fetcher?.source).toBe('aeg');
  });

  it('returns null when AEG fetcher rejects via canHandle (missing platformVenueId)', () => {
    expect(
      dispatch(makeVenue({ platform: 'aeg', platformVenueId: null })),
    ).toBeNull();
  });

  it('returns null when platform value has no registered fetcher (defensive)', () => {
    expect(
      dispatch(
        makeVenue({
          platform: 'not-a-real-platform' as unknown as 'aeg',
          platformVenueId: '1',
        }),
      ),
    ).toBeNull();
  });

  it('routes a venuepilot venue to the VenuePilot fetcher', () => {
    const fetcher = dispatch(
      makeVenue({ apiProvider: 'venuepilot', apiAccountId: '1105' }),
    );
    expect(fetcher).not.toBeNull();
    expect(fetcher?.source).toBe('venuepilot');
  });

  it('returns null for a venuepilot venue with no apiAccountId', () => {
    expect(
      dispatch(makeVenue({ apiProvider: 'venuepilot', apiAccountId: null })),
    ).toBeNull();
  });

  it('still routes an AEG venue to the AEG fetcher (regression)', () => {
    const fetcher = dispatch(
      makeVenue({ platform: 'aeg', platformVenueId: '2' }),
    );
    expect(fetcher?.source).toBe('aeg');
  });

  it('returns null for a venue with neither platform nor apiProvider', () => {
    expect(dispatch(makeVenue())).toBeNull();
  });

  it('routes a Plot site by its host, unless an admin set a feed or a reader', () => {
    const websiteUrl = 'https://hi-dive.com/events/';
    expect(dispatch(makeVenue({ websiteUrl }))?.source).toBe('plot');
    expect(
      dispatch(makeVenue({ websiteUrl, extractionStrategy: 'llm' })),
    ).toBeNull();
    expect(
      dispatch(makeVenue({ websiteUrl, platform: 'detail-page' }))?.source,
    ).toBe('detail-page');
    // Configured for a feed but missing its id: broken, not Plot's to take.
    expect(dispatch(makeVenue({ websiteUrl, platform: 'aeg' }))).toBeNull();
    expect(
      dispatch(makeVenue({ websiteUrl, apiProvider: 'venuepilot' })),
    ).toBeNull();
    expect(
      dispatch(makeVenue({ websiteUrl: 'https://not-hi-dive.com/events/' })),
    ).toBeNull();
  });

  it('moves a Ticketmaster venue off its Live Nation reader once a key is set', () => {
    const venue = makeVenue({
      platform: 'livenation',
      platformVenueId: 'KovZpZAE6eJA',
      websiteUrl: 'https://www.fillmoredenver.com/shows',
    });
    vi.stubEnv('TICKETMASTER_API_KEY', '');
    expect(dispatch(venue)?.source).toBe('livenation');
    vi.stubEnv('TICKETMASTER_API_KEY', 'test-key');
    expect(dispatch(venue)?.source).toBe('ticketmaster');
    vi.unstubAllEnvs();
  });

  it('routes a livenation venue to the Live Nation fetcher', () => {
    const fetcher = dispatch(
      makeVenue({ platform: 'livenation', platformVenueId: 'KovZpZAE6eJA' }),
    );
    expect(fetcher).not.toBeNull();
    expect(fetcher?.source).toBe('livenation');
  });

  it('falls back to the cascade for a livenation venue with no platformVenueId', () => {
    expect(
      dispatch(makeVenue({ platform: 'livenation', platformVenueId: null })),
    ).toBeNull();
  });

  it('prefers VenuePilot over Live Nation when both columns are set (misconfig)', () => {
    const fetcher = dispatch(
      makeVenue({
        platform: 'livenation',
        platformVenueId: 'KovZpZAE6eJA',
        apiProvider: 'venuepilot',
        apiAccountId: '1105',
      }),
    );
    expect(fetcher?.source).toBe('venuepilot');
  });

  it('prefers VenuePilot when both platform and apiProvider are set (misconfig)', () => {
    const fetcher = dispatch(
      makeVenue({
        platform: 'aeg',
        platformVenueId: '2',
        apiProvider: 'venuepilot',
        apiAccountId: '1105',
      }),
    );
    expect(fetcher?.source).toBe('venuepilot');
  });
});
