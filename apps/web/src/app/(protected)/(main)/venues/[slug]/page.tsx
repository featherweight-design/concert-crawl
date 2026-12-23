import { notFound } from 'next/navigation';
import { auth } from '@clerk/nextjs/server';
import type { VenueWithEvents, EventWithVenue } from '@concert-crawl/types';
import { resolveGuideViewerMode } from '@concert-crawl/types';
import { publicApiClient, apiClient } from '@/lib/api';
import { fetchWatching } from '@/lib/watching';
import { SectionHeader } from '@/components/consumer/section-header';
import {
  FirstTimerCallout,
  GuideSection,
} from '@/components/consumer/venue-guide';
import { MissingShowLink } from '@/components/consumer/missing-show/MissingShowLink';
import { EmptyState } from '@/components/consumer/empty-state';
import { googleMapsUrl } from '@/components/consumer/definitions/lib';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { VenueTile } from '@/components/consumer/venue-glyph';
import { VenueName } from '@/components/consumer/venue-name/VenueName';
import { VenueHero } from '@/components/consumer/venue-profile/VenueHero';
import { VenueEventList } from '@/components/consumer/venue-event-list/VenueEventList';
import { StatPill } from '@/components/consumer/venue-profile/StatPill';

const copy = CONSUMER_COPY;

interface VenueProfilePageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ highlight?: string }>;
}

async function fetchVenueWithEvents(
  slug: string,
  token: string | null,
): Promise<VenueWithEvents | null> {
  try {
    if (token) {
      return await apiClient.get<VenueWithEvents>(`/v1/venues/${slug}`, token);
    }
    return await publicApiClient.get<VenueWithEvents>(`/v1/venues/${slug}`);
  } catch {
    return null;
  }
}

export default async function VenueProfilePage({
  params,
  searchParams,
}: VenueProfilePageProps) {
  const { slug } = await params;
  const { highlight } = await searchParams;
  const { getToken } = await auth();
  const token = await getToken();

  const [result, watchedShows] = await Promise.all([
    fetchVenueWithEvents(slug, token),
    token ? fetchWatching(token).catch(() => []) : Promise.resolve([]),
  ]);
  if (!result) notFound();

  const { venue, upcomingEvents } = result;
  const watchedIds = watchedShows.map((show) => show.eventId);

  // Enrich events with venue data so EventCard can render venue links
  const enrichedEvents: EventWithVenue[] = upcomingEvents.map((ev) => ({
    ...ev,
    venue: {
      id: venue.id,
      name: venue.name,
      slug: venue.slug,
      city: venue.city,
      websiteUrl: venue.websiteUrl,
      timezone: venue.timezone,
    },
  }));

  const guideViewerMode = resolveGuideViewerMode({
    isSignedIn: token !== null,
    hasAttendedVenue: result.viewerHasAttended,
  });

  const mapSearchQuery = `${venue.name}, ${venue.city}`;
  const hasStats = venue.capacity != null || venue.venueType != null;
  const capacityFormatted =
    venue.capacity != null ? venue.capacity.toLocaleString('en-US') : '—';

  return (
    <>
      <VenueHero
        slug={venue.slug}
        name={venue.name}
        glyphSvg={venue.glyphSvg}
        heroSetting={venue.heroSetting}
      />

      {/* Content */}
      <div className="relative -mt-10 flex-1 lg:-mt-[116px] pb-24 lg:pb-10">
        <div className="mx-auto w-full max-w-[880px] px-[18px] lg:px-8">
          {/* Phone (bp-m-venue_m.jpg): the type chip on its own line, then the
              tile with the two-line title beside it. Desktop
              (bp-venue.jpg): the type chip above, then the 72px tile and the
              title on one row. One grid places the same three children both
              ways. */}
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-3.5 lg:gap-x-4">
            <span className="col-start-1 row-start-2 shrink-0">
              <span className="inline-flex lg:hidden">
                <VenueTile
                  slug={venue.slug}
                  name={venue.name}
                  glyphSvg={venue.glyphSvg}
                  size={64}
                />
              </span>
              <span className="hidden lg:inline-flex">
                <VenueTile
                  slug={venue.slug}
                  name={venue.name}
                  glyphSvg={venue.glyphSvg}
                  size={72}
                />
              </span>
            </span>
            {venue.venueType && (
              <span
                data-testid="venue-type-chip"
                className="col-span-2 col-start-1 row-start-1 mb-3 inline-block justify-self-start rounded-[6px] border border-border-strong bg-surface-2 px-2.5 py-1 uppercase text-fg"
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 11,
                  lineHeight: 1,
                  letterSpacing: '0.12em',
                }}
              >
                {venue.venueType}
              </span>
            )}
            <h1
              data-testid="venue-name"
              className="col-start-2 row-start-2 min-w-0 break-words text-[30px] text-fg lg:text-[44px]"
              style={{
                fontFamily: 'var(--font-ui)',
                fontWeight: 900,
                letterSpacing: '-0.035em',
                lineHeight: 1.05,
              }}
            >
              <VenueName name={venue.name} />
            </h1>
          </div>

          {/* City + Directions */}
          <div className="mt-2.5 flex items-center gap-2">
            <span
              className="text-fg-muted"
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '11px',
                letterSpacing: '0.04em',
              }}
            >
              {venue.city}
            </span>
            <span className="opacity-40 text-fg-subtle">·</span>
            <a
              href={googleMapsUrl(venue.address ?? mapSearchQuery)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-signal"
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '11px',
                letterSpacing: '0.03em',
              }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                fill="none"
                aria-hidden
              >
                <path
                  d="M7 1l5.5 5.5L7 12"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12.5 6.5H5a3.5 3.5 0 00-3.5 3.5v1"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              {copy.venueProfile.directionsLink}
            </a>
          </div>

          {/* Stats row */}
          {hasStats && (
            <div className="mt-5">
              <div className="h-px bg-border" />
              {/* Three equal columns (addendum 2 item 17). */}
              <div
                data-testid="venue-stats"
                className="grid grid-cols-3 gap-4 py-4"
              >
                <StatPill
                  label={copy.venueProfile.statCapacity}
                  value={capacityFormatted}
                />
                <StatPill
                  label={copy.venueProfile.statUpcoming}
                  value={String(venue.upcomingCount)}
                  signal
                />
                <StatPill
                  label={copy.venueProfile.statType}
                  value={venue.venueType ?? '—'}
                />
              </div>
              <div className="h-px bg-border" />
            </div>
          )}

          {/* About */}
          {venue.about && (
            <div className="mt-5">
              <p
                className="mb-1.5 text-fg-subtle"
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '10px',
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                }}
              >
                {copy.venueProfile.aboutEyebrow}
              </p>
              <p
                className="text-fg-muted"
                style={{ fontSize: '15px', lineHeight: 1.6 }}
              >
                {venue.about}
              </p>
            </div>
          )}

          {/* First-timer guide (#764) — callout leads, guide follows. Both are
              suppressed entirely when the venue has not published a guide. */}
          {venue.guide !== null && guideViewerMode === 'first_timer' && (
            <div style={{ marginTop: 22 }}>
              <FirstTimerCallout
                venueName={venue.name}
                storedShortName={venue.shortName}
                guide={venue.guide}
              />
            </div>
          )}
          <GuideSection
            venueName={venue.name}
            storedShortName={venue.shortName}
            guide={venue.guide}
            followsCallout={guideViewerMode === 'first_timer'}
            mode={guideViewerMode}
          />

          {/* Upcoming shows */}
          <div className="mt-8">
            <SectionHeader
              title={copy.venueProfile.upcomingHeading}
              count={copy.venueProfile.showCount(venue.upcomingCount)}
            />

            {upcomingEvents.length === 0 ? (
              <EmptyState
                state="no-data"
                density="dense"
                eyebrow={copy.venueEmptyEyebrow}
                title={copy.venueEmptyTitle}
                body={copy.venueNoShows}
                secondarySlot={
                  <MissingShowLink prefill={{ venueId: venue.id }} />
                }
              />
            ) : (
              <>
                <VenueEventList
                  events={enrichedEvents}
                  watchedIds={watchedIds}
                  {...(highlight ? { highlightId: highlight } : {})}
                />
                <div className="mt-6">
                  <MissingShowLink centered prefill={{ venueId: venue.id }} />
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
