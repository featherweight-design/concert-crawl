import { notFound, redirect } from 'next/navigation';
import type { AdminFeedbackItem, Venue } from '@concert-crawl/types';
import { auth, requireAdminUser } from '@/lib/auth';
import { ApiError, apiClient } from '@/lib/api';
import { AddVenueFlow } from '@/components/admin/add-venue/AddVenueFlow';
import {
  basicsOf,
  resumeStepOf,
  type VenueSuggestion,
} from '@/components/admin/add-venue/add-venue-rules';

interface Props {
  searchParams: Promise<{
    id?: string | string[];
    step?: string | string[];
    from?: string | string[];
  }>;
}

/**
 * The venue suggestion `?from=` names (Start adding it). Anything else, a
 * missing item or another kind, opens a plain Add a venue: the link is a
 * convenience, never a way to fail the page.
 */
async function suggestionOf(
  from: string | string[] | undefined,
  token: string,
): Promise<VenueSuggestion | null> {
  if (typeof from !== 'string' || from === '') return null;
  try {
    const item = await apiClient.get<AdminFeedbackItem>(
      `/v1/admin/feedback/${encodeURIComponent(from)}`,
      token,
    );
    if (item.category !== 'venue_suggestion') return null;
    return {
      id: item.id,
      handle: item.submittedBy,
      createdAt: item.createdAt,
      message: item.message,
    };
  } catch (err: unknown) {
    // The quote is garnish: any failure opens the plain Start screen.
    console.error('[add-venue] suggestion lookup failed', err);
    return null;
  }
}

/**
 * Add a venue (3e, `05-add-a-venue`). Without `?id` it opens on Start; with
 * one it resumes that draft (plan decision 2). A venue that has gone live
 * belongs on its own page, so it goes there.
 */
export default async function AddVenuePage({ searchParams }: Props) {
  await requireAdminUser();
  const { id, step, from } = await searchParams;
  const { getToken } = await auth();
  const token = await getToken();
  if (typeof id !== 'string' || id === '') {
    return (
      <AddVenueFlow
        draft={null}
        suggestion={token === null ? null : await suggestionOf(from, token)}
      />
    );
  }
  if (!token) return null;

  let venue: Venue;
  try {
    venue = await apiClient.get<Venue>(
      `/v1/admin/venues/${encodeURIComponent(id)}`,
      token,
    );
  } catch (err: unknown) {
    // Only a missing venue is a 404; a failed read goes to the error
    // boundary, so a resumable draft never looks deleted.
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }
  // Only an explicit null is a draft (`deriveVenueStatusChips`).
  if (venue.wentLiveAt !== null) redirect(`/admin/venues/${venue.id}`);
  return (
    <AddVenueFlow
      draft={{
        id: venue.id,
        basics: basicsOf(venue),
        step: resumeStepOf(step),
      }}
    />
  );
}
