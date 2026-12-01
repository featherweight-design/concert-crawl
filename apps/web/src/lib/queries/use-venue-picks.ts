'use client';

import { useQuery } from '@tanstack/react-query';
import type { VenuePublic } from '@concert-crawl/types';
import { publicApiClient } from '@/lib/api';
import { STALE_30_MIN } from '@/lib/query-client';

/** The venues we check, for the Missing a show? picker. */
export const venuePicksQueryKey = ['venue-picks'] as const;

/**
 * The public venue list, read only once the form needs it. The list is the
 * one the venue filter draws; the server enforces which venues take a report.
 */
export function useVenuePicks(enabled: boolean) {
  return useQuery({
    queryKey: venuePicksQueryKey,
    queryFn: () => publicApiClient.get<VenuePublic[]>('/v1/venues'),
    enabled,
    staleTime: STALE_30_MIN,
  });
}
