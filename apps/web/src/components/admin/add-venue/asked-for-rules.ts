import { z } from 'zod';
import type { AdminAskedForVenue } from '@concert-crawl/types';

/** GET /v1/admin/venues/suggestions. */
const listSchema = z.object({
  data: z.array(
    z.object({
      feedbackId: z.string(),
      name: z.string(),
      websiteUrl: z.string().nullable(),
      fans: z.number(),
      latestAt: z.string(),
    }),
  ),
});

export const parseAskedFor = (raw: unknown): AdminAskedForVenue[] | null => {
  const parsed = listSchema.safeParse(raw);
  return parsed.success ? parsed.data.data : null;
};

export const ADD_VENUE_HREF = '/admin/venues/new';

/** Start's link to Basics with the fan's words above the fields (Start adding it). */
export const setUpHref = (feedbackId: string): string =>
  `${ADD_VENUE_HREF}?from=${encodeURIComponent(feedbackId)}`;
