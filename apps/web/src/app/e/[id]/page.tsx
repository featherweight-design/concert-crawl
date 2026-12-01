// Public, read-only mirror of an event page (#72).
//
// This route deliberately sits OUTSIDE the (protected) route group: it is the
// landing surface for a poster link pasted into iMessage or Slack, so it must
// render for a visitor with no session. Middleware makes it reachable via
// `isPublicOnceLaunched`, i.e. it is invite-gated until the public launch and
// open after — the same terms as /events and /artists.
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { auth } from '@clerk/nextjs/server';
import type {
  EventDetailResponse,
  EventsRelatedResponse,
  RelatedEvent,
} from '@concert-crawl/types';

import { publicCatalogGet } from '@/lib/catalog-cache';
import { PublicEventDetail } from '@/components/consumer/event-detail';
import {
  BillFollowBlock,
  billArtists,
  followedSlugSet,
} from '@/components/consumer/following/bill';
import { eventShareMetadata } from '@/lib/share/event-metadata';

interface PublicEventPageProps {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

// GET /v1/events/:id validates the id as a UUID (z.string().uuid()) and 400s on
// anything else. Checking the shape here turns that into a branded 404 instead
// of a caught-and-swallowed API error, and stops a garbage id costing a
// Vercel→Render round-trip. A type guard rather than a cast — `zod` is not a
// dependency of apps/web, so this mirrors the UUID matcher already used by
// lib/pwa/route-cache.ts.
// Matches `z.string().uuid()` — version nibble 1–5 and an RFC4122 variant —
// rather than the bare 8-4-4-4-12 hex shape, so the guard rejects exactly what
// the API would 400 on. A looser shape would let some malformed ids through to
// a round-trip that then logs as a fetch failure. (lib/pwa/route-cache.ts keeps
// the loose shape on purpose: it only picks a cache bucket, it gates nothing.)
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isUuid = (value: string): boolean => UUID_PATTERN.test(value);

const fetchEvent = async (id: string): Promise<EventDetailResponse | null> => {
  try {
    return await publicCatalogGet<EventDetailResponse>(`/v1/events/${id}`);
  } catch (err) {
    console.error('[public event] event fetch failed', { id, err });
    return null;
  }
};

const fetchRelated = async (id: string): Promise<RelatedEvent[]> => {
  try {
    const result = await publicCatalogGet<EventsRelatedResponse>(
      `/v1/events/${id}/related`,
    );
    return result.data;
  } catch (err) {
    console.error('[public event] related fetch failed', { id, err });
    return [];
  }
};

const fetchRelatedNights = async (id: string): Promise<RelatedEvent[]> => {
  try {
    const result = await publicCatalogGet<EventsRelatedResponse>(
      `/v1/events/${id}/related-nights`,
    );
    return result.data;
  } catch (err) {
    console.error('[public event] related-nights fetch failed', { id, err });
    return [];
  }
};

/**
 * What a pasted poster link unfurls into.
 *
 * The card image is the same `link` render the share sheet hands out, so the
 * unfurl and the saved image are the same artwork. The canonical URL it
 * declares is `/events/:id`, not this route — see `eventShareMetadata`. Returning bare metadata for
 * an id we can't resolve is deliberate: `generateMetadata` runs before the
 * page, and 404-ing here would cost a second fetch to reach the same 404 the
 * page already renders.
 */
export const generateMetadata = async ({
  params,
}: PublicEventPageProps): Promise<Metadata> => {
  const { id } = await params;
  if (!isUuid(id)) return {};

  const event = await fetchEvent(id);
  if (event === null) return {};

  return eventShareMetadata(event, `/e/${id}`);
};

/**
 * The incoming query, re-serialised for the signed-in redirect.
 *
 * Rebuilt through `URLSearchParams` rather than passed through as text: the
 * result goes into a `Location` header, and its encoding is what stops a
 * newline smuggled into a value from splitting the response. The values
 * themselves are validated by whoever reads them on the other side.
 */
const forwardedQuery = async (
  searchParams: PublicEventPageProps['searchParams'],
): Promise<string> => {
  const incoming = await searchParams;
  if (!incoming) return '';
  const forwarded = new URLSearchParams();
  for (const [key, value] of Object.entries(incoming)) {
    if (typeof value === 'string') forwarded.append(key, value);
    else if (Array.isArray(value))
      for (const each of value) forwarded.append(key, each);
  }
  const query = forwarded.toString();
  return query ? `?${query}` : '';
};

const PublicEventPage = async ({
  params,
  searchParams,
}: PublicEventPageProps) => {
  const { id } = await params;
  // Ahead of the redirect: a malformed id is a dead link for everyone, and
  // bouncing it to /events/:id would just hand the same garbage to a second
  // route rather than showing the branded 404 here.
  if (!isUuid(id)) notFound();

  const { userId } = await auth();

  // Middleware early-returns for authenticated users, so without this a
  // signed-in visitor clicking a shared link would land on the stripped-down
  // mirror of an event they can already see in full.
  //
  // The query comes along. A visitor sent here by the post-signup seam is
  // carrying the watch they tapped, and dropping it here is indistinguishable
  // from never having seeded it. The fragment needs no handling: browsers
  // reapply it across a redirect, and it never reaches the server to be
  // carried by hand.
  if (userId) redirect(`/events/${id}${await forwardedQuery(searchParams)}`);

  // Same parallel shape as the protected page (#833), minus the reports fetch —
  // reports are auth-only and the mirror does not render them.
  const [event, related, nights] = await Promise.all([
    fetchEvent(id),
    fetchRelated(id),
    fetchRelatedNights(id),
  ]);
  if (!event) notFound();

  // Nobody standing here has a session, so nothing on the bill can be followed
  // yet — the empty set is the truth, not a fallback.
  const bill = billArtists(event, followedSlugSet([]));

  return (
    <PublicEventDetail
      event={event}
      related={related}
      nights={nights}
      billBlock={
        bill.length > 0 ? <BillFollowBlock artists={bill} signedOut /> : null
      }
    />
  );
};

export default PublicEventPage;
