import { perfRoute } from '@/lib/perf/timing';
import { Fragment } from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { auth } from '@clerk/nextjs/server';
import type {
  EventDetailResponse,
  EventReport,
  EventsRelatedResponse,
  RelatedEvent,
} from '@concert-crawl/types';
import { resolveGuideViewerMode } from '@concert-crawl/types';
import { EventFirstTimerChip } from '@/components/consumer/venue-guide';
import { apiClient } from '@/lib/api';
import { publicCatalogGet } from '@/lib/catalog-cache';
import { seedFollowedArtists } from '@/lib/following';
import { resolveEventLinks } from '@/lib/event-link';
import { statedAges } from '@/lib/stated-ages';
import {
  eventCanonicalPath,
  eventShareMetadata,
} from '@/lib/share/event-metadata';
import { fetchEventReports } from '@/lib/events';
import {
  EventStage,
  EventStageMeta,
  eventCountdown,
} from '@/components/consumer/event-stage';
import { BackChip } from '@/components/consumer/back-chip/BackChip';
import { ShareButton } from '@/components/consumer/event-detail/ShareButton';
import { EventAbout } from '@/components/consumer/event-detail/EventAbout';
import { EventRow, fromEventWithVenue } from '@/components/consumer/event-row';
import { SectionHeader } from '@/components/consumer/section-header';
import { WatchZone } from '@/components/consumer/watchers';
import { WatchShowButton } from '@/components/consumer/watch-show-button';
import { EventDetailCtaBlock } from '@/components/consumer/going';
import { CrewGoingZone } from '@/components/consumer/crews';
import { MoreNightsBlock } from '@/components/consumer/event-detail/MoreNightsBlock';
import { GenreChips } from '@/components/consumer/GenreChips';
import {
  WhereItsSoldAnchors,
  WhereItsSoldCard,
} from '@/components/consumer/where-its-sold/WhereItsSoldCard';
import { buildWhereItsSoldRows } from '@/components/consumer/where-its-sold/rows';
import {
  EventDetailBanners,
  EventDetailPriceBlock,
  EventDetailFooter,
} from '@/components/consumer/EventDetailClient';
import {
  formatEventDate,
  formatShowTime,
  isEventPast,
} from '@/components/consumer/definitions/lib';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { EventTitleBlock } from '@/components/consumer/event-title-block';
import { FollowedLine } from '@/components/consumer/followed-mark/FollowedLine';
import { followedOnBill } from '@/lib/followed-on-bill';
import { isDelisted } from '@/components/consumer/event-row/lib/row-status';
import { localDateString } from '@/lib/time';
import {
  BillFollowBlock,
  billArtists,
  followedSlugSet,
} from '@/components/consumer/following/bill';
import {
  InfoRow,
  IconPin,
  IconCalendar,
  IconClock,
  IconUsers,
  EventTicketCta,
  showsPrimaryCta,
} from '@/components/consumer/event-detail';
import { SpotifyPageCredit } from '@/components/consumer/spotify-credit';

const copy = CONSUMER_COPY.eventDetail;

interface EventDetailPageProps {
  params: Promise<{ id: string }>;
}

async function fetchEvent(
  id: string,
  token: string | null,
): Promise<EventDetailResponse | null> {
  try {
    if (token) {
      return await apiClient.get<EventDetailResponse>(
        `/v1/events/${id}`,
        token,
      );
    }
    return await publicCatalogGet<EventDetailResponse>(`/v1/events/${id}`);
  } catch (err) {
    console.error('[event detail] event fetch failed', { id, err });
    return null;
  }
}

/**
 * What this page unfurls into, and the URL it declares as canonical.
 *
 * Reachable without a session once launched (`/events(.*)` is in
 * `isPublicOnceLaunched`), so an unfurl crawler lands here as readily as it
 * lands on the `/e/:id` mirror — and this is the page that should win, because
 * every internal link points at it and the mirror redirects a signed-in
 * visitor back to it. Fetched through `publicCatalogGet` with no token for the
 * same reason: whoever is asking for the card has no cookies.
 */
export const generateMetadata = async ({
  params,
}: EventDetailPageProps): Promise<Metadata> => {
  const { id } = await params;
  const event = await fetchEvent(id, null);
  if (event === null) return {};

  return eventShareMetadata(event, eventCanonicalPath(event.id));
};

async function fetchReports(
  eventId: string,
  token: string | null,
): Promise<EventReport[]> {
  try {
    return await fetchEventReports(eventId, token ?? undefined);
  } catch (err) {
    console.error('[event detail] reports fetch failed', { eventId, err });
    return [];
  }
}

// fetchRelatedById hits the id-keyed related endpoint so the call can run in
// parallel with fetchEvent / fetchReports — it no longer has to wait for
// fetchEvent to return event.venue.slug first. Closes #833 (event detail >30s
// loads on Red Rocks). The API endpoint resolves event id → venue id and
// returns a slim payload (no priceByTier aggregation) so it stays fast even
// on Red Rocks-sized venues.
async function fetchRelatedById(
  eventId: string,
  token: string | null,
): Promise<RelatedEvent[]> {
  try {
    const result = token
      ? await apiClient.get<EventsRelatedResponse>(
          `/v1/events/${eventId}/related`,
          token,
        )
      : await publicCatalogGet<EventsRelatedResponse>(
          `/v1/events/${eventId}/related`,
        );
    return result.data;
  } catch (err) {
    console.error('[event detail] related fetch failed', { eventId, err });
    return [];
  }
}

// The other nights of this show's series. Empty when it is not a series night
// (the endpoint answers an empty list) and on any failure: the block just hides.
async function fetchRelatedNights(
  eventId: string,
  token: string | null,
): Promise<RelatedEvent[]> {
  try {
    const result = token
      ? await apiClient.get<EventsRelatedResponse>(
          `/v1/events/${eventId}/related-nights`,
          token,
        )
      : await publicCatalogGet<EventsRelatedResponse>(
          `/v1/events/${eventId}/related-nights`,
        );
    return result.data;
  } catch (err) {
    console.error('[event detail] related-nights fetch failed', {
      eventId,
      err,
    });
    return [];
  }
}

async function EventDetailPageInner({ params }: EventDetailPageProps) {
  const { id } = await params;
  const { getToken, userId, sessionClaims } = await auth();
  const token = await getToken();

  // The `@handle` signed onto a shared poster. Clerk's username is the only
  // public-facing name this product has — there is no handle column of our own
  // — and it is optional, so most posters go out unsigned, which the card
  // handles by drawing no signature line at all.
  const claimUsername = sessionClaims?.['username'];
  const shareHandle =
    typeof claimUsername === 'string' && claimUsername !== ''
      ? claimUsername
      : null;

  // Parallel fetch — closes #833. Previously fetchRelated ran serially after
  // fetchEvent because it needed event.venue.slug to query the list endpoint.
  // The new id-keyed /v1/events/:id/related resolves the venue server-side, so
  // all three round-trips run concurrently and the page load drops by one
  // full Vercel→Render hop (~400-700ms warm, much more on cold start).
  const [event, reports, related, nights, follows] = await Promise.all([
    fetchEvent(id, token),
    fetchReports(id, token),
    fetchRelatedById(id, token),
    fetchRelatedNights(id, token),
    // Resolves `undefined` on failure, which `followedSlugSet` reads as an
    // empty set — so a failed seed draws every act as not-yet-followed.
    // Deliberate rather than ideal: the optimistic write takes the SERVER's
    // answer, so tapping Follow on an act already followed settles as
    // Following and duplicates nothing. Withholding the whole block over a
    // transient prefetch failure would cost more than the wrong glyph does.
    seedFollowedArtists(token),
  ]);
  if (!event) notFound();
  // A show merged into another answers at its old id with the survivor's data
  // (the API follows the redirect), so a shared link, a share card or an old
  // notification lands on the one page that exists.
  if (event.id !== id) permanentRedirect(eventCanonicalPath(event.id));

  const showTime = formatShowTime(event.showTime);
  const doorsTime = formatShowTime(event.doorsTime);
  const dateLabel = formatEventDate(event.date, event.venue.timezone);
  const ages = statedAges(event.title, event.description);
  const doorsShow =
    doorsTime && showTime
      ? `${doorsTime} / ${showTime}`
      : (showTime ?? doorsTime ?? '—');
  // ticketUrl/eventUrl are crawler-derived and untrusted — filter the CTA
  // target to http(s) so a compromised venue page can't inject a
  // javascript:/data: href into the rendered link (#1152).
  // #764 — wired now even though `hasAttendedVenue` is always null until PR-4
  // reads it from user_events, so the returner state becomes a data change.
  const guideViewerMode = resolveGuideViewerMode({
    isSignedIn: token !== null,
    hasAttendedVenue: null,
  });

  // Headliner plus billed support, minus any name the artists projection has
  // no row for. Empty for a legacy row with no slugs, which renders no block.
  const bill = billArtists(event, followedSlugSet(follows));

  const { ticketHref, ctaHref, hasDirectLink } = resolveEventLinks({
    ticketUrl: event.ticketUrl,
    eventUrl: event.eventUrl,
    venueWebsiteUrl: event.venue.websiteUrl,
  });

  // A cancelled or postponed show leads with its status card, straight under
  // the hero, and drops what only a live show needs: the commit block (Going,
  // and the watch strip with "Watch to track the price") and the price card.
  // Their boards (more-st-ev_canc, more-st-ev_post) draw neither: the card,
  // then one CTA (the vendor link, or Watching for the new date).
  // A past show keeps its price but links nowhere to buy (Hugh, 2026-11-22);
  // which past shows keep the CTA slot is showsPrimaryCta's call.
  const past = isEventPast(event.date, event.venue.timezone);
  const leadsWithStatus =
    event.status === 'cancelled' || event.status === 'postponed';
  // Where it's sold (B+ TS3): empty, so no card, below two sellers.
  const sellerRows = buildWhereItsSoldRows(event);
  const statusBanners = (
    <EventDetailBanners
      event={event}
      reports={reports}
      currentUserId={userId ?? null}
    />
  );

  // The one CTA. A status-led page puts it right under the status card.
  const primaryCta = !showsPrimaryCta({
    past,
    status: event.status,
    delistedAt: event.delistedAt,
  }) ? null : (
    <>
      {/* Primary CTA. Postponed swaps it for the Watch toggle (no date to
        buy for yet); cancelled keeps the ticket link as the neutral vendor link. Sold out → disabled button. ticketUrl or eventUrl → "Get Tickets ↗"
        (eventUrl deep-links the venue's specific event page when there's
        no direct ticket link, #1152). Fallback → venue website. No URL →
        disabled "No tickets available". */}
      <div className="mt-5">
        {event.status === 'postponed' ? (
          <WatchShowButton
            eventId={event.id}
            initialWatching={event.isWatching}
            artist={event.artist}
            variant="cta"
          />
        ) : (
          <EventTicketCta
            status={event.status}
            delistedAt={event.delistedAt}
            ticketHref={ticketHref}
            soldOut={event.priceStatus === 'soldout'}
            href={ctaHref}
            hasDirectLink={hasDirectLink}
          />
        )}
      </div>
    </>
  );

  // event-nll-m: a No longer listed phone hero ends under the title; the genre
  // chips and the date line sit below it, above the dashed card.
  const delistedStage = isDelisted(event.status, event.delistedAt);
  const stageMetaEl = (
    <EventStageMeta
      date={event.date}
      timezone={event.venue.timezone}
      venueName={event.venue.name}
      status={event.status}
    />
  );
  // The viewer's own follows against every act on the bill; signed out (no
  // token) the seed is undefined and nothing is marked.
  const followedNames = followedOnBill(
    new Set((follows ?? []).map((follow) => follow.canonicalName)),
    event.artist,
    event.supportingArtists ?? [],
  );
  // A series is not an artist, so its name in the title carries no link; a
  // guest billed beside it keeps theirs.
  const seriesTitle = event.series?.name.trim().toLowerCase() ?? null;
  const titleHeadliners =
    seriesTitle === null || event.headliners === null
      ? event.headliners
      : event.headliners.map((act) =>
          act.name.trim().toLowerCase() === seriesTitle
            ? { ...act, slug: null }
            : act,
        );
  const stageChips = (
    <GenreChips
      genres={event.genre}
      series={event.series ?? null}
      className={`mt-3 justify-center lg:justify-start ${delistedStage ? 'max-lg:hidden' : ''}`}
    />
  );

  return (
    // overflow-x-clip guarantees the 320px mobile baseline never scrolls
    // horizontally: the full-bleed hero plus data-dependent status/price cards
    // can otherwise push a few px past the viewport. Prefer `clip` over
    // `hidden` here to avoid turning the wrapper into a vertical scroll
    // container. #973
    <div className="flex flex-1 flex-col overflow-x-clip">
      {/* The stage (B+ B8): the photo blurred and washed in the theme's two
          colors, the tilted card in its genre ring, then the countdown, the
          name, its genre chips and the date and venue line. */}
      <EventStage
        name={event.artist}
        leadGenre={event.genre?.[0] ?? null}
        countdown={eventCountdown(
          event.date,
          event.venue.timezone,
          event.status,
        )}
        status={event.status}
        delistedAt={event.delistedAt}
        {...(event.status === 'upcoming' &&
        event.date < localDateString(event.venue.timezone)
          ? { pastVenueSlug: event.venue.slug }
          : {})}
        surface="event"
        artworkUrl={event.imageUrl}
        photoUrl={event.artistPhotoUrl ?? null}
        back={<BackChip inline fallbackHref="/events" />}
        actions={
          <ShareButton event={event} handle={shareHandle} authed inline />
        }
        {...(delistedStage
          ? {
              belowHero: (
                <>
                  <GenreChips
                    genres={event.genre}
                    series={event.series ?? null}
                    className="justify-center"
                  />
                  {stageMetaEl}
                </>
              ),
            }
          : {})}
      >
        <EventTitleBlock
          headliner={event.artist}
          supportingArtists={event.supportingArtists}
          tourName={event.tourName}
          fallbackTitle={event.title}
          status={event.status}
          delistedAt={event.delistedAt}
          delistedCardBelow
          surface="detail"
          headlinerAs="h1"
          artistSlug={event.series ? null : event.artistSlug}
          headliners={titleHeadliners}
          supportingArtistSlugs={event.supportingArtistSlugs}
          linkArtists
          headSize="var(--stage-head)"
          centered
          beforePill={stageChips}
          followedNames={followedNames}
        />
        {delistedStage ? (
          <div className="max-lg:hidden">{stageMetaEl}</div>
        ) : (
          stageMetaEl
        )}
        <FollowedLine names={followedNames} />
      </EventStage>

      <div className="flex-1">
        <div className="mx-auto w-full max-w-[824px] box-border px-[18px] lg:px-8 pb-24 lg:pb-16 pt-5">
          {/* Commit block — directly under title (#70). One card, per the
              handoff's CommitBlockV2: the commitment and the watch strip are
              two halves of the same decision, so they share a border rather
              than reading as two unrelated blocks. */}
          {leadsWithStatus && statusBanners}
          {leadsWithStatus && primaryCta}

          {!leadsWithStatus && (
            <div className="mt-3">
              <EventDetailCtaBlock event={event}>
                {/* Crew presence rides with Going, not with the eye: they are
                  different populations, and a status line belongs to the
                  control it describes. Watching follows it, unchanged. */}
                <CrewGoingZone eventId={event.id} />
                <WatchZone
                  eventId={event.id}
                  initialWatching={event.isWatching}
                  artist={event.artist}
                />
              </EventDetailCtaBlock>
            </div>
          )}

          {/* The bill follow block, directly under the Watch CTA (native
              following, PR 7). Following an act here does not touch the
              event's watch state above it — they are separate relationships
              that happen to share a card edge. */}
          {bill.length > 0 && (
            <div className="mt-3">
              <BillFollowBlock artists={bill} />
            </div>
          )}

          {/* Info block */}
          <div className="mt-4 border-y border-border py-1">
            {/* The venue row and its guide chip are siblings, not nested —
                InfoRow wraps its whole row in a link when `href` is set, and an
                anchor inside an anchor is invalid HTML. */}
            {/* The right padding reserves the chip's room on desktop, so a long
                venue name ends before it instead of under it. */}
            <div className="relative lg:pr-[240px]">
              <InfoRow
                icon={<IconPin />}
                label={copy.venueLabel}
                value={event.venue.name}
                href={`/venues/${event.venue.slug}`}
                data-testid="event-venue-name"
              />
              {/* Desktop (bp-event): level with the Venue row. The phone's
                  copy sits under Ages, below. */}
              <div className="absolute right-0 top-1/2 hidden -translate-y-1/2 lg:block">
                <EventFirstTimerChip
                  venueName={event.venue.name}
                  venueSlug={event.venue.slug}
                  venueGuidePublished={event.venueGuidePublished}
                  mode={guideViewerMode}
                  placement="desktop"
                />
              </div>
            </div>
            <InfoRow
              icon={<IconCalendar />}
              label={copy.dateLabel}
              value={dateLabel}
            />
            <InfoRow
              icon={<IconClock />}
              label={copy.doorsShowLabel}
              value={doorsShow}
            />
            {ages !== null && (
              <InfoRow
                icon={<IconUsers />}
                label={copy.agesLabel}
                value={ages}
              />
            )}
            {/* Phone (bp-m-event_m_end): under Ages, in the value column. */}
            <div className="pb-2 pl-7 lg:hidden">
              <EventFirstTimerChip
                venueName={event.venue.name}
                venueSlug={event.venue.slug}
                venueGuidePublished={event.venueGuidePublished}
                mode={guideViewerMode}
                placement="phone"
              />
            </div>
          </div>

          {/* Phase 8.5 — live/pending report banners render below the info block */}
          {!leadsWithStatus && statusBanners}

          {/* Phase 8.5 — price slot. Renders the appropriate card based on event
              and community report state. Falls back to the standard PriceDisplay
              when no Phase 8.5 override applies. */}
          {!leadsWithStatus && (
            <div className="mt-4">
              {/* Each Where it's sold row's › lands here, on the price card. */}
              <WhereItsSoldAnchors rows={sellerRows} />
              <EventDetailPriceBlock
                event={event}
                reports={reports}
                currentUserId={userId ?? null}
                past={past}
              />
            </div>
          )}

          {!leadsWithStatus && sellerRows.length > 0 && (
            <div className="mt-3">
              <WhereItsSoldCard rows={sellerRows} />
            </div>
          )}

          {!leadsWithStatus && primaryCta}

          {/* About — after CTA, per design */}
          <EventAbout description={event.description} status={event.status} />

          <MoreNightsBlock
            series={event.series ?? null}
            nights={nights}
            signedIn
          />

          {/* Related shows */}
          {related.length > 0 && (
            <div className="mt-6">
              <SectionHeader
                large
                title={`${copy.moreAtVenuePrefix} ${event.venue.name}`}
                count={`${related.length} ${related.length !== 1 ? copy.showPlural : copy.showSingular}`}
              />
              {related.map((rel, idx) => (
                <Fragment key={rel.id}>
                  {idx > 0 && (
                    <div
                      className="h-px bg-border"
                      style={{ marginLeft: 60 }}
                    />
                  )}
                  <EventRow
                    show={fromEventWithVenue(rel, {
                      isWatching: rel.isWatching,
                    })}
                    surface="related"
                    action={
                      <WatchShowButton
                        eventId={rel.id}
                        initialWatching={rel.isWatching}
                        artist={rel.artist}
                      />
                    }
                  />
                </Fragment>
              ))}
            </div>
          )}

          {/* Phase 8.5 — report footer link + sheet */}
          <EventDetailFooter event={event} reports={reports} />
          <SpotifyPageCredit
            page={event}
            artistId={event.artistSpotifyId ?? null}
            items={[...nights, ...related]}
          />
        </div>
      </div>
    </div>
  );
}

// Logged as one `perf.route` line when PERF_TIMING=1 (lib/perf/timing.ts).
export default perfRoute('event-detail', EventDetailPageInner);
